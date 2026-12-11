/**
 * Remote error codes and their typed details.
 *
 * Each Host package declares the same codes in its own `src/schema.ts` by
 * augmenting `RemoteErrorDetailsMap` with {@link PortalErrorDetails}. The codes
 * are additive: never rename or reuse one.
 *
 * @module @nanxiaoning/dsh-portal-contract/errors
 */

import type { AgentStatus } from './agents.ts'
import type { AgentId, McpServerId, PersonalItemId, ToolId, UserId } from './brand.ts'
import type { Permission } from './roles.ts'

/** Remote error codes raised by `enterprise-auth`. */
export const AUTH_ERROR_CODES = [
  'auth/invalid-credentials',
  'auth/unauthenticated',
  'auth/expired',
  'auth/user-disabled',
  'auth/forbidden',
] as const

/** Remote error codes raised by `agent-registry`. */
export const AGENT_REGISTRY_ERROR_CODES = [
  'agent-registry/not-found',
  'agent-registry/duplicate-name',
  'agent-registry/version-conflict',
  'agent-registry/invalid-transition',
  'agent-registry/invalid-input',
] as const

/** Remote error codes raised by `tool-catalog`. */
export const TOOL_CATALOG_ERROR_CODES = [
  'tool-catalog/not-found',
  'tool-catalog/duplicate-name',
  'tool-catalog/official-readonly',
  'tool-catalog/invalid-input',
] as const

/** Remote error codes raised by `mcp-governance`. */
export const MCP_GOVERNANCE_ERROR_CODES = [
  'mcp-governance/not-found',
  'mcp-governance/duplicate-name',
  'mcp-governance/name-taken',
  'mcp-governance/name-immutable',
  'mcp-governance/invalid-entry',
  'mcp-governance/registration-failed',
  'mcp-governance/probe-failed',
  'mcp-governance/credential-missing',
] as const

/** Remote error codes raised by `personal-store`. */
export const PERSONAL_STORE_ERROR_CODES = [
  'personal-store/not-found',
  'personal-store/quota-exceeded',
  'personal-store/invalid-kind',
] as const

/** Remote error codes raised by `personal-skills`. */
export const PERSONAL_SKILLS_ERROR_CODES = [
  'personal-skills/not-found',
  'personal-skills/duplicate-name',
  'personal-skills/readonly-source',
  'personal-skills/version-conflict',
  'personal-skills/invalid-input',
] as const

/** Error codes raised by the official gateway itself. */
export const GATEWAY_ERROR_CODES = [
  'gateway/bad-request',
  'gateway/cancelled',
  'gateway/internal',
] as const

/** Every remote error code declared by the portal contract. */
export const PORTAL_ERROR_CODES = [
  ...AUTH_ERROR_CODES,
  ...AGENT_REGISTRY_ERROR_CODES,
  ...TOOL_CATALOG_ERROR_CODES,
  ...MCP_GOVERNANCE_ERROR_CODES,
  ...PERSONAL_STORE_ERROR_CODES,
  ...PERSONAL_SKILLS_ERROR_CODES,
  ...GATEWAY_ERROR_CODES,
] as const

/** Identifier of a portal remote error. */
export type PortalErrorCode = (typeof PORTAL_ERROR_CODES)[number]

/** Details carried by every portal remote error, keyed by code. */
export interface PortalErrorDetails {
  /** An unknown username or a wrong password; deliberately indistinguishable. */
  readonly 'auth/invalid-credentials': { readonly username: string }
  /** No token was supplied or it was already logged out. */
  readonly 'auth/unauthenticated': Record<string, never>
  /** The session TTL elapsed. */
  readonly 'auth/expired': Record<string, never>
  /** The account exists but is disabled. */
  readonly 'auth/user-disabled': { readonly userId: UserId }
  /** The caller lacks the required permission. */
  readonly 'auth/forbidden': { readonly permission: Permission }

  /** The agent does not exist or is not visible to the caller. */
  readonly 'agent-registry/not-found': { readonly agentId: AgentId }
  /** Another agent already uses this name. */
  readonly 'agent-registry/duplicate-name': { readonly name: string }
  /** The caller's expected version is stale. */
  readonly 'agent-registry/version-conflict': { readonly expected: number; readonly actual: number }
  /** The requested status transition is illegal. */
  readonly 'agent-registry/invalid-transition': { readonly from: AgentStatus; readonly to: AgentStatus }
  /** An input field failed validation. */
  readonly 'agent-registry/invalid-input': { readonly field?: string }

  /** The tool does not exist. */
  readonly 'tool-catalog/not-found': { readonly toolId: ToolId }
  /** Another tool already uses this name. */
  readonly 'tool-catalog/duplicate-name': { readonly name: string }
  /** Official tools can only be enabled or disabled, not edited. */
  readonly 'tool-catalog/official-readonly': { readonly toolId: ToolId }
  /** An input field failed validation. */
  readonly 'tool-catalog/invalid-input': { readonly field?: string }

  /** The MCP server does not exist. */
  readonly 'mcp-governance/not-found': { readonly serverId: McpServerId }
  /** Another governed server already uses this name. */
  readonly 'mcp-governance/duplicate-name': { readonly name: string }
  /** The official manager already owns this name. */
  readonly 'mcp-governance/name-taken': { readonly name: string }
  /** The server name cannot be changed after creation. */
  readonly 'mcp-governance/name-immutable': { readonly serverId: McpServerId }
  /** The registration entry failed validation. */
  readonly 'mcp-governance/invalid-entry': { readonly field?: string; readonly reason: string }
  /** The official manager rejected the registration. */
  readonly 'mcp-governance/registration-failed': { readonly name: string; readonly reason: string }
  /** A connection test failed. */
  readonly 'mcp-governance/probe-failed': { readonly name: string; readonly reason: string }
  /** A referenced credential is not configured. */
  readonly 'mcp-governance/credential-missing': { readonly name: string; readonly reference: string }

  /** The personal item does not exist or belongs to someone else. */
  readonly 'personal-store/not-found': { readonly itemId: PersonalItemId }
  /** The owner's quota is exhausted. */
  readonly 'personal-store/quota-exceeded': { readonly limit: number }
  /** The requested item kind is not supported. */
  readonly 'personal-store/invalid-kind': { readonly kind: string }

  /** The skill does not exist under the personal skill directory. */
  readonly 'personal-skills/not-found': { readonly name: string }
  /** Another skill already uses this kebab-case name. */
  readonly 'personal-skills/duplicate-name': { readonly name: string }
  /** The skill lives outside the personal skill directory and stays read-only. */
  readonly 'personal-skills/readonly-source': { readonly path: string }
  /** The caller's expected version is stale. */
  readonly 'personal-skills/version-conflict': { readonly expected: number; readonly actual: number }
  /** An input field failed validation. */
  readonly 'personal-skills/invalid-input': { readonly field?: string }
}

/** Error codes raised by the official gateway itself. */
export type GatewayErrorCode = (typeof GATEWAY_ERROR_CODES)[number]
