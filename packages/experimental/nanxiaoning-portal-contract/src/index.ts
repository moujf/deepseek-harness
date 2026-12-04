/**
 * Shared P0 portal contract: branded identifiers, JSON shapes, role and
 * permission vocabulary, page descriptors, pagination, and remote error codes.
 *
 * This is a pure type and constant package. It exports no plugin entry, does
 * not declare `dsh.bundle`, and must never import Host or Client packages.
 *
 * @module @nanxiaoning/dsh-portal-contract
 */

export type { AgentId, AuditId, Brand, IsoDateTime, McpServerId, PersonalItemId, SessionToken, ToolId, UserId } from './brand.ts'
export type { AgentStatus } from './agents.ts'
export type { JsonObject, JsonPrimitive, JsonValue } from './json.ts'
export type { Observable } from './observable.ts'
export { PORTAL_PERMISSIONS, PORTAL_ROLES, PORTAL_ROLE_PERMISSIONS, permissionsFor } from './roles.ts'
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
export {
  AGENT_REGISTRY_ERROR_CODES,
  AUTH_ERROR_CODES,
  GATEWAY_ERROR_CODES,
  MCP_GOVERNANCE_ERROR_CODES,
  PERSONAL_STORE_ERROR_CODES,
  PORTAL_ERROR_CODES,
  TOOL_CATALOG_ERROR_CODES,
} from './errors.ts'
export type { GatewayErrorCode, PortalErrorCode, PortalErrorDetails } from './errors.ts'
