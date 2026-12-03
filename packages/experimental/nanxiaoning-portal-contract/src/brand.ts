/**
 * Compile-time branded identifiers shared by the portal Host and Client.
 *
 * A brand makes structurally identical strings non-interchangeable, so a
 * `UserId` cannot be passed where an `AgentId` is expected.
 *
 * @module @nanxiaoning/dsh-portal-contract/brand
 */

declare const brand: unique symbol

/** A value carrying a compile-time-only brand `B`. */
export type Brand<T, B extends string> = T & { readonly [brand]: B }

/** Identity of a portal user. */
export type UserId = Brand<string, 'UserId'>

/** Opaque session token issued by `enterpriseAuth.login`. */
export type SessionToken = Brand<string, 'SessionToken'>

/** Identity of a registered agent. */
export type AgentId = Brand<string, 'AgentId'>

/** Identity of a cataloged tool. */
export type ToolId = Brand<string, 'ToolId'>

/** Identity of a governed MCP server. */
export type McpServerId = Brand<string, 'McpServerId'>

/** Identity of an item in a user's personal workspace. */
export type PersonalItemId = Brand<string, 'PersonalItemId'>

/** Identity of an audit record. */
export type AuditId = Brand<string, 'AuditId'>

/** ISO 8601 timestamp in UTC with millisecond precision. */
export type IsoDateTime = string
