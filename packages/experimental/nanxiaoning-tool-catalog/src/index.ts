/**
 * Nan Xiaoning P0 tool catalog Host plugin (C1): official tool sync,
 * enterprise tool CRUD, and change streaming behind method-level token
 * checks. Interface contract: `nanxiaoning-portal/02design/02-插件接口契约.md` §8.
 *
 * @module @nanxiaoning/dsh-tool-catalog
 */

import type { Context } from '@deepseek-ai/cordis'
import { Service } from '@deepseek-ai/cordis'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import type { Domain, KvTable } from '@deepseek-ai/dsh-storage-domain'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { Page, SessionToken, ToolId } from '@nanxiaoning/dsh-portal-contract/types'
import { buildRecord, brandToolId, nowIso, storedToView } from './records.ts'
import { syncOfficialTools } from './sync.ts'
import { toolCatalogDomain } from './spec.ts'
import { createToolInputSchema, updateToolInputSchema, type StoredToolRecord } from './schema.ts'
import type {
  CreateToolInput,
  SyncOfficialResult,
  ToolAuth,
  ToolCatalog,
  ToolQuery,
  ToolRecord,
  UpdateToolInput,
} from './types.ts'

/** Re-exported for consumers wiring the storage domain outside the plugin. */
export { defineDomain, domainTable, toolCatalogDomain }
export type { Domain, KvTable }

/** Domain accessor: the opened `tools` table. */
export type ToolsTable = KvTable<string, StoredToolRecord>

/** Default page size of {@link ToolCatalog.list}. */
const DEFAULT_LIMIT = 50

/** Hard bounds from interface contract §1.5. */
const MAX_LIMIT = 200

/** Wake-flag waiter: a wake between waits is never lost. */
class WakeWaiter {
  private dirty = false
  private resolve: (() => void) | undefined

  /** Record one wake; releases a pending wait or arms the next one. */
  wake(): void {
    this.dirty = true
    this.resolve?.()
  }

  /** Resolve on the next wake, immediately when one already arrived, or on abort. */
  wait(signal: AbortSignal): Promise<void> {
    if (this.dirty || signal.aborted) {
      this.dirty = false
      return Promise.resolve()
    }
    return new Promise((resolve) => {
      const finish = (): void => {
        signal.removeEventListener('abort', finish)
        if (this.resolve === finish) this.resolve = undefined
        this.dirty = false
        resolve()
      }
      this.resolve = finish
      signal.addEventListener('abort', finish, { once: true })
    })
  }
}

/**
 * The tool-catalog Host service. Remote namespace `toolCatalog`, storage
 * domain `tool-catalog` v1. Every Remote method takes the session token as
 * its first argument and re-asserts the required permission per call:
 * `tool.manage` for writes, `tool.read` for reads.
 */
export default class ToolCatalogService extends TypertRemoteService implements ToolCatalog {
  static inject = ['storageDomain', 'enterpriseAuth', 'tools']

  private markReady: (() => void) | undefined
  private readonly ready = new Promise<void>((resolve) => { this.markReady = resolve })
  private table?: ToolsTable
  private readonly changeWaiters = new Set<WakeWaiter>()

  constructor(ctx: Context) {
    super(ctx, 'toolCatalog')
    ctx.on('domain/changed', (change) => {
      if (change.domain !== 'tool_catalog' || change.table !== 'tools') return
      for (const waiter of this.changeWaiters) waiter.wake()
    })
  }

  /** Open the storage domain once all injected services are present. */
  protected async [Service.init](): Promise<void> {
    const domain = await this.ctx.storageDomain.open(toolCatalogDomain)
    this.ctx.effect(() => () => domain.close(), 'toolCatalog.domainClose')
    this.table = domain.table('tools')
    this.markReady?.()
  }

  /** The opened table; every Remote method calls this after init. */
  private tools(): ToolsTable {
    if (this.table === undefined) throw new RemoteError('gateway/internal', 'tool catalog storage is not ready', {})
    return this.table
  }

  /** Resolve the A3 seam, or fail the composition loudly. */
  private auth(): ToolAuth {
    const auth = this.ctx.get('enterpriseAuth') as ToolAuth | undefined
    if (auth === undefined) {
      throw new Error('toolCatalog: the enterprise auth service is not available')
    }
    return auth
  }

  /** Resolve the caller and require `tool.manage`. */
  private assertManage(token: SessionToken): void {
    this.auth().assert(token, 'tool.manage')
  }

  /** Resolve the caller and require `tool.read`. */
  private assertRead(token: SessionToken): void {
    this.auth().assert(token, 'tool.read')
  }

  /**
   * Create one enterprise tool. `source` is always `enterprise` here.
   * @param token - caller session token; requires `tool.manage`.
   * @param input - validated creation fields.
   * @returns the created record.
   * @throws `tool-catalog/duplicate-name` when the name is taken, `tool-catalog/invalid-input` on bad fields.
   */
  @Remote
  async create(token: SessionToken, input: CreateToolInput): Promise<ToolRecord> {
    this.assertManage(token)
    const parsed = createToolInputSchema.safeParse(input)
    if (!parsed.success) throw invalidInput(parsed.error.issues[0]?.path.join('.'))
    if (parsed.data.kind === 'mcp' && parsed.data.mcpServerId === undefined) {
      throw new RemoteError('tool-catalog/invalid-input', "kind 'mcp' requires mcpServerId", { field: 'mcpServerId' })
    }
    if (this.findByName(parsed.data.name) !== undefined) {
      throw new RemoteError('tool-catalog/duplicate-name', `tool name "${parsed.data.name}" is already taken`, {
        name: parsed.data.name,
      })
    }
    const at = nowIso()
    const record = buildRecord(parsed.data, 'enterprise', at)
    await this.tools().put(record.id, record)
    return storedToView(record)
  }

  /**
   * Update the enterprise-owned fields of one tool. Official records reject
   * with `official-readonly`; `name`/`kind` never change.
   * @param token - caller session token; requires `tool.manage`.
   * @param id - the tool to update.
   * @param input - enterprise-owned field patch.
   * @returns the updated record.
   */
  @Remote
  async update(token: SessionToken, id: ToolId, input: UpdateToolInput): Promise<ToolRecord> {
    this.assertManage(token)
    const current = this.requireRecord(id)
    if (current.source === 'official') {
      throw new RemoteError('tool-catalog/official-readonly', 'official tools cannot be edited', { toolId: id })
    }
    const parsed = updateToolInputSchema.safeParse(input)
    if (!parsed.success) throw invalidInput(parsed.error.issues[0]?.path.join('.'))
    const next: StoredToolRecord = {
      ...current,
      ...definedKeys(parsed.data, ['displayName', 'description', 'endpoint', 'authKind', 'credentialRef', 'mcpServerId', 'businessLine']),
      ...(parsed.data.enabled === undefined ? {} : { enabled: parsed.data.enabled }),
      ...(parsed.data.metadata === undefined ? {} : { metadata: parsed.data.metadata }),
      updatedAt: nowIso(),
    }
    await this.tools().put(current.id, next)
    return storedToView(next)
  }

  /**
   * Enable or disable one tool. The only write official records accept.
   * @param token - caller session token; requires `tool.manage`.
   * @param id - the tool to toggle.
   * @param enabled - the new enabled state.
   * @returns the updated record.
   */
  @Remote
  async setEnabled(token: SessionToken, id: ToolId, enabled: boolean): Promise<ToolRecord> {
    this.assertManage(token)
    const current = this.requireRecord(id)
    if (current.enabled === enabled) return storedToView(current)
    const next: StoredToolRecord = { ...current, enabled, updatedAt: nowIso() }
    await this.tools().put(current.id, next)
    return storedToView(next)
  }

  /**
   * Remove one enterprise tool. Official records reject with `official-readonly`.
   * @param token - caller session token; requires `tool.manage`.
   * @param id - the tool to remove.
   * @returns whether the record existed and was removed.
   */
  @Remote
  async remove(token: SessionToken, id: ToolId): Promise<boolean> {
    this.assertManage(token)
    const current = this.requireRecord(id)
    if (current.source === 'official') {
      throw new RemoteError('tool-catalog/official-readonly', 'official tools cannot be removed', { toolId: id })
    }
    return this.tools().delete(current.id)
  }


  /**
   * Read one tool.
   * @param token - caller session token; requires `tool.read`.
   * @param id - the tool to read.
   * @returns the record.
   */
  @Remote
  async get(token: SessionToken, id: ToolId): Promise<ToolRecord> {
    await this.ready
    this.assertRead(token)
    return storedToView(this.requireRecord(id))
  }

  /**
   * List tools with kind/enabled/text/businessLine filters and cursor pagination.
   * @param token - caller session token; requires `tool.read`.
   * @param query - filters and page parameters.
   * @returns one page of records.
   */
  @Remote
  async list(token: SessionToken, query: ToolQuery): Promise<Page<ToolRecord>> {
    await this.ready
    this.assertRead(token)
    const limit = clampLimit(query.limit)
    const cursor = query.cursor ?? ''
    const all = this.sortedRecords().filter(record => matches(record, query))
    const start = cursor === '' ? 0 : all.findIndex(record => record.id === cursor)
    const offset = start === -1 ? all.length : start
    const page = all.slice(offset, offset + limit)
    const next = all[offset + limit]
    return {
      items: page.map(storedToView),
      ...(next === undefined ? {} : { nextCursor: next.id }),
      total: all.length,
    }
  }

  /**
   * Sync official tools from the official registry into the catalog. Idempotent:
   * a second pass over the same registry reports all counts zero.
   * @param token - caller session token; requires `tool.manage`.
   * @returns added/updated/removed counts of this pass.
   */
  @Remote
  async syncOfficial(token: SessionToken): Promise<SyncOfficialResult> {
    this.assertManage(token)
    const table = this.tools()
    const result = await syncOfficialTools(table, this.ctx.tools, nowIso())
    // The upserts above went through the in-memory table; they already emit
    // domain/changed. Wake watchers regardless — the removal pass rewrites
    // records too, and waking on a no-change pass is harmless.
    for (const waiter of this.changeWaiters) waiter.wake()
    return result
  }

  /**
   * Stream the whole catalog: one frame on open, then one after every
   * durable catalog change. Whole-set replacement frames.
   * @param token - caller session token; requires `tool.read`.
   * @param signal - cancellation owned by the Remote stream carrier.
   * @returns the catalog frames.
   */
  @Remote({ mode: 'stream' })
  async *watch(token: SessionToken, signal: AbortSignal): AsyncIterable<readonly ToolRecord[]> {
    this.assertRead(token)
    signal.throwIfAborted()
    const waiter = new WakeWaiter()
    this.changeWaiters.add(waiter)
    try {
      yield this.snapshot()
      while (true) {
        await waiter.wait(signal)
        if (signal.aborted) return
        yield this.snapshot()
      }
    } finally {
      this.changeWaiters.delete(waiter)
    }
  }

  /** One whole-catalog snapshot, ordered like {@link ToolCatalog.list}. */
  private snapshot(): readonly ToolRecord[] {
    return this.sortedRecords().map(storedToView)
  }

  /** All records ordered by creation time then id, the catalog's stable order. */
  private sortedRecords(): readonly StoredToolRecord[] {
    return [...this.tools().entries()]
      .map(([, record]) => record)
      .sort((a, b) => (a.createdAt === b.createdAt ? compareStrings(a.id, b.id) : compareStrings(a.createdAt, b.createdAt)))
  }

  /** The record with this id or `tool-catalog/not-found`. */
  private requireRecord(id: ToolId): StoredToolRecord {
    const record = this.tools().get(brandToolId(id))
    if (record === undefined) {
      throw new RemoteError('tool-catalog/not-found', `tool "${id}" does not exist`, { toolId: id })
    }
    return record
  }

  /** The record (any source) with this name, or `undefined`. */
  private findByName(name: string): StoredToolRecord | undefined {
    for (const [, record] of this.tools().entries()) {
      if (record.name === name) return record
    }
    return undefined
  }
}

/** Clamp a list limit into the contract's 1–200 range, defaulting to 50. */
function clampLimit(limit: number | undefined): number {
  if (limit === undefined) return DEFAULT_LIMIT
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new RemoteError('tool-catalog/invalid-input', `limit must be an integer in 1..${String(MAX_LIMIT)}`, { field: 'limit' })
  }
  return limit
}

/** Whether one record passes every provided filter. */
function matches(record: StoredToolRecord, query: ToolQuery): boolean {
  if (query.kind !== undefined && record.kind !== query.kind) return false
  if (query.enabled !== undefined && record.enabled !== query.enabled) return false
  if (query.businessLine !== undefined && record.businessLine !== query.businessLine) return false
  if (query.text !== undefined) {
    const needle = query.text.toLowerCase()
    const haystack = `${record.name}\n${record.displayName}\n${record.description}`.toLowerCase()
    if (!haystack.includes(needle)) return false
  }
  return true
}

/** Plain lexicographic comparison for stable ordering. */
function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

/**
 * Spread fragment of the keys whose values are present. The result's slots
 * exclude `undefined`, so spreading it can never widen a required field under
 * `exactOptionalPropertyTypes`.
 */
function definedKeys<T extends object, K extends keyof T & string>(
  value: T,
  keys: readonly K[],
): { [P in K]?: NonNullable<T[P]> } {
  const out: { [P in K]?: NonNullable<T[P]> } = {}
  for (const key of keys) {
    const entry = value[key]
    if (entry !== undefined) out[key] = entry as NonNullable<T[typeof key]>
  }
  return out
}

/** Map one failed zod parse to `tool-catalog/invalid-input`. */
function invalidInput(field: string | undefined): RemoteError {
  const blank = field === undefined || field === ''
  return new RemoteError(
    'tool-catalog/invalid-input',
    `invalid tool input${blank ? '' : ` at "${field}"`}`,
    blank ? {} : { field },
  )
}
