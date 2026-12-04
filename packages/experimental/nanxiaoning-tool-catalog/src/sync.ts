/**
 * Official-tool synchronization (C1-2): `syncOfficial` reads the official tool
 * registry (`ctx.tools.getAll()`) and upserts `source: 'official'` records by
 * `name`, touching only the official fields (name, description, parameter
 * summary); enterprise-owned annotations (endpoint, auth, businessLine,
 * metadata, enabled) are never overwritten.
 *
 * Removal policy (the interface contract lists "新增/改名/删除" without
 * pinning the delete behavior): an official tool that disappears from the
 * official registry KEEPS its record — historical references stay
 * resolvable and enterprise annotations survive — with `enabled` forced to
 * `false` and `metadata.officialRemoved` set to `true`. A later sync that
 * sees the tool again clears the flag and restores the stored `enabled`
 * value, so removal is reversible and idempotent.
 *
 * @module @nanxiaoning/dsh-tool-catalog/sync
 */

import type { KvTable } from '@deepseek-ai/dsh-storage-domain'
import type { JsonObject, JsonValue } from '@nanxiaoning/dsh-portal-contract/types'
import { officialToolId } from './records.ts'
import type { OfficialToolSource, SyncOfficialResult } from './types.ts'
import type { StoredToolRecord } from './schema.ts'

/** One official registry entry, narrowed to the fields a sync consumes. */
type OfficialEntry = {
  readonly name: string
  readonly description: string
  /** JSON-schema parameter summary; `Record<string, unknown>` mirrors `ToolSchema.parameters`. */
  readonly parameters: Record<string, unknown>
}

/** Read-side interface the sync pass needs from the official registry. */
export type { OfficialToolSource } from './types.ts'

/** Table type the sync pass operates on. */
export type SyncTable = KvTable<string, StoredToolRecord>

/**
 * Upsert every official tool into the catalog table and mark records whose
 * official tool disappeared. Only the official fields of existing records
 * change; enterprise annotations and `enabled` stay as stored (except the
 * removal flag forcing `enabled: false`, reversible on reappearance).
 *
 * Sync passes are single-threaded write sequences over the domain's in-memory
 * table, so the two passes below are atomic with respect to concurrent
 * callers: the Host method holds one call at a time.
 * @param table - the opened `tools` table.
 * @param official - the official registry read surface.
 * @param at - timestamp stamped on every record this pass writes.
 * @returns counts of added, updated, and removed-marked records.
 */
export async function syncOfficialTools(
  table: SyncTable,
  official: OfficialToolSource,
  at: string,
): Promise<SyncOfficialResult> {
  const entries: readonly OfficialEntry[] = official.getAll()
  const byName = new Map<string, OfficialEntry>()
  for (const entry of entries) byName.set(entry.name, entry)

  const seen = new Set<string>()
  let added = 0
  let updated = 0

  // Pass 1: upsert every official entry present in the registry.
  for (const [name, entry] of byName) {
    seen.add(name)
    const existing = findOfficialByName(table, name)
    if (existing === undefined) {
      const record: StoredToolRecord = {
        id: officialToolId(name),
        name,
        displayName: entry.name,
        description: entry.description,
        kind: 'native',
        source: 'official',
        enabled: true,
        metadata: { parameters: entry.parameters as unknown as JsonValue },
        createdAt: at,
        updatedAt: at,
      }
      await table.put(record.id, record)
      added += 1
      continue
    }
    const next = patchOfficial(existing, entry, at)
    if (next !== existing) {
      await table.put(existing.id, next)
      updated += 1
    }
  }

  // Pass 2: official records whose tool disappeared keep their record, are
  // disabled, and carry `metadata.officialRemoved: true`.
  const removals: StoredToolRecord[] = []
  for (const [, record] of table.entries()) {
    if (record.source !== 'official' || seen.has(record.name)) continue
    if (Boolean(record.metadata.officialRemoved) && !record.enabled) continue
    const metadata: JsonObject = { ...record.metadata, officialRemoved: true }
    removals.push({ ...record, enabled: false, metadata, updatedAt: at })
  }
  for (const record of removals) await table.put(record.id, record)

  return { added, updated, removed: removals.length }
}

/** The official record with this name, or `undefined` when none exists. */
function findOfficialByName(table: SyncTable, name: string): StoredToolRecord | undefined {
  for (const [, record] of table.entries()) {
    if (record.source === 'official' && record.name === name) return record
  }
  return undefined
}

/**
 * Apply one official patch to an existing record. A record that reappeared
 * after removal gets its enabled state back; an unchanged patch returns the
 * same object so the pass can skip the write (idempotency).
 */
function patchOfficial(record: StoredToolRecord, entry: OfficialEntry, at: string): StoredToolRecord {
  const removalWas = record.metadata.officialRemoved === true
  const displayNameChanged = record.displayName !== entry.name
  const descriptionChanged = record.description !== entry.description
  const parametersChanged = JSON.stringify(record.metadata.parameters) !== JSON.stringify(entry.parameters)
  if (!removalWas && !displayNameChanged && !descriptionChanged && !parametersChanged) return record
  const metadata: JsonObject = { ...record.metadata, parameters: entry.parameters as unknown as JsonValue }
  delete (metadata as Record<string, unknown>).officialRemoved
  return {
    ...record,
    displayName: entry.name,
    description: entry.description,
    enabled: removalWas ? true : record.enabled,
    metadata,
    updatedAt: at,
  }
}
