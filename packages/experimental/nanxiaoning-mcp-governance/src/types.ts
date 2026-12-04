/**
 * Type surface of the Nan Xiaoning MCP governance plugin (C4).
 *
 * Types and declaration merging only — safe for the Client compilation face
 * to import. The branded ids and permission vocabulary come from the shared
 * contract; runtime status and probe/OAuth view shapes are reused from the
 * official MCP packages, never redeclared here (see `02-插件接口契约.md` §9.1).
 *
 * @module @nanxiaoning/dsh-mcp-governance/types
 */

import type { McpManagedServerStatus } from '@deepseek-ai/dsh-mcp-manager/types'
import type { McpOAuthAttemptView, McpProbeResult } from '@deepseek-ai/dsh-mcp-client/types'
import type {
  AuthPrincipal,
  IsoDateTime,
  McpServerId,
  Permission,
  RoleId,
  SessionToken,
} from '@nanxiaoning/dsh-portal-contract/types'

/** Deployment scope of one governed MCP server. */
export type McpScope = 'global' | 'project'

/** Transport kinds the official manager registers. */
export type McpTransport = 'stdio' | 'streamable-http'

/** When a governed server's tools join the tool list. */
export type McpToolLoading = 'eager' | 'on-demand'

/**
 * One governed MCP server as stored in the `mcp-governance` domain. `env` and
 * `headers` values must be a `${credential:REF}` template or the empty string —
 * plaintext secrets are refused at every write boundary.
 */
export interface McpServerRecord {
  /** Stable record key; also the namespace used for manager registration. */
  readonly id: McpServerId
  /** Registration name; immutable after creation, unique within the domain. */
  readonly name: string
  /** Human-readable label shown by the management UI. */
  readonly displayName: string
  /** Which transport the registered entry uses. */
  readonly transport: McpTransport
  /** stdio: executable used to start the server. */
  readonly command?: string
  /** stdio: arguments passed without shell interpolation. */
  readonly args?: readonly string[]
  /** stdio: working directory for the child process. */
  readonly cwd?: string
  /** stdio: extra child environment; values are `${credential:REF}` templates or `''`. */
  readonly env?: Readonly<Record<string, string>>
  /** streamable-http: MCP endpoint URL. */
  readonly url?: string
  /** streamable-http: extra request headers; same value rule as `env`. */
  readonly headers?: Readonly<Record<string, string>>
  /** When the server's tools join the tool list. */
  readonly toolLoading: McpToolLoading
  /** Deployment scope; retained as enterprise metadata. */
  readonly scope: McpScope
  /** Owning business line, for reporting only. */
  readonly businessLine?: string
  /** Roles whose sessions may use this server; retained as enterprise metadata. */
  readonly allowedRoles: readonly RoleId[]
  /** Whether the record asks for a live manager registration. */
  readonly enabled: boolean
  /** Creation time, ISO 8601 UTC. */
  readonly createdAt: IsoDateTime
  /** Last change time, ISO 8601 UTC. */
  readonly updatedAt: IsoDateTime
}

/**
 * The read model returned by `get`/`list`/`watch`: the stored record plus the
 * official runtime status and the latest OAuth attempt. `env`/`headers` values
 * are masked before leaving the Host: only `${credential:REF}` templates are
 * preserved; every other value reads as `'***'`.
 */
export interface McpServerView extends McpServerRecord {
  /** Runtime status reported by the official manager; `disabled` while unregistered. */
  readonly status: McpManagedServerStatus
  /** Latest explicit OAuth authorization attempt, when one exists. */
  readonly authorization?: McpOAuthAttemptView
}

/** Create-call payload; see {@link McpServerRecord} for field meanings. */
export interface CreateMcpServerInput {
  readonly name: string
  readonly displayName: string
  readonly transport: McpTransport
  readonly command?: string
  readonly args?: readonly string[]
  readonly cwd?: string
  readonly env?: Readonly<Record<string, string>>
  readonly url?: string
  readonly headers?: Readonly<Record<string, string>>
  readonly toolLoading?: McpToolLoading
  readonly scope: McpScope
  readonly businessLine?: string
  readonly allowedRoles?: readonly RoleId[]
  readonly enabled?: boolean
}

/**
 * Update-call payload. `name` is immutable: passing it fails with
 * `mcp-governance/name-immutable`. Connection-field changes re-register the
 * server under the official manager.
 */
export type UpdateMcpServerInput = Partial<Omit<CreateMcpServerInput, 'name'>>

/** The outcome of one connection test, reused verbatim from the official client. */
export type McpProbeOutcome = McpProbeResult

/**
 * Minimal auth seam this plugin consumes. Structurally compatible with the
 * `enterpriseAuth` service (A3): `assert` resolves the principal or throws an
 * `auth/*` RemoteError; `can` answers without throwing. Consumed through
 * service injection, never imported from the auth package, so C4 and A3 stay
 * parallel-buildable.
 */
export interface McpAuth {
  /** Resolve the caller and require a permission, throwing on refusal. */
  assert(token: SessionToken, permission: Permission): AuthPrincipal
  /** Whether the caller holds a permission; never throws. */
  can(token: SessionToken, permission: Permission): boolean
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** The MCP governance service (C4). */
    mcpGovernance: McpGovernanceService
  }
}

/** The Host service class type consumers see on `ctx.mcpGovernance`. */
export interface McpGovernanceService {
  /** Create one governed server record and register it when enabled. */
  create(token: SessionToken, input: CreateMcpServerInput): Promise<McpServerRecord>
  /** Change non-connection or connection fields; re-registers on connection change. */
  update(token: SessionToken, serverId: McpServerId, input: UpdateMcpServerInput): Promise<McpServerRecord>
  /** Enable or disable the live registration. */
  setEnabled(token: SessionToken, serverId: McpServerId, enabled: boolean): Promise<McpServerRecord>
  /** Remove the record and its registration. */
  remove(token: SessionToken, serverId: McpServerId): Promise<boolean>
  /** Read one record with runtime status and masked secrets. */
  get(token: SessionToken, serverId: McpServerId): Promise<McpServerView>
  /** Read every record with runtime status and masked secrets. */
  list(token: SessionToken): Promise<readonly McpServerView[]>
  /** Run one official connection test against the stored entry. */
  probe(token: SessionToken, serverId: McpServerId): Promise<McpProbeOutcome>
  /** Stream the full masked view list after every change. */
  watch(token: SessionToken, signal: AbortSignal): AsyncIterable<readonly McpServerView[]>
}
