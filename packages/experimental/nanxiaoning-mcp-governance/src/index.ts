/**
 * Nan Xiaoning P0 MCP governance (C4): a governed registry of MCP servers that
 * wraps the official `ctx.mcpManager`.
 *
 * The plugin owns the `mcp-governance` storage domain (one `servers` table)
 * and one manager registration per enabled record, held in a central disposer
 * map released on plugin disposal. It never rewrites MCP protocol handling:
 * `register`, `list`, `probe`, and `watch` delegate to the official manager,
 * the plugin adds enterprise fields, permission checks, secret masking, and
 * probe-failure classification. Interface contract:
 * `nanxiaoning-portal/02design/02-插件接口契约.md` §9.1.
 *
 * @module @nanxiaoning/dsh-mcp-governance
 */

import { randomUUID } from 'node:crypto'
import { Context } from '@deepseek-ai/cordis'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { McpServerRegistration } from '@deepseek-ai/dsh-mcp-manager'
import type { McpManagedServerView } from '@deepseek-ai/dsh-mcp-manager/types'
import type { McpOAuthAttemptView, McpProbeResult } from '@deepseek-ai/dsh-mcp-client/types'
import z from '@deepseek-ai/schemastery'
import type {
  AuthPrincipal,
  IsoDateTime,
  McpServerId,
  Permission,
  SessionToken,
} from '@nanxiaoning/dsh-portal-contract/types'
import { classifyProbeFailure, credentialReferenceIn, maskRecord, MISSING_CREDENTIAL_CODE, toView } from './redact.ts'
import { mcpGovernanceDomain, mcpServerRecordSchema } from './schema.ts'
import type { McpAuth, McpServerRecord, McpServerView, UpdateMcpServerInput, CreateMcpServerInput } from './types.ts'

export type {
  CreateMcpServerInput,
  McpGovernanceService,
  McpAuth,
  McpProbeOutcome,
  McpScope,
  McpServerRecord,
  McpServerView,
  McpToolLoading,
  McpTransport,
  UpdateMcpServerInput,
} from './types.ts'
export { mcpGovernanceDomain, mcpServerRecordSchema } from './schema.ts'

/** Plugin configuration (schemastery, per the Host packaging convention). */
export interface Config {
  /** Tool loading applied to records that do not set one; the contract default is `on-demand`. */
  readonly defaultToolLoading: 'eager' | 'on-demand'
}

export const Config: z<Config> = z.object({
  defaultToolLoading: z.union(['eager', 'on-demand'] as const).default('on-demand'),
})

/** Connection fields of one record: a change to any of them re-registers the server. */
const CONNECTION_FIELDS = ['transport', 'command', 'args', 'cwd', 'env', 'url', 'headers'] as const

/**
 * The governance service. Every public method is a Remote method whose first
 * parameter is the session token; permissions are asserted per call from the
 * injected auth seam, never trusted from the caller.
 */
/** One live manager registration owned by this plugin. */
interface Registration {
  /** Release handle returned by the official manager. */
  readonly disposer: () => void | Promise<void>
  /** Completion of the release, when one is already pending. */
  readonly settled: Promise<void>
}

/** Await one registration disposer, which may be synchronous or asynchronous. */
function releaseOf(entry: { readonly disposer: () => void | Promise<void> }): Promise<void> {
  const released = entry.disposer()
  return released instanceof Promise ? released : Promise.resolve()
}

export default class McpGovernance extends TypertRemoteService {
  static inject = ['storageDomain', 'mcpManager']
  static Config = Config

  private readonly tables = this.ctx.storageDomain.open(mcpGovernanceDomain)
    .then((domain) => {
      this.ctx.effect(() => () => domain.close(), 'mcpGovernance.domainClose')
      return domain.table('servers')
    })
  /**
   * Central disposer ownership: one pending release per enabled record. The
   * map holds the release completion so `setEnabled(false)`/`remove` can wait
   * for the official unmount to finish before updating the durable record.
   */
  private readonly registrations = new Map<McpServerId, Registration>()

  constructor(ctx: Context, private readonly config: Config) {
    super(ctx, 'mcpGovernance')
    this.ctx.effect(() => () => {
      const pending = [...this.registrations.values()]
      this.registrations.clear()
      return Promise.all(pending.map(releaseOf)).then(() => undefined)
    }, 'mcpGovernance.releaseRegistrations')
  }

  /**
   * Create one governed server. Validates the entry, refuses a duplicate
   * name, registers with the official manager when enabled, and persists the
   * record only after the registration succeeded.
   * @param token - caller session token; requires `mcp.manage`.
   * @param input - create payload.
   * @returns the stored record.
   */
  @Remote
  async create(token: SessionToken, input: CreateMcpServerInput): Promise<McpServerRecord> {
    this.assert(token, 'mcp.manage')
    const name = this.requireValidName(input.name)
    const servers = await this.tables
    if (this.findBy('name', name, servers) !== undefined) {
      throw new RemoteError('mcp-governance/duplicate-name', `a governed server named "${name}" already exists`, { name })
    }
    const entry = this.entryFrom(input, { transport: input.transport })
    const now = this.now()
    const record: McpServerRecord = {
      id: this.newId(),
      name,
      displayName: input.displayName,
      transport: input.transport,
      ...this.connectionFieldsFrom(input),
      toolLoading: input.toolLoading ?? this.config.defaultToolLoading,
      scope: input.scope,
      ...input.businessLine === undefined ? {} : { businessLine: input.businessLine },
      allowedRoles: input.allowedRoles ?? [],
      enabled: input.enabled ?? true,
      createdAt: now,
      updatedAt: now,
    }
    if (input.enabled !== false) await this.register(record, entry)
    await servers.put(record.id, record)
    this.rebuildNameIndex(servers)
    return maskRecord(record)
  }

  /**
   * Update one governed server. `name` is immutable. A change to a connection
   * field deregisters the old entry and registers the new one; when the new
   * registration fails, the old record and registration are restored.
   * @param token - caller session token; requires `mcp.manage`.
   * @param serverId - the record to update.
   * @param input - update payload.
   * @returns the stored record after the change.
   */
  @Remote
  async update(token: SessionToken, serverId: McpServerId, input: UpdateMcpServerInput): Promise<McpServerRecord> {
    this.assert(token, 'mcp.manage')
    const servers = await this.tables
    const current = this.requireRecord(serverId, servers)
    if ('name' in input && input.name !== undefined && input.name !== current.name) {
      throw new RemoteError('mcp-governance/name-immutable', 'the server name cannot be changed after creation', { serverId })
    }
    const merged = mcpServerRecordSchema.parse({
      ...current,
      ...input,
      id: current.id,
      name: current.name,
      createdAt: current.createdAt,
      updatedAt: this.now(),
    }) as unknown as McpServerRecord
    const connectionChanged = CONNECTION_FIELDS.some(field =>
      JSON.stringify(merged[field] ?? null) !== JSON.stringify(current[field] ?? null))
    if (connectionChanged && current.enabled && merged.enabled) {
      // Connection change with a live registration: deregister first, register
      // the new entry, and roll back to the old record and registration on
      // failure so the managed set never diverges from the durable record.
      const entry = this.entryFrom(merged, merged)
      const previous = this.registrations.get(current.id)
      if (previous !== undefined) {
        this.registrations.delete(current.id)
        await this.settleDisposal(previous)
      }
      try {
        await this.register(merged, entry)
      } catch (error) {
        if (previous !== undefined) this.registrations.set(current.id, previous)
        throw error
      }
    } else if (!merged.enabled && current.enabled) {
      await this.release(current.id)
    } else if (merged.enabled && !current.enabled) {
      await this.register(merged, this.entryFrom(merged, merged))
    }
    await servers.put(serverId, merged)
    this.rebuildNameIndex(servers)
    return maskRecord(merged)
  }

  /**
   * Enable or disable the live registration of one record.
   * @param token - caller session token; requires `mcp.manage`.
   * @param serverId - the record to toggle.
   * @param enabled - whether the server asks for a live registration.
   * @returns the stored record after the change.
   */
  @Remote
  async setEnabled(token: SessionToken, serverId: McpServerId, enabled: boolean): Promise<McpServerRecord> {
    this.assert(token, 'mcp.manage')
    const servers = await this.tables
    const current = this.requireRecord(serverId, servers)
    if (enabled === current.enabled) return maskRecord(current)
    const next: McpServerRecord = { ...current, enabled, updatedAt: this.now() }
    if (enabled) {
      await this.register(next, this.entryFrom(next, next))
    } else {
      await this.release(serverId)
    }
    await servers.put(serverId, next)
    this.rebuildNameIndex(servers)
    return maskRecord(next)
  }

  /**
   * Remove one record and its live registration. The registration is released
   * and awaited before the durable delete.
   * @param token - caller session token; requires `mcp.manage`.
   * @param serverId - the record to remove.
   * @returns whether the record existed.
   */
  @Remote
  async remove(token: SessionToken, serverId: McpServerId): Promise<boolean> {
    this.assert(token, 'mcp.manage')
    const servers = await this.tables
    if (servers.get(serverId) === undefined) return false
    await this.release(serverId)
    const removed = await servers.delete(serverId)
    this.rebuildNameIndex(servers)
    return removed
  }

  /**
   * Read one record as a masked view with runtime status.
   * @param token - caller session token; requires `mcp.read`.
   * @param serverId - the record to read.
   * @returns the masked view.
   */
  @Remote
  async get(token: SessionToken, serverId: McpServerId): Promise<McpServerView> {
    this.assert(token, 'mcp.read')
    const servers = await this.tables
    const record = this.requireRecord(serverId, servers)
    return toView(record, this.managerView(record.name))
  }

  /**
   * Read every record as masked views, ordered by creation.
   * @param token - caller session token; requires `mcp.read`.
   * @returns every masked view.
   */
  @Remote
  async list(token: SessionToken): Promise<readonly McpServerView[]> {
    this.assert(token, 'mcp.read')
    const servers = await this.tables
    return [...servers.entries()]
      .map(([, record]) => toView(record, this.managerView(record.name)))
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
  }

  /**
   * Run one official connection test against the stored entry without
   * touching the live instance set.
   * @param token - caller session token; requires `mcp.probe`.
   * @param serverId - the record to test.
   * @returns the official probe outcome.
   */
  @Remote
  async probe(token: SessionToken, serverId: McpServerId): Promise<McpProbeResult> {
    this.assert(token, 'mcp.probe')
    const servers = await this.tables
    const record = this.requireRecord(serverId, servers)
    try {
      return await this.ctx.mcpManager.probe(record.name)
    } catch (error) {
      throw this.probeError(record, error)
    }
  }

  /**
   * Stream the full masked view list on subscription and after every manager
   * status or governance change. Forwards the official manager's `watch`
   * stream and merges the enterprise fields into each snapshot.
   * @param token - caller session token; requires `mcp.read`.
   * @param signal - Client observation lifetime; aborting ends only this stream.
   * @returns masked views until the subscriber or the plugin stops.
   */
  @Remote({ mode: 'stream' })
  async *watch(token: SessionToken, signal: AbortSignal): AsyncIterable<readonly McpServerView[]> {
    this.assert(token, 'mcp.read')
    const servers = await this.tables
    const managerViews = new Map<string, McpManagedServerView>()
    for await (const snapshot of this.ctx.mcpManager.watch(signal)) {
      managerViews.clear()
      for (const view of snapshot) managerViews.set(view.name, view)
      yield [...servers.entries()]
        .map(([, record]) => toView(record, this.managerView(record.name, managerViews)))
        .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
    }
  }

  /** The view the official manager currently reports for one name. */
  private managerView(
    name: string,
    snapshot?: ReadonlyMap<string, McpManagedServerView>,
  ): { status?: McpManagedServerView['status'] | undefined; authorization?: McpOAuthAttemptView | undefined } | undefined {
    const view = snapshot?.get(name) ?? this.ctx.mcpManager.list().find(entry => entry.name === name)
    if (view === undefined) return undefined
    const registered = this.nameIndex.some(([, record]) => record.name === name)
    return {
      status: view.configured || registered ? view.status : undefined,
      ...view.authorization === undefined ? {} : { authorization: view.authorization },
    }
  }

  /** Cached [id, record] rows over the open domain, refreshed by every table write. */
  private nameIndex: readonly (readonly [McpServerId, McpServerRecord])[] = []
  private rebuildNameIndex(servers: { entries(): IterableIterator<[string, McpServerRecord]> }): void {
    this.nameIndex = [...servers.entries()] as unknown as readonly (readonly [McpServerId, McpServerRecord])[]
  }

  /**
   * Resolve and assert one permission through the injected auth seam. Refusal
   * errors (`auth/*`) are the auth service's own RemoteErrors and propagate
   * unchanged; a missing auth service is a composition failure, so it throws a
   * plain Error for the Gateway to classify as `gateway/internal` — this
   * package never redeclares A3's error codes.
   */
  private assert(token: SessionToken, permission: Permission): AuthPrincipal {
    const auth = this.ctx.get('enterpriseAuth') as McpAuth | undefined
    if (auth === undefined) {
      throw new Error(`mcpGovernance: the enterprise auth service is not available to assert ${permission}`)
    }
    return auth.assert(token, permission)
  }

  /** Validate a manager-facing name, mapping rule violations to `invalid-entry`. */
  private requireValidName(name: string): string {
    if (name === '') {
      throw new RemoteError('mcp-governance/invalid-entry', 'the server name must not be empty', { reason: 'name is empty' })
    }
    return name
  }

  /** Throw `not-found` for one missing record. */
  private requireRecord(
    serverId: McpServerId,
    servers: Awaited<typeof this.tables> | { get(id: McpServerId): McpServerRecord | undefined },
  ): McpServerRecord {
    const record = servers.get(serverId)
    if (record === undefined) {
      throw new RemoteError('mcp-governance/not-found', `no governed server ${serverId}`, { serverId })
    }
    return record
  }

  /** Find one record by an exact field value; `undefined` when none matches. */
  private findBy(
    field: 'name',
    value: string,
    servers: { entries(): IterableIterator<[string, McpServerRecord]> },
  ): McpServerRecord | undefined {
    for (const [, record] of servers.entries()) if (record[field] === value) return record
    return undefined
  }

  /** Connection fields of a create input, shaped for the stored record. */
  private connectionFieldsFrom(input: CreateMcpServerInput): Pick<McpServerRecord, 'command' | 'args' | 'cwd' | 'env' | 'url' | 'headers'> {
    return {
      ...input.command === undefined ? {} : { command: input.command },
      ...input.args === undefined ? {} : { args: input.args },
      ...input.cwd === undefined ? {} : { cwd: input.cwd },
      ...input.env === undefined ? {} : { env: input.env },
      ...input.url === undefined ? {} : { url: input.url },
      ...input.headers === undefined ? {} : { headers: input.headers },
    }
  }

  /**
   * Build the manager registration entry from a record or create input and
   * validate every secret-bearing value. Invalid entries fail with
   * `invalid-entry`; malformed transport combinations fail with
   * `invalid-entry` naming the field.
   */
  private entryFrom(
    source: CreateMcpServerInput | McpServerRecord,
    shape: { readonly transport: McpServerRecord['transport'] },
  ): McpServerRegistration {
    const invalid = (field: string, reason: string): RemoteError<'mcp-governance/invalid-entry'> =>
      new RemoteError('mcp-governance/invalid-entry', `${field}: ${reason}`, { field, reason })
    if (source.env !== undefined) {
      for (const [key, value] of Object.entries(source.env)) {
        if (value !== '' && !/^\$\{credential:[A-Za-z_][A-Za-z0-9_]*\}$/.test(value)) {
          throw invalid(`env.${key}`, 'secret values must be a ${credential:REF} template or the empty string')
        }
      }
    }
    if (source.headers !== undefined) {
      for (const [key, value] of Object.entries(source.headers)) {
        if (value !== '' && !/^\$\{credential:[A-Za-z_][A-Za-z0-9_]*\}$/.test(value)) {
          throw invalid(`headers.${key}`, 'secret values must be a ${credential:REF} template or the empty string')
        }
      }
    }
    if (shape.transport === 'stdio') {
      if (!source.command) throw invalid('command', 'a stdio server requires "command"')
      if (source.url !== undefined && source.url !== '') throw invalid('url', 'a stdio server does not take "url"')
      if (source.headers !== undefined && Object.keys(source.headers).length > 0) {
        throw invalid('headers', 'a stdio server does not take "headers"')
      }
    } else {
      if (!source.url) throw invalid('url', 'a streamable-http server requires "url"')
      if (source.command !== undefined && source.command !== '') {
        throw invalid('command', 'a streamable-http server does not take "command"')
      }
      if (source.env !== undefined && Object.keys(source.env).length > 0) {
        throw invalid('env', 'a streamable-http server does not take "env"')
      }
    }
    return {
      transport: shape.transport,
      ...(source.command === undefined ? {} : { command: source.command }),
      ...(source.args === undefined ? {} : { args: [...source.args] }),
      ...(source.cwd === undefined ? {} : { cwd: source.cwd }),
      ...(source.env === undefined ? {} : { env: { ...source.env } }),
      ...(source.url === undefined ? {} : { url: source.url }),
      ...(source.headers === undefined ? {} : { headers: { ...source.headers } }),
      toolLoading: source.toolLoading ?? this.config.defaultToolLoading,
    }
  }

  /**
   * Register one record with the official manager and store the disposer.
   * Name collisions and manager rejections map to `name-taken` and
   * `registration-failed` respectively, never leaking secret values.
   */
  private register(record: McpServerRecord, entry: McpServerRegistration): Promise<void> {
    let disposer: () => void | Promise<void>
    try {
      disposer = this.ctx.mcpManager.register(record.name, entry)
    } catch (error) {
      const reason = (error as Error).message
      if (/already configured or registered|already registered|name is taken|is already/.test(reason)) {
        throw new RemoteError('mcp-governance/name-taken', `the manager already has a server named "${record.name}"`, { name: record.name })
      }
      throw new RemoteError('mcp-governance/registration-failed', `registering "${record.name}" failed: ${reason}`, { name: record.name, reason })
    }
    const settled = Promise.resolve()
    this.registrations.set(record.id, { disposer, settled })
    return Promise.resolve()
  }

  /** Release the live registration of one record and await its completion. */
  private async release(serverId: McpServerId): Promise<void> {
    const pending = this.registrations.get(serverId)
    if (pending === undefined) return
    this.registrations.delete(serverId)
    await this.settleDisposal(pending)
  }

  /** Await one disposer's asynchronous completion, surfacing release failures as `registration-failed`. */
  private async settleDisposal(entry: { readonly disposer: () => void | Promise<void> }): Promise<void> {
    try {
      await releaseOf(entry)
    } catch (error) {
      throw new RemoteError('mcp-governance/registration-failed', 'releasing a registration failed', { name: '', reason: (error as Error).message })
    }
  }

  /** Translate one probe failure into the `probe-failed`/`credential-missing` Remote errors. */
  private probeError(record: McpServerRecord, error: unknown): RemoteError<'mcp-governance/probe-failed'> | RemoteError<'mcp-governance/probe-failed' | 'mcp-governance/credential-missing'> {
    const message = (error as Error).message
    if ((error as { code?: unknown }).code === MISSING_CREDENTIAL_CODE || /is not configured/.test(message)) {
      const reference = credentialReferenceIn(message) ?? 'unknown'
      return new RemoteError('mcp-governance/credential-missing', `the probe of "${record.name}" found no value for ${reference}`, {
        name: record.name, reference,
      })
    }
    const failure = classifyProbeFailure({ stage: 'connect', message })
    return new RemoteError('mcp-governance/probe-failed', `the probe of "${record.name}" failed: ${failure.reason}`, {
      name: record.name, reason: failure.reason,
    })
  }

  /** One ISO 8601 UTC timestamp with millisecond precision. */
  private now(): IsoDateTime {
    return new Date().toISOString()
  }

  /** One fresh record id, branded as `McpServerId` at the call site. */
  private newId(): McpServerId {
    return `mcp-${randomUUID()}` as McpServerId
  }
}
