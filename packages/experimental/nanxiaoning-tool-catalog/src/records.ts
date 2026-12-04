/**
 * Record helpers of the tool catalog (C1): branded-id minting and UTC
 * timestamps. Kept dependency-light so both the Remote service and the sync
 * pass can share them.
 *
 * @module @nanxiaoning/dsh-tool-catalog/records
 */

import { randomUUID } from 'node:crypto'
import type { JsonObject, McpServerId, ToolId } from '@nanxiaoning/dsh-portal-contract/types'
import type { CreateToolInput, ToolAuthKind, ToolRecord, ToolSource } from './types.ts'
import type { StoredToolRecord } from './schema.ts'

/** Brand one raw string as a {@link ToolId} without changing its value. */
export function brandToolId(value: string): ToolId {
  return value as ToolId
}

/** Mint a fresh random {@link ToolId}. */
export function newToolId(): ToolId {
  return brandToolId(randomUUID())
}

/**
 * Deterministic id of one official tool's record, so a re-sync of the same
 * official tool updates the same row instead of duplicating it.
 * @param name - the official tool's registry name.
 * @returns the branded record id.
 */
export function officialToolId(name: string): ToolId {
  return brandToolId(`official:${name}`)
}

/** Current UTC time as an ISO 8601 timestamp with millisecond precision. */
export function nowIso(): string {
  return new Date().toISOString()
}

/**
 * Build one stored record from a validated creation input. Optional fields
 * absent from the input are omitted from the record
 * (exactOptionalPropertyTypes: absent, not `undefined`).
 * @param input - validated creation fields; optional properties may carry an
 *   explicit `undefined` as zod parse output does.
 * @param source - who owns the record.
 * @param at - creation timestamp.
 * @returns the complete stored record.
 */
export function buildRecord(
  input: BuildableCreateInput,
  source: ToolSource,
  at: string,
): StoredToolRecord {
  const record: StoredToolRecord = {
    id: newToolId(),
    name: input.name,
    displayName: input.displayName,
    description: input.description,
    kind: input.kind,
    source,
    enabled: input.enabled ?? true,
    metadata: input.metadata ?? {},
    createdAt: at,
    updatedAt: at,
    ...pickDefined(input, OPTIONAL_CREATE_KEYS),
  }
  return record
}

/** Optional creation keys copied onto the stored record when present. */
const OPTIONAL_CREATE_KEYS = ['endpoint', 'authKind', 'credentialRef', 'mcpServerId', 'businessLine'] as const

/** Union of those keys' names. */
type OptionalCreateKeys = typeof OPTIONAL_CREATE_KEYS[number]

/**
 * Creation input as a zod parse produces it: required fields stay required,
 * every optional field admits an explicit `undefined`. `mcpServerId` comes out
 * of zod as a raw string; the stored row keeps strings, so no re-branding is
 * needed on the way in.
 */
type BuildableCreateInput = Omit<CreateToolInput, OptionalCreateKeys | 'enabled' | 'metadata'> & {
  readonly endpoint?: string | undefined
  readonly authKind?: ToolAuthKind | undefined
  readonly credentialRef?: string | undefined
  readonly mcpServerId?: string | undefined
  readonly businessLine?: string | undefined
  readonly enabled?: boolean | undefined
  readonly metadata?: JsonObject | undefined
}

/**
 * Optional record keys that carry no brand: copied verbatim by
 * {@link storedToView}. `mcpServerId` is handled separately because the stored
 * row keeps the raw string while the public view re-brands it.
 */
const OPTIONAL_RECORD_KEYS = ['endpoint', 'authKind', 'credentialRef', 'businessLine'] as const

/** Union of those keys' names. */
type OptionalRecordKeys = typeof OPTIONAL_RECORD_KEYS[number]

/** Required record fields, copied verbatim from the stored row. */
type RequiredToolRecord = Omit<ToolRecord, OptionalRecordKeys>

/** Narrow one stored record back to the public view type. */
export function storedToView(record: StoredToolRecord): ToolRecord {
  const required: RequiredToolRecord = {
    id: brandToolId(record.id),
    name: record.name,
    displayName: record.displayName,
    description: record.description,
    kind: record.kind,
    source: record.source,
    enabled: record.enabled,
    metadata: record.metadata,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
  const optional = pickDefined(record, OPTIONAL_RECORD_KEYS)
  return {
    ...required,
    ...optional,
    // The stored row keeps the raw string; the public view re-brands it.
    ...(record.mcpServerId === undefined ? {} : { mcpServerId: record.mcpServerId as McpServerId }),
  }
}

/** Copy the named optional fields that are present, as an object spread fragment. */
function pickDefined<T extends object, K extends keyof T & string>(
  value: T,
  keys: readonly K[],
): { [P in K]?: NonNullable<T[P]> } {
  const out: { [P in K]?: NonNullable<T[P]> } = {}
  for (const key of keys) {
    const entry = value[key]
    // The present-value filter guarantees the slot fits even when the source
    // type is wider.
    if (entry !== undefined) out[key] = entry as NonNullable<T[typeof key]>
  }
  return out
}
