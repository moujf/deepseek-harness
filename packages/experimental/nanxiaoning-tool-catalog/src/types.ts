/**
 * Public Host types of the tool catalog (C1), safe for Client imports: no
 * runtime plugin surface, no Host-only service contracts beyond the type
 * declarations. Interface contract: `nanxiaoning-portal/02design/02-插件接口契约.md` §8.
 *
 * @module @nanxiaoning/dsh-tool-catalog/types
 */

import type {} from '@deepseek-ai/cordis'
import type {
  AuthPrincipal,
  IsoDateTime,
  JsonObject,
  McpServerId,
  Page,
  PageQuery,
  Permission,
  SessionToken,
  ToolId,
} from '@nanxiaoning/dsh-portal-contract/types'

/** Delivery channel kind of one cataloged tool. */
export type ToolKind = 'native' | 'rpa' | 'a2a' | 'mcp' | 'http'

/** Whether a record was synced from the official registry or created by the enterprise. */
export type ToolSource = 'official' | 'enterprise'

/** How the tool authenticates when invoked. */
export type ToolAuthKind = 'none' | 'api-key' | 'oauth2' | 'mtls' | 'credential-ref'

/** One cataloged tool. */
export interface ToolRecord {
  readonly id: ToolId
  readonly name: string
  readonly displayName: string
  readonly description: string
  readonly kind: ToolKind
  readonly source: ToolSource
  readonly endpoint?: string
  readonly authKind?: ToolAuthKind
  readonly credentialRef?: string
  readonly mcpServerId?: McpServerId
  readonly businessLine?: string
  readonly enabled: boolean
  readonly metadata: JsonObject
  readonly createdAt: IsoDateTime
  readonly updatedAt: IsoDateTime
}

/** List filters over the catalog; `text` matches name, display name, and description. */
export interface ToolQuery extends PageQuery {
  readonly kind?: ToolKind
  readonly enabled?: boolean
  readonly text?: string
  readonly businessLine?: string
}

/** Counts of one official-sync pass. */
export interface SyncOfficialResult {
  readonly added: number
  readonly updated: number
  readonly removed: number
}

/** Input of one enterprise tool creation. */
export interface CreateToolInput {
  readonly name: string
  readonly displayName: string
  readonly description: string
  readonly kind: ToolKind
  readonly endpoint?: string
  readonly authKind?: ToolAuthKind
  readonly credentialRef?: string
  readonly mcpServerId?: McpServerId
  readonly businessLine?: string
  readonly enabled?: boolean
  readonly metadata?: JsonObject
}

/**
 * Enterprise-owned fields only: `name`/`kind` are immutable and `source` is
 * derived, so none of the three appears here (interface contract §8).
 */
export type UpdateToolInput = Partial<Omit<CreateToolInput, 'name' | 'kind'>>

/**
 * Minimal authorization surface this package consumes. The real
 * `enterpriseAuth` service (A3) is structurally compatible; tests substitute
 * their own implementation through the same injection point.
 */
export interface ToolAuth {
  /** Resolve the caller or throw the auth error carrying the required permission. */
  assert(token: SessionToken, permission: Permission): AuthPrincipal
  /** Whether the caller holds the permission; never throws. */
  can(token: SessionToken, permission: Permission): boolean
}

/**
 * The official tool registry surface consumed by `syncOfficial`: the read side
 * of `ctx.tools` (`ToolsService.getAll()` returns these entries).
 */
export interface OfficialToolSource {
  /** Official tool definitions visible to the unscoped root. */
  getAll(): readonly { readonly name: string; readonly description: string; readonly parameters: Record<string, unknown> }[]
}

/** The Host service exposed as `ctx.toolCatalog`. */
export interface ToolCatalog {
  create(token: SessionToken, input: CreateToolInput): Promise<ToolRecord>
  update(token: SessionToken, id: ToolId, input: UpdateToolInput): Promise<ToolRecord>
  setEnabled(token: SessionToken, id: ToolId, enabled: boolean): Promise<ToolRecord>
  remove(token: SessionToken, id: ToolId): Promise<boolean>
  get(token: SessionToken, id: ToolId): Promise<ToolRecord>
  list(token: SessionToken, query: ToolQuery): Promise<Page<ToolRecord>>
  syncOfficial(token: SessionToken): Promise<SyncOfficialResult>
  watch(token: SessionToken, signal: AbortSignal): AsyncIterable<readonly ToolRecord[]>
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Tool catalog Host service (C1); provided by `@nanxiaoning/dsh-tool-catalog`. */
    toolCatalog: ToolCatalog
    /** Official tool registry read surface used by `syncOfficial`. */
    tools: OfficialToolSource
  }
}
