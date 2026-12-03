/**
 * Public type-only subpath of the portal contract, required for Typert Remote
 * boundary types. Runtime constants stay on the package root.
 *
 * @module @nanxiaoning/dsh-portal-contract/types
 */

export type { AgentStatus } from './agents.ts'
export type {
  AgentId,
  AuditId,
  Brand,
  IsoDateTime,
  McpServerId,
  PersonalItemId,
  SessionToken,
  ToolId,
  UserId,
} from './brand.ts'
export type { JsonObject, JsonPrimitive, JsonValue } from './json.ts'
export type { Observable } from './observable.ts'
export type { AuthPrincipal, Permission, RoleId } from './roles.ts'
export type {
  PortalPageDescriptor,
  PortalPageGroup,
  PortalPageProps,
  PortalPageSnapshot,
  PortalSlotDeclaration,
  PortalSlotKind,
  PortalSlotScope,
} from './pages.ts'
export type { Page, PageQuery } from './pagination.ts'
export type { GatewayErrorCode, PortalErrorCode, PortalErrorDetails } from './errors.ts'
