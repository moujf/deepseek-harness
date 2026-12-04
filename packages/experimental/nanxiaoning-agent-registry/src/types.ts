/**
 * Public types of the agent registry Host plugin (B1).
 *
 * Type-only surface plus the Host service interface. The lifecycle vocabulary
 * and branded identifiers come from the shared contract. Interface contract:
 * `nanxiaoning-portal/02design/02-插件接口契约.md` §7.
 *
 * @module @nanxiaoning/dsh-agent-registry/types
 */

import type {
  AgentId,
  AgentStatus,
  AuthPrincipal,
  IsoDateTime,
  Page,
  PageQuery,
  Permission,
  SessionToken,
  ToolId,
  UserId,
} from '@nanxiaoning/dsh-portal-contract/types'

/** Who an agent is visible to. */
export type AgentVisibility = 'private' | 'org' | 'public'

/** One agent definition. */
export interface AgentRecord {
  readonly id: AgentId
  readonly name: string
  readonly description: string
  readonly category: string
  readonly ownerId: UserId
  readonly ownerName: string
  readonly status: AgentStatus
  readonly visibility: AgentVisibility
  readonly version: number
  readonly presetId?: string
  readonly skillIds: readonly string[]
  readonly toolIds: readonly ToolId[]
  readonly modelId?: string
  readonly createdAt: IsoDateTime
  readonly updatedAt: IsoDateTime
  readonly publishedAt?: IsoDateTime
  readonly createdBy: UserId
  readonly updatedBy: UserId
}

/** One immutable snapshot of an agent at a version. */
export interface AgentVersion {
  readonly agentId: AgentId
  readonly version: number
  readonly snapshot: AgentRecord
  readonly createdAt: IsoDateTime
  readonly createdBy: UserId
}

/** List projection; hides references, versions, and ownership ids. */
export interface AgentSummary {
  readonly id: AgentId
  readonly name: string
  readonly description: string
  readonly category: string
  readonly status: AgentStatus
  readonly ownerName: string
  readonly version: number
  readonly updatedAt: IsoDateTime
}

/** List filters; `scope:'mine'` is resolved from the principal, never the query. */
export interface AgentQuery extends PageQuery {
  readonly status?: AgentStatus
  readonly category?: string
  readonly ownerId?: UserId
  readonly visibility?: AgentVisibility
  readonly text?: string
  readonly scope?: 'all' | 'mine' | 'external'
}

/** Create-call payload; ownership and status are assigned by the Host. */
export interface CreateAgentInput {
  readonly name: string
  readonly description: string
  readonly category: string
  readonly visibility: AgentVisibility
  readonly presetId?: string
  readonly skillIds?: readonly string[]
  readonly toolIds?: readonly ToolId[]
  readonly modelId?: string
}

/** Update-call payload; `expectedVersion` guards against lost updates. */
export interface UpdateAgentInput {
  readonly expectedVersion: number
  readonly name?: string
  readonly description?: string
  readonly category?: string
  readonly visibility?: AgentVisibility
  readonly presetId?: string
  readonly skillIds?: readonly string[]
  readonly toolIds?: readonly ToolId[]
  readonly modelId?: string
}

/** Plugin configuration. */
export interface Config {
  /** When true, `publish` from draft moves to `pending` instead of `published`. */
  readonly requireApproval: boolean
}

/**
 * Minimal authorization seam consumed from A3. Structurally compatible with
 * `ctx.enterpriseAuth`; the registry never imports the auth package.
 */
export interface AgentAuth {
  /** Resolve the caller or throw the auth error carrying the required permission. */
  assert(token: SessionToken, permission: Permission): AuthPrincipal
  /** Whether the caller holds the permission; never throws. */
  can(token: SessionToken, permission: Permission): boolean
}

/** The Host service behind `ctx.agentRegistry`. */
export interface AgentRegistryService {
  create(token: SessionToken, input: CreateAgentInput): Promise<AgentRecord>
  update(token: SessionToken, agentId: AgentId, input: UpdateAgentInput): Promise<AgentRecord>
  publish(token: SessionToken, agentId: AgentId): Promise<AgentRecord>
  unpublish(token: SessionToken, agentId: AgentId): Promise<AgentRecord>
  reject(token: SessionToken, agentId: AgentId, reason: string): Promise<AgentRecord>
  get(token: SessionToken, agentId: AgentId): Promise<AgentRecord>
  list(token: SessionToken, query: AgentQuery): Promise<Page<AgentSummary>>
  versions(token: SessionToken, agentId: AgentId): Promise<readonly AgentVersion[]>
  watch(token: SessionToken, signal: AbortSignal): AsyncIterable<readonly AgentSummary[]>
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Agent registry Host service (B1). */
    agentRegistry: AgentRegistryService
  }
}
