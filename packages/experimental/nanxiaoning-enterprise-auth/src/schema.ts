/**
 * Zod schemas, the storage-domain declaration, and the Remote error codes of
 * the enterprise auth plugin (A3).
 *
 * Interface contract: `nanxiaoning-portal/02design/02-插件接口契约.md` §3.4, §12.
 *
 * @module @nanxiaoning/dsh-enterprise-auth/schema
 */

import { z } from 'zod'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import { PORTAL_PERMISSIONS, PORTAL_ROLES } from '@nanxiaoning/dsh-portal-contract'
import type {
  AuditId,
  Permission,
  RoleId,
  UserId,
} from '@nanxiaoning/dsh-portal-contract/types'
import type { AuditRecord, RoleRecord, UserRecord } from './types.ts'

/** One role identifier, validating stored values against the contract vocabulary. */
export const roleIdSchema = z.enum(PORTAL_ROLES)

/** One permission point, validating stored values against the contract vocabulary. */
export const permissionSchema = z.enum(PORTAL_PERMISSIONS)

/** ISO 8601 UTC timestamp with millisecond precision. */
const isoDateTimeSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u, 'expected an ISO 8601 UTC timestamp')

/** Stored user row. The hash is the only credential material persisted. */
export const userRecordSchema = z.object({
  id: z.string().min(1),
  username: z.string().min(1),
  displayName: z.string().min(1),
  roles: z.array(roleIdSchema),
  enabled: z.boolean(),
  department: z.string().optional(),
  passwordHash: z.string().min(1),
  passwordSalt: z.string(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
})

/** Stored role row. */
export const roleRecordSchema = z.object({
  id: roleIdSchema,
  name: z.string().min(1),
  permissions: z.array(permissionSchema),
})

/** Stored audit row. */
export const auditRecordSchema = z.object({
  id: z.string().min(1),
  at: isoDateTimeSchema,
  userId: z.string().optional(),
  action: z.enum(['login', 'logout', 'denied', 'mutation']),
  permission: permissionSchema.optional(),
  method: z.string().min(1),
  target: z.string().optional(),
  outcome: z.enum(['allow', 'deny']),
  reason: z.string().optional(),
})

/**
 * The `enterprise_auth` v1 domain: users, roles, and the audit trail. The
 * storage layer restricts domain names to `^[a-z][a-z0-9_]*$`, so the
 * hyphenated contract name is spelled with an underscore on the medium.
 */
export const enterpriseAuthDomain = defineDomain({
  name: 'enterprise_auth',
  version: 1,
  tables: {
    users: domainTable<UserId, UserRecord>(userRecordSchema as unknown as z.ZodType<UserRecord>),
    roles: domainTable<RoleId, RoleRecord>(roleRecordSchema as unknown as z.ZodType<RoleRecord>),
    audit: domainTable<AuditId, AuditRecord>(auditRecordSchema as unknown as z.ZodType<AuditRecord>),
  },
})

/** Re-exported permission/role types for schema consumers. */
export type { Permission, RoleId }

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    /** Unknown username or wrong password; deliberately indistinguishable. */
    'auth/invalid-credentials': { readonly username: string }
    /** No token supplied or the token was logged out. */
    'auth/unauthenticated': Record<string, never>
    /** The session TTL elapsed. */
    'auth/expired': Record<string, never>
    /** The account exists but is disabled. */
    'auth/user-disabled': { readonly userId: UserId }
    /** The caller lacks the required permission. */
    'auth/forbidden': { readonly permission: Permission }
  }
}
