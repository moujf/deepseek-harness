/**
 * Public types of the enterprise auth Host plugin (A3).
 *
 * Type-only surface plus the interface the Host exposes as `ctx.enterpriseAuth`.
 * Secrets (`passwordHash`, `passwordSalt`) stay on {@link UserRecord}; Remote
 * methods return {@link UserView} or {@link AuthPrincipal}, never the record.
 * Interface contract: `nanxiaoning-portal/02design/02-插件接口契约.md` §3.
 *
 * @module @nanxiaoning/dsh-enterprise-auth/types
 */

import type {
  AuditId,
  AuthPrincipal,
  IsoDateTime,
  Permission,
  RoleId,
  SessionToken,
  UserId,
} from '@nanxiaoning/dsh-portal-contract/types'

/** Credentials accepted by {@link EnterpriseAuth.login}. */
export interface LoginInput {
  /** Login name. */
  readonly username: string
  /** Plaintext password; compared against the stored scrypt hash and never stored. */
  readonly password: string
}

/** A successful login: the opaque token plus the resolved principal. */
export interface LoginResult {
  /** Session token the Client keeps in sessionStorage and passes to every call. */
  readonly token: SessionToken
  /** Principal computed from the role table at issue time. */
  readonly principal: AuthPrincipal
}

/** User shape safe to return over Remote. */
export interface UserView {
  readonly id: UserId
  readonly username: string
  readonly displayName: string
  readonly roles: readonly RoleId[]
  readonly enabled: boolean
  readonly department?: string
}

/** Stored user row; secrets never leave the Host. */
export interface UserRecord extends UserView {
  /** `scrypt$N$r$p$salt$hash`; never a plaintext or reversible encoding. */
  readonly passwordHash: string
  /** Salt hex kept beside the hash for operator tooling; also embedded in the hash string. */
  readonly passwordSalt: string
  readonly createdAt: IsoDateTime
  readonly updatedAt: IsoDateTime
}

/** One seeded role row: the live source of a role's permissions. */
export interface RoleRecord {
  readonly id: RoleId
  readonly name: string
  readonly permissions: readonly Permission[]
}

/** One audit trail entry. */
export interface AuditRecord {
  readonly id: AuditId
  readonly at: IsoDateTime
  readonly userId?: UserId
  readonly action: 'login' | 'logout' | 'denied' | 'mutation'
  readonly permission?: Permission
  readonly method: string
  readonly target?: string
  readonly outcome: 'allow' | 'deny'
  readonly reason?: string
}

/** One bootstrap account declared in plugin configuration. */
export interface BootstrapUser {
  readonly username: string
  readonly displayName: string
  readonly roles: readonly RoleId[]
  /** Environment variable read once, hashed with scrypt, then forgotten. */
  readonly passwordEnv: string
}

/** Plugin configuration (interface contract §3.4). */
export interface Config {
  /** Session token lifetime; defaults to 480 minutes. */
  readonly sessionTtlMinutes: number
  /** Accounts seeded on first start when absent; passwords come from the environment. */
  readonly bootstrapUsers: readonly BootstrapUser[]
  /** Whether password login is allowed; production replaces this with OIDC. */
  readonly allowLocalLogin: boolean
}

/**
 * Host surface consumed by every other enterprise plugin. `assert` and `can`
 * are deliberately not Remote methods: a caller cannot ask the auth service to
 * authorize an arbitrary permission without also being checked.
 */
export interface EnterpriseAuthService {
  /** Authenticate one username/password pair and issue a session token. */
  login(input: LoginInput): Promise<LoginResult>
  /** Revoke one session token; idempotent. */
  logout(token: SessionToken): Promise<void>
  /** Resolve one live session into its principal. */
  currentUser(token: SessionToken): Promise<AuthPrincipal>
  /** Resolve the token and require one permission; throws `auth/*` on refusal. */
  assert(token: SessionToken, permission: Permission): AuthPrincipal
  /** Whether the token currently holds one permission; never throws. */
  can(token: SessionToken, permission: Permission): boolean
  /** Append one audit entry. Fire-and-forget; never throws. */
  audit(record: Omit<AuditRecord, 'id' | 'at'>): void
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Enterprise auth Host service (A3). */
    enterpriseAuth: EnterpriseAuthService
  }
}
