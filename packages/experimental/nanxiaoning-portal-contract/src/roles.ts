/**
 * Portal role and permission vocabulary.
 *
 * Roles and permissions are frozen values shared by Host assertions, Client
 * menu gating, and tests. The role → permission matrix is the single source
 * of truth for both sides; the auth plugin (A3) seeds its role table from it
 * and every `assert` re-derives effective permissions from the live table.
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

/**
 * The P0 role → permission matrix.
 *
 * `clerk` is the baseline business user; `review` adds the authoring and
 * publish rights; `risk` adds the cross-session and audit read rights;
 * `leader` adds the admin console view; `it` holds every permission.
 */
export const PORTAL_ROLE_PERMISSIONS: Readonly<Record<RoleId, readonly Permission[]>> = {
  clerk: [
    'portal.enter',
    'personal.use',
    'agent.read',
    'tool.read',
    'mcp.read',
    'skill.read',
    'model.view',
    'session.read.own',
  ],
  review: [
    'portal.enter',
    'personal.use',
    'agent.read',
    'agent.create',
    'agent.write',
    'agent.publish',
    'tool.read',
    'mcp.read',
    'skill.read',
    'model.view',
    'session.read.own',
  ],
  risk: [
    'portal.enter',
    'personal.use',
    'agent.read',
    'tool.read',
    'mcp.read',
    'skill.read',
    'model.view',
    'session.read.own',
    'session.read.all',
    'audit.read',
  ],
  leader: [
    'portal.enter',
    'personal.use',
    'agent.read',
    'tool.read',
    'mcp.read',
    'skill.read',
    'model.view',
    'session.read.own',
    'session.read.all',
    'admin.view',
  ],
  it: [...PORTAL_PERMISSIONS],
}

/**
 * Effective permissions of a set of roles: the union of each role's matrix
 * entry, returned in {@link PORTAL_PERMISSIONS} order so callers and tests see
 * one stable sequence.
 * @param roles - roles held by the user at call time.
 * @returns deduplicated permissions in contract order.
 */
export function permissionsFor(roles: readonly RoleId[]): readonly Permission[] {
  const held = new Set<Permission>()
  for (const role of roles) {
    for (const permission of PORTAL_ROLE_PERMISSIONS[role]) held.add(permission)
  }
  return PORTAL_PERMISSIONS.filter(permission => held.has(permission))
}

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
