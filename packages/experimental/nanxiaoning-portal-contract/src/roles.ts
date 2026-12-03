/**
 * Portal role and permission vocabulary.
 *
 * Roles and permissions are frozen values shared by Host assertions, Client
 * menu gating, and tests. The role → permission matrix is owned by the auth
 * plugin (A3-1), not by this package.
 *
 * @module @nanxiaoning/dsh-portal-contract/roles
 */

import type { IsoDateTime, UserId } from './brand.ts'

/** Roles recognized by the P0 portal, in display order. */
export const PORTAL_ROLES = ['clerk', 'review', 'risk', 'leader', 'it'] as const

/** Identifier of a portal role. */
export type RoleId = (typeof PORTAL_ROLES)[number]

/** Permission points recognized by the P0 portal, in contract order. */
export const PORTAL_PERMISSIONS = [
  'portal.enter',
  'personal.use',
  'agent.read',
  'agent.create',
  'agent.write',
  'agent.publish',
  'tool.read',
  'tool.manage',
  'mcp.read',
  'mcp.manage',
  'mcp.probe',
  'skill.read',
  'model.view',
  'session.read.own',
  'session.read.all',
  'admin.view',
  'audit.read',
] as const

/** Identifier of a permission point. */
export type Permission = (typeof PORTAL_PERMISSIONS)[number]

/** The authenticated caller resolved from a session token. */
export interface AuthPrincipal {
  /** Stable user identity. */
  readonly userId: UserId
  /** Login name. */
  readonly username: string
  /** Human-readable name shown in the portal. */
  readonly displayName: string
  /** Roles held by the user at call time. */
  readonly roles: readonly RoleId[]
  /** Effective permissions computed from the role table at call time. */
  readonly permissions: readonly Permission[]
  /** Expiry of the current session. */
  readonly expiresAt: IsoDateTime
}
