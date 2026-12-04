/**
 * Nan Xiaoning P0 identity and permissions Host plugin (A3).
 *
 * Implements the `enterpriseAuth` Typert Remote service: method-level token
 * authentication (login/logout/currentUser), the 5-role × 17-permission
 * matrix, per-call `assert`/`can` used by every other enterprise Host plugin,
 * the scrypt password hash, the 5-failure / 5-minute lockout, and the audit
 * trail. Interface contract:
 * `nanxiaoning-portal/02design/02-插件接口契约.md` §3.
 *
 * Security posture (P0): no Cookie and no `connection.authentication`; the
 * token only constrains the enterprise Remote methods. Sessions live in Host
 * memory and die on restart; users, roles, and audits are durable.
 *
 * @module @nanxiaoning/dsh-enterprise-auth
 */

import { randomBytes, randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { Service } from '@deepseek-ai/cordis'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import type { Domain, KvTable } from '@deepseek-ai/dsh-storage-domain'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import z from '@deepseek-ai/schemastery'
import {
  PORTAL_PERMISSIONS,
  PORTAL_ROLES,
  PORTAL_ROLE_PERMISSIONS,
} from '@nanxiaoning/dsh-portal-contract'
import type {
  AuditId,
  AuthPrincipal,
  IsoDateTime,
  Permission,
  RoleId,
  SessionToken,
  UserId,
} from '@nanxiaoning/dsh-portal-contract/types'
import { enterpriseAuthDomain } from './schema.ts'
import { hashPassword, verifyPassword } from './password.ts'
import type {
  AuditRecord,
  Config as ConfigShape,
  EnterpriseAuthService,
  LoginInput,
  LoginResult,
  RoleRecord,
  UserRecord,
} from './types.ts'

export { defineDomain, domainTable, enterpriseAuthDomain }
export type { Domain, KvTable }
export type {
  AuditRecord,
  BootstrapUser,
  LoginInput,
  LoginResult,
  RoleRecord,
  UserRecord,
  UserView,
} from './types.ts'
export { hashPassword, verifyPassword } from './password.ts'

/** Consecutive failures that trigger a lockout. */
const MAX_FAILURES = 5

/** Lockout duration in milliseconds. */
const LOCKOUT_MS = 5 * 60 * 1000

/** Byte length of a session token before base64url encoding. */
const TOKEN_BYTES = 32

/** Display labels of the seeded roles. */
const ROLE_NAMES: Readonly<Record<RoleId, string>> = {
  clerk: '经办',
  review: '审核',
  risk: '风控',
  leader: '领导',
  it: '管理员',
}

/**
 * Plugin configuration. Defaults match the interface contract: 480-minute
 * sessions, no bootstrap accounts, local password login enabled for P0.
 */
export const Config: z<ConfigShape> = z.object({
  sessionTtlMinutes: z.number().min(0).default(480),
  bootstrapUsers: z.array(z.object({
    username: z.string().min(1),
    displayName: z.string().min(1),
    roles: z.array(z.union(PORTAL_ROLES)),
    passwordEnv: z.string().min(1),
  })).default([]),
  allowLocalLogin: z.boolean().default(true),
}) as unknown as z<ConfigShape>

/** One live session entry; only the token table keeps this state. */
interface Session {
  readonly userId: UserId
  readonly expiresAtMs: number
  readonly expiresAt: IsoDateTime
}

/** Per-username failure bookkeeping for the lockout. */
interface FailureEntry {
  count: number
  lockedUntilMs: number
}

/** Branded id helpers; the raw values are opaque to callers. */
const brandUserId = (value: string): UserId => value as UserId
const brandAuditId = (value: string): AuditId => value as AuditId

/** Current UTC time as an ISO 8601 timestamp with millisecond precision. */
function nowIso(): IsoDateTime {
  return new Date().toISOString()
}

/**
 * The enterprise auth Host service. Remote methods take the session token as
 * their first argument; `assert`/`can`/`audit` are Host-internal.
 */
export default class EnterpriseAuth extends TypertRemoteService implements EnterpriseAuthService {
  static inject = ['storageDomain']
  static Config = Config

  private markReady: (() => void) | undefined
  private readonly ready = new Promise<void>((resolve) => { this.markReady = resolve })
  private usersTable?: KvTable<UserId, UserRecord>
  private rolesTable?: KvTable<RoleId, RoleRecord>
  private auditTable?: KvTable<AuditId, AuditRecord>
  /** Token → session. In memory by design: a restart invalidates every session. */
  private readonly sessions = new Map<string, Session>()
  /** Username → consecutive failures and lock deadline. */
  private readonly failures = new Map<string, FailureEntry>()

  constructor(ctx: Context, private readonly config: ConfigShape) {
    super(ctx, 'enterpriseAuth')
  }

  /** Open the domain, seed the role table, and bootstrap configured accounts. */
  protected async [Service.init](): Promise<void> {
    const domain = await this.ctx.storageDomain.open(enterpriseAuthDomain)
    this.ctx.effect(() => () => domain.close(), 'enterpriseAuth.domainClose')
    this.usersTable = domain.table('users')
    this.rolesTable = domain.table('roles')
    this.auditTable = domain.table('audit')
    await this.seedRoles()
    await this.bootstrapUsers()
    this.markReady?.()
  }

  /**
   * Authenticate one username/password pair.
   *
   * Unknown usernames and wrong passwords are indistinguishable; a disabled
   * account only reports `auth/user-disabled` after its correct password was
   * presented, so the endpoint cannot be used to enumerate accounts.
   * @param input - credentials.
   * @returns the token and its principal.
   * @throws `auth/invalid-credentials`, `auth/user-disabled`.
   */
  @Remote
  async login(input: LoginInput): Promise<LoginResult> {
    await this.ready
    const username = typeof input.username === 'string' ? input.username : ''
    const password = typeof input.password === 'string' ? input.password : ''
    if (!this.config.allowLocalLogin) {
      this.audit({ action: 'login', method: 'login', target: username, outcome: 'deny', reason: 'local login disabled' })
      throw new RemoteError('auth/invalid-credentials', 'invalid username or password', { username })
    }
    const now = Date.now()
    const failure = this.failures.get(username)
    if (failure !== undefined && failure.lockedUntilMs > now) {
      this.audit({ action: 'login', method: 'login', target: username, outcome: 'deny', reason: 'account locked' })
      throw new RemoteError('auth/invalid-credentials', 'invalid username or password', { username })
    }
    if (failure !== undefined && failure.lockedUntilMs !== 0 && failure.lockedUntilMs <= now) {
      this.failures.delete(username)
    }

    const user = this.findUserByUsername(username)
    if (user === undefined) {
      this.recordFailure(username)
      this.audit({ action: 'login', method: 'login', target: username, outcome: 'deny', reason: 'unknown username' })
      throw new RemoteError('auth/invalid-credentials', 'invalid username or password', { username })
    }

    if (!verifyPassword(password, user.passwordHash)) {
      this.recordFailure(username)
      this.audit({
        userId: user.id,
        action: 'login',
        method: 'login',
        target: username,
        outcome: 'deny',
        reason: 'wrong password',
      })
      throw new RemoteError('auth/invalid-credentials', 'invalid username or password', { username })
    }

    if (!user.enabled) {
      this.audit({
        userId: user.id,
        action: 'login',
        method: 'login',
        target: username,
        outcome: 'deny',
        reason: 'user disabled',
      })
      throw new RemoteError('auth/user-disabled', `user "${username}" is disabled`, { userId: user.id })
    }

    this.failures.delete(username)
    const { token, session } = this.issueSession(user)
    this.audit({
      userId: user.id,
      action: 'login',
      method: 'login',
      target: username,
      outcome: 'allow',
    })
    return { token, principal: this.principalOf(user, session) }
  }

  /**
   * End one session. Idempotent: an unknown or already-dead token succeeds.
   * @param token - the token to revoke.
   */
  @Remote
  async logout(token: SessionToken): Promise<void> {
    await this.ready
    const session = this.sessions.get(token)
    this.sessions.delete(token)
    if (session === undefined) return
    this.audit({ userId: session.userId, action: 'logout', method: 'logout', outcome: 'allow' })
  }

  /**
   * Resolve the caller of one live session.
   * @param token - session token.
   * @returns the current principal.
   * @throws `auth/unauthenticated`, `auth/expired`, `auth/user-disabled`.
   */
  @Remote
  async currentUser(token: SessionToken): Promise<AuthPrincipal> {
    await this.ready
    return this.principalFor(token)
  }

  /**
   * Resolve the caller and require one permission. Denials are audited with
   * the required permission before `auth/forbidden` is thrown.
   * @param token - session token.
   * @param permission - permission the calling operation requires.
   * @returns the caller's principal.
   */
  assert(token: SessionToken, permission: Permission): AuthPrincipal {
    const principal = this.principalFor(token)
    if (!principal.permissions.includes(permission)) {
      this.audit({
        userId: principal.userId,
        action: 'denied',
        permission,
        method: 'assert',
        outcome: 'deny',
        reason: `missing permission ${permission}`,
      })
      throw new RemoteError('auth/forbidden', `missing permission ${permission}`, { permission })
    }
    return principal
  }

  /**
   * Whether the caller currently holds one permission. Never throws: any
   * authentication failure yields `false`.
   * @param token - session token.
   * @param permission - permission to test.
   * @returns the answer.
   */
  can(token: SessionToken, permission: Permission): boolean {
    try {
      return this.principalFor(token).permissions.includes(permission)
    } catch {
      return false
    }
  }

  /**
   * Append one audit entry. Writes are fire-and-forget and never throw: losing
   * an audit must not turn a successful operation into a failure.
   * @param record - the entry minus its generated id and timestamp.
   */
  audit(record: Omit<AuditRecord, 'id' | 'at'>): void {
    const table = this.auditTable
    if (table === undefined) return
    const entry: AuditRecord = { id: brandAuditId(`audit-${randomUUID()}`), at: nowIso(), ...record }
    void table.put(entry.id, entry).catch(() => undefined)
  }

  /** Seed one role row per contract role when absent. */
  private async seedRoles(): Promise<void> {
    const table = this.rolesTable
    if (table === undefined) return
    for (const role of PORTAL_ROLES) {
      if (table.get(role) !== undefined) continue
      await table.put(role, { id: role, name: ROLE_NAMES[role], permissions: PORTAL_ROLE_PERMISSIONS[role] })
    }
  }

  /** Create configured accounts that do not exist yet, hashing the env password. */
  private async bootstrapUsers(): Promise<void> {
    const table = this.usersTable
    if (table === undefined) return
    const existing = new Set<string>()
    for (const [, user] of table.entries()) existing.add(user.username)
    const at = nowIso()
    for (const spec of this.config.bootstrapUsers) {
      if (existing.has(spec.username)) continue
      const password = process.env[spec.passwordEnv]
      if (password === undefined || password === '') continue
      const { hash, salt } = hashPassword(password)
      const user: UserRecord = {
        id: brandUserId(`user-${randomUUID()}`),
        username: spec.username,
        displayName: spec.displayName,
        roles: [...spec.roles],
        enabled: true,
        passwordHash: hash,
        passwordSalt: salt,
        createdAt: at,
        updatedAt: at,
      }
      await table.put(user.id, user)
      existing.add(user.username)
    }
  }

  /** The stored user with this exact username, or `undefined`. */
  private findUserByUsername(username: string): UserRecord | undefined {
    const table = this.usersTable
    if (table === undefined) return undefined
    for (const [, user] of table.entries()) {
      if (user.username === username) return user
    }
    return undefined
  }

  /** Count one failed attempt and arm the lockout at the threshold. */
  private recordFailure(username: string): void {
    const entry = this.failures.get(username) ?? { count: 0, lockedUntilMs: 0 }
    entry.count += 1
    if (entry.count >= MAX_FAILURES) entry.lockedUntilMs = Date.now() + LOCKOUT_MS
    this.failures.set(username, entry)
  }

  /** Mint one token and record its session. */
  private issueSession(user: UserRecord): { readonly token: SessionToken; readonly session: Session } {
    const now = Date.now()
    const expiresAtMs = now + this.config.sessionTtlMinutes * 60_000
    let token = randomBytes(TOKEN_BYTES).toString('base64url') as SessionToken
    while (this.sessions.has(token)) token = randomBytes(TOKEN_BYTES).toString('base64url') as SessionToken
    const session: Session = { userId: user.id, expiresAtMs, expiresAt: new Date(expiresAtMs).toISOString() }
    this.sessions.set(token, session)
    return { token, session }
  }

  /** Resolve and validate one token into its principal. */
  private principalFor(token: SessionToken): AuthPrincipal {
    const session = this.sessions.get(token)
    if (session === undefined) {
      throw new RemoteError('auth/unauthenticated', 'no live session for this token', {})
    }
    if (session.expiresAtMs <= Date.now()) {
      this.sessions.delete(token)
      throw new RemoteError('auth/expired', 'the session has expired', {})
    }
    const user = this.usersTable?.get(session.userId)
    if (user === undefined) {
      this.sessions.delete(token)
      throw new RemoteError('auth/unauthenticated', 'no live session for this token', {})
    }
    if (!user.enabled) {
      throw new RemoteError('auth/user-disabled', `user "${user.username}" is disabled`, { userId: user.id })
    }
    return this.principalOf(user, session)
  }

  /** Compute a principal with permissions read from the live role table. */
  private principalOf(user: UserRecord, session: Session): AuthPrincipal {
    return {
      userId: user.id,
      username: user.username,
      displayName: user.displayName,
      roles: [...user.roles],
      permissions: this.effectivePermissions(user.roles),
      expiresAt: session.expiresAt,
    }
  }

  /**
   * Effective permissions of a role set, read from the live table so a role
   * adjustment takes effect on the next `assert` without a restart.
   */
  private effectivePermissions(roles: readonly RoleId[]): readonly Permission[] {
    const held = new Set<Permission>()
    for (const role of roles) {
      const row = this.rolesTable?.get(role)
      const permissions = row?.permissions ?? PORTAL_ROLE_PERMISSIONS[role]
      for (const permission of permissions) held.add(permission)
    }
    return PORTAL_PERMISSIONS.filter(permission => held.has(permission))
  }
}
