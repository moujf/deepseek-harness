/**
 * Nan Xiaoning P0 agent registry Host plugin (B1): agent CRUD, version
 * snapshots, and the publish state machine behind method-level token checks.
 * Interface contract: `nanxiaoning-portal/02design/02-插件接口契约.md` §7.
 *
 * Deliverable coverage: B1-1 types/schema/error codes, B1-2 storage domain and
 * state machine, B1-3 ownership and `it` override with audit, B1-4 suite.
 *
 * @module @nanxiaoning/dsh-agent-registry
 */

import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { Service } from '@deepseek-ai/cordis'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import type { Domain, KvTable } from '@deepseek-ai/dsh-storage-domain'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import z from '@deepseek-ai/schemastery'
import type {
  AgentId,
  AgentStatus,
  AuthPrincipal,
  IsoDateTime,
  Page,
  Permission,
  SessionToken,
  ToolId,
  UserId,
} from '@nanxiaoning/dsh-portal-contract/types'
import {
  agentRecordSchema,
  agentRegistryDomain,
  agentVersionSchema,
  createAgentInputSchema,
  updateAgentInputSchema,
  type StoredAgentRecord,
  type StoredAgentVersion,
} from './schema.ts'
import type {
  AgentAuth,
  AgentQuery,
  AgentRecord,
  AgentRegistryService,
  AgentSummary,
  AgentVersion,
  Config as ConfigShape,
  CreateAgentInput,
  UpdateAgentInput,
} from './types.ts'

export { defineDomain, domainTable, agentRegistryDomain, agentRecordSchema, agentVersionSchema }
export type { Domain, KvTable }
export type {
  AgentQuery,
  AgentRecord,
  AgentRegistryService,
  AgentSummary,
  AgentVersion,
  AgentVisibility,
  CreateAgentInput,
  UpdateAgentInput,
} from './types.ts'

/** Default page size. */
const DEFAULT_LIMIT = 50

/** Hard page-size bound from interface contract §1.5. */
const MAX_LIMIT = 200

/** Plugin configuration; P0 publishes directly unless approval is enabled. */
export const Config: z<ConfigShape> = z.object({
  requireApproval: z.boolean().default(false),
})

/** The `agents` table shape. */
type AgentsTable = KvTable<AgentId, StoredAgentRecord>

/** The `agent_versions` table shape. */
type VersionsTable = KvTable<string, StoredAgentVersion>

/** Optional audit sink the A3 service may provide. */
interface AuditSink {
  audit?: (record: {
    readonly userId?: UserId
    readonly action: 'mutation' | 'denied'
    readonly permission?: Permission
    readonly method: string
    readonly target?: string
    readonly outcome: 'allow' | 'deny'
    readonly reason?: string
  }) => void
}

/** Authorization seam plus the optional audit sink. */
type RegistryAuth = AgentAuth & AuditSink

/** Wake-flag waiter: a wake between waits is never lost. */
class WakeWaiter {
  private dirty = false
  private resolve: (() => void) | undefined

  wake(): void {
    this.dirty = true
    this.resolve?.()
  }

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

/** Branded id helpers. */
const brandAgentId = (value: string): AgentId => value as AgentId
const brandUserId = (value: string): UserId => value as UserId
const brandToolId = (value: string): ToolId => value as ToolId

/** Current UTC time as an ISO 8601 timestamp with millisecond precision. */
function nowIso(): IsoDateTime {
  return new Date().toISOString()
}

/**
 * The agent registry Host service. Remote namespace `agentRegistry`, storage
 * domain `agent_registry` v1. Every method re-asserts its permission per call.
 */
export default class AgentRegistry extends TypertRemoteService implements AgentRegistryService {
  static inject = ['storageDomain', 'enterpriseAuth']
  static Config = Config

  private markReady: (() => void) | undefined
  private readonly ready = new Promise<void>((resolve) => { this.markReady = resolve })
  private agentsTable?: AgentsTable
  private versionsTable?: VersionsTable
  private readonly changeWaiters = new Set<WakeWaiter>()

  constructor(ctx: Context, private readonly config: ConfigShape) {
    super(ctx, 'agentRegistry')
    ctx.on('domain/changed', (change) => {
      if (change.domain !== 'agent_registry' || change.table !== 'agents') return
      for (const waiter of this.changeWaiters) waiter.wake()
    })
  }

  /** Open the domain once the storage and auth services are present. */
  protected async [Service.init](): Promise<void> {
    const domain = await this.ctx.storageDomain.open(agentRegistryDomain)
    this.ctx.effect(() => () => domain.close(), 'agentRegistry.domainClose')
    this.agentsTable = domain.table('agents')
    this.versionsTable = domain.table('agent_versions')
    this.markReady?.()
  }

  /**
   * Create one draft agent owned by the caller.
   * @param token - caller session token; requires `agent.create`.
   * @param input - creation fields.
   * @returns the created record.
   */
  @Remote
  async create(token: SessionToken, input: CreateAgentInput): Promise<AgentRecord> {
    const principal = this.assert(token, 'agent.create')
    const parsed = createAgentInputSchema.safeParse(input)
    if (!parsed.success) throw invalidInput(parsed.error.issues[0]?.path.join('.'))
    if (this.findByName(parsed.data.name) !== undefined) {
      throw new RemoteError('agent-registry/duplicate-name', `agent name "${parsed.data.name}" is already taken`, {
        name: parsed.data.name,
      })
    }
    const at = nowIso()
    const record: StoredAgentRecord = {
      id: `agent-${randomUUID()}`,
      name: parsed.data.name,
      description: parsed.data.description,
      category: parsed.data.category,
      ownerId: principal.userId,
      ownerName: principal.displayName,
      status: 'draft',
      visibility: parsed.data.visibility,
      version: 1,
      skillIds: [...(parsed.data.skillIds ?? [])],
      toolIds: [...(parsed.data.toolIds ?? [])],
      createdAt: at,
      updatedAt: at,
      createdBy: principal.userId,
      updatedBy: principal.userId,
      ...(parsed.data.presetId === undefined ? {} : { presetId: parsed.data.presetId }),
      ...(parsed.data.modelId === undefined ? {} : { modelId: parsed.data.modelId }),
    }
    await this.write(record)
    return toAgentRecord(record)
  }

  /**
   * Update one agent and snapshot the new version. The caller must own the
   * agent or hold `it`; the version check rejects lost updates.
   * @param token - caller session token; requires `agent.write`.
   * @param agentId - the agent to update.
   * @param input - patch plus the caller's expected version.
   * @returns the updated record.
   */
  @Remote
  async update(token: SessionToken, agentId: AgentId, input: UpdateAgentInput): Promise<AgentRecord> {
    const principal = this.assert(token, 'agent.write')
    const current = this.requireRecord(agentId)
    this.requireOwnerOrIt(principal, current, 'update')
    if (input.expectedVersion !== current.version) {
      throw new RemoteError(
        'agent-registry/version-conflict',
        `expected version ${String(input.expectedVersion)} but the agent is at ${String(current.version)}`,
        { expected: input.expectedVersion, actual: current.version },
      )
    }
    const parsed = updateAgentInputSchema.safeParse(input)
    if (!parsed.success) throw invalidInput(parsed.error.issues[0]?.path.join('.'))
    if (parsed.data.name !== undefined && parsed.data.name !== current.name && this.findByName(parsed.data.name) !== undefined) {
      throw new RemoteError('agent-registry/duplicate-name', `agent name "${parsed.data.name}" is already taken`, {
        name: parsed.data.name,
      })
    }
    const next: StoredAgentRecord = {
      ...current,
      version: current.version + 1,
      updatedAt: nowIso(),
      updatedBy: principal.userId,
      ...(parsed.data.name === undefined ? {} : { name: parsed.data.name }),
      ...(parsed.data.description === undefined ? {} : { description: parsed.data.description }),
      ...(parsed.data.category === undefined ? {} : { category: parsed.data.category }),
      ...(parsed.data.visibility === undefined ? {} : { visibility: parsed.data.visibility }),
      ...(parsed.data.presetId === undefined ? {} : { presetId: parsed.data.presetId }),
      ...(parsed.data.skillIds === undefined ? {} : { skillIds: [...parsed.data.skillIds] }),
      ...(parsed.data.toolIds === undefined ? {} : { toolIds: [...parsed.data.toolIds] }),
      ...(parsed.data.modelId === undefined ? {} : { modelId: parsed.data.modelId }),
    }
    await this.write(next)
    return toAgentRecord(next)
  }

  /**
   * Publish one agent. `draft`/`rejected` go to `pending` when approval is
   * required and straight to `published` otherwise; `pending` publishes.
   * @param token - caller session token; requires `agent.publish`.
   * @param agentId - the agent to publish.
   * @returns the updated record.
   */
  @Remote
  async publish(token: SessionToken, agentId: AgentId): Promise<AgentRecord> {
    this.assert(token, 'agent.publish')
    const current = this.requireRecord(agentId)
    let to: AgentStatus
    if (current.status === 'draft' || current.status === 'rejected') {
      to = this.config.requireApproval ? 'pending' : 'published'
    } else if (current.status === 'pending') {
      to = 'published'
    } else {
      throw invalidTransition(current.status, 'published')
    }
    return this.transition(current, to)
  }

  /**
   * Take one published agent offline.
   * @param token - caller session token; requires `agent.publish`.
   * @param agentId - the agent to take offline.
   * @returns the updated record.
   */
  @Remote
  async unpublish(token: SessionToken, agentId: AgentId): Promise<AgentRecord> {
    this.assert(token, 'agent.publish')
    const current = this.requireRecord(agentId)
    if (current.status !== 'published') throw invalidTransition(current.status, 'offline')
    return this.transition(current, 'offline')
  }

  /**
   * Reject one pending agent. Only `pending` accepts this transition.
   * @param token - caller session token; requires `agent.publish`.
   * @param agentId - the agent to reject.
   * @param reason - operator-facing reason, recorded in the audit trail.
   * @returns the updated record.
   */
  @Remote
  async reject(token: SessionToken, agentId: AgentId, reason: string): Promise<AgentRecord> {
    const principal = this.assert(token, 'agent.publish')
    const current = this.requireRecord(agentId)
    if (current.status !== 'pending') throw invalidTransition(current.status, 'rejected')
    const next = await this.transition(current, 'rejected')
    this.audit(principal, {
      userId: principal.userId,
      action: 'mutation',
      method: 'reject',
      target: current.id,
      outcome: 'allow',
      reason,
    })
    return next
  }

  /**
   * Read one agent.
   * @param token - caller session token; requires `agent.read`.
   * @param agentId - the agent to read.
   * @returns the record.
   */
  @Remote
  async get(token: SessionToken, agentId: AgentId): Promise<AgentRecord> {
    await this.ready
    this.assert(token, 'agent.read')
    return toAgentRecord(this.requireRecord(agentId))
  }

  /**
   * List agents as summaries with filters and cursor pagination.
   * @param token - caller session token; requires `agent.read`.
   * @param query - filters and page parameters.
   * @returns one page of summaries, most recently updated first.
   */
  @Remote
  async list(token: SessionToken, query: AgentQuery): Promise<Page<AgentSummary>> {
    await this.ready
    const principal = this.assert(token, 'agent.read')
    const limit = clampLimit(query.limit)
    const matched = this.sortedRecords().filter(record => matches(record, query, principal))
    const cursor = query.cursor ?? ''
    const start = cursor === '' ? 0 : matched.findIndex(record => record.id === cursor)
    const offset = start === -1 ? matched.length : start
    const page = matched.slice(offset, offset + limit)
    const next = matched[offset + limit]
    return {
      items: page.map(toSummary),
      ...(next === undefined ? {} : { nextCursor: brandAgentId(next.id) }),
      total: matched.length,
    }
  }

  /**
   * Read one agent's version history, newest first.
   * @param token - caller session token; requires `agent.read`.
   * @param agentId - the agent whose history is requested.
   * @returns the snapshots, descending by version.
   */
  @Remote
  async versions(token: SessionToken, agentId: AgentId): Promise<readonly AgentVersion[]> {
    await this.ready
    this.assert(token, 'agent.read')
    this.requireRecord(agentId)
    const table = this.versionsStore()
    return [...table.entries()]
      .map(([, version]) => version)
      .filter(version => version.agentId === agentId)
      .sort((left, right) => right.version - left.version)
      .map(toAgentVersion)
  }

  /**
   * Stream every agent summary: one frame on open, then one after every
   * durable agent change.
   * @param token - caller session token; requires `agent.read`.
   * @param signal - cancellation owned by the Remote stream carrier.
   * @returns summary frames.
   */
  @Remote({ mode: 'stream' })
  async *watch(token: SessionToken, signal: AbortSignal): AsyncIterable<readonly AgentSummary[]> {
    this.assert(token, 'agent.read')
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

  /** The auth seam; composition fails loudly when A3 is absent. */
  private auth(): RegistryAuth {
    const auth = this.ctx.get('enterpriseAuth') as RegistryAuth | undefined
    if (auth === undefined) throw new Error('agentRegistry: the enterprise auth service is not available')
    return auth
  }

  /** Assert one permission through A3. */
  private assert(token: SessionToken, permission: Permission): AuthPrincipal {
    return this.auth().assert(token, permission)
  }

  /** Forward one audit entry when A3 exposes the sink. */
  private audit(principal: AuthPrincipal, record: Parameters<NonNullable<AuditSink['audit']>>[0]): void {
    void principal
    this.auth().audit?.(record)
  }

  /** Refuse a non-owner without `it`; audit the denial. `it` overrides are audited as mutations. */
  private requireOwnerOrIt(principal: AuthPrincipal, record: StoredAgentRecord, method: string): void {
    const owner = record.ownerId === principal.userId
    const it = principal.roles.includes('it')
    if (owner) return
    if (it) {
      this.audit(principal, {
        userId: principal.userId,
        action: 'mutation',
        permission: 'agent.write',
        method,
        target: record.id,
        outcome: 'allow',
        reason: 'it override',
      })
      return
    }
    this.audit(principal, {
      userId: principal.userId,
      action: 'denied',
      permission: 'agent.write',
      method,
      target: record.id,
      outcome: 'deny',
      reason: 'not the owner',
    })
    throw new RemoteError('auth/forbidden', 'only the owner or an it operator may change this agent', {
      permission: 'agent.write',
    })
  }

  /** Apply one status transition, stamping publication time. */
  private async transition(current: StoredAgentRecord, to: AgentStatus): Promise<AgentRecord> {
    const at = nowIso()
    const next: StoredAgentRecord = {
      ...current,
      status: to,
      updatedAt: at,
      ...(to === 'published' ? { publishedAt: at } : {}),
    }
    await this.write(next)
    return toAgentRecord(next)
  }

  /** Persist one agent and snapshot its version. */
  private async write(record: StoredAgentRecord): Promise<void> {
    await this.agents().put(brandAgentId(record.id), record)
    const snapshot: StoredAgentVersion = {
      agentId: record.id,
      version: record.version,
      snapshot: record,
      createdAt: record.updatedAt,
      createdBy: record.updatedBy,
    }
    await this.versionsStore().put(versionKey(record.id, record.version), snapshot)
  }

  /** The opened agents table. */
  private agents(): AgentsTable {
    if (this.agentsTable === undefined) throw new Error('agentRegistry: storage is not ready')
    return this.agentsTable
  }

  /** The opened versions table. */
  private versionsStore(): VersionsTable {
    if (this.versionsTable === undefined) throw new Error('agentRegistry: storage is not ready')
    return this.versionsTable
  }

  /** The record with this id or `not-found`. */
  private requireRecord(agentId: AgentId): StoredAgentRecord {
    const record = this.agents().get(brandAgentId(agentId))
    if (record === undefined) {
      throw new RemoteError('agent-registry/not-found', `agent "${agentId}" does not exist`, { agentId })
    }
    return record
  }

  /** The record with this name, or `undefined`. */
  private findByName(name: string): StoredAgentRecord | undefined {
    for (const [, record] of this.agents().entries()) {
      if (record.name === name) return record
    }
    return undefined
  }

  /** All records ordered by most recent update, then id. */
  private sortedRecords(): readonly StoredAgentRecord[] {
    return [...this.agents().entries()]
      .map(([, record]) => record)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id))
  }

  /** One whole-registry summary frame. */
  private snapshot(): readonly AgentSummary[] {
    return this.sortedRecords().map(toSummary)
  }
}

/** Key of one version row. */
function versionKey(agentId: string, version: number): string {
  return `${agentId}@${String(version)}`
}

/** Clamp a page limit into 1–200, defaulting to 50. */
function clampLimit(limit: number | undefined): number {
  if (limit === undefined) return DEFAULT_LIMIT
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new RemoteError('agent-registry/invalid-input', `limit must be an integer in 1..${String(MAX_LIMIT)}`, { field: 'limit' })
  }
  return limit
}

/** Whether one record passes every filter; `scope:'mine'` uses the principal. */
function matches(record: StoredAgentRecord, query: AgentQuery, principal: AuthPrincipal): boolean {
  if (query.status !== undefined && record.status !== query.status) return false
  if (query.category !== undefined && record.category !== query.category) return false
  if (query.visibility !== undefined && record.visibility !== query.visibility) return false
  if (query.ownerId !== undefined && record.ownerId !== query.ownerId) return false
  if (query.scope === 'mine' && record.ownerId !== principal.userId) return false
  // External agents are client-side mock data in P0; the Host owns none.
  if (query.scope === 'external') return false
  if (query.text !== undefined) {
    const needle = query.text.toLowerCase()
    const haystack = `${record.name}\n${record.description}\n${record.category}`.toLowerCase()
    if (!haystack.includes(needle)) return false
  }
  return true
}

/** Map one stored row to the public record, re-branding ids. */
function toAgentRecord(record: StoredAgentRecord): AgentRecord {
  return {
    id: brandAgentId(record.id),
    name: record.name,
    description: record.description,
    category: record.category,
    ownerId: brandUserId(record.ownerId),
    ownerName: record.ownerName,
    status: record.status,
    visibility: record.visibility,
    version: record.version,
    skillIds: [...record.skillIds],
    toolIds: record.toolIds.map(brandToolId),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    createdBy: brandUserId(record.createdBy),
    updatedBy: brandUserId(record.updatedBy),
    ...(record.presetId === undefined ? {} : { presetId: record.presetId }),
    ...(record.modelId === undefined ? {} : { modelId: record.modelId }),
    ...(record.publishedAt === undefined ? {} : { publishedAt: record.publishedAt }),
  }
}

/** Map one stored row to its list summary. */
function toSummary(record: StoredAgentRecord): AgentSummary {
  return {
    id: brandAgentId(record.id),
    name: record.name,
    description: record.description,
    category: record.category,
    status: record.status,
    ownerName: record.ownerName,
    version: record.version,
    updatedAt: record.updatedAt,
  }
}

/** Map one stored version row to the public version. */
function toAgentVersion(version: StoredAgentVersion): AgentVersion {
  return {
    agentId: brandAgentId(version.agentId),
    version: version.version,
    snapshot: toAgentRecord(version.snapshot),
    createdAt: version.createdAt,
    createdBy: brandUserId(version.createdBy),
  }
}

/** Map one failed zod parse to `agent-registry/invalid-input`. */
function invalidInput(field: string | undefined): RemoteError {
  const blank = field === undefined || field === ''
  return new RemoteError(
    'agent-registry/invalid-input',
    `invalid agent input${blank ? '' : ` at "${field}"`}`,
    blank ? {} : { field },
  )
}

/** Build one illegal-transition error. */
function invalidTransition(from: AgentStatus, to: AgentStatus): RemoteError<'agent-registry/invalid-transition'> {
  return new RemoteError('agent-registry/invalid-transition', `cannot move an agent from ${from} to ${to}`, { from, to })
}
