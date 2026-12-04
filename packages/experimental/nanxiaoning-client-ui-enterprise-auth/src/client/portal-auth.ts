/**
 * Browser-side enterprise session service (`ctx.portalAuth`).
 *
 * Owns the state machine the login gate and the portal shell consume:
 * `bootstrapping → anonymous | authenticated | error`, with `authenticating`
 * during a credential exchange. The token is the only mutable credential; the
 * principal is refreshed from `currentUser` at boot and at login.
 *
 * Contract: `nanxiaoning-portal/02design/02-插件接口契约.md` §3.5. The service
 * never mounts, logs, or manages transport: it only calls the generated
 * `ctx.remote.enterpriseAuth` methods and persists the token in the injected
 * session store.
 *
 * @module @nanxiaoning/dsh-client-ui-enterprise-auth/client/portal-auth
 */

import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { Observable } from '@nanxiaoning/dsh-portal-contract'
import type { AuthPrincipal, Permission, SessionToken } from '@nanxiaoning/dsh-portal-contract/types'
import type { LoginInput, LoginResult } from '@nanxiaoning/dsh-enterprise-auth/types'
import { mapRemoteError } from './errors.ts'
import type { MappedRemoteError } from './errors.ts'
import { browserSessionStorage, createSessionStore } from './session.ts'
import type { SessionStorageLike, SessionStore } from './session.ts'
import { PortalAuthError } from './types.ts'
import type { AuthState, LoginOutcome, PortalAuth } from './types.ts'

/**
 * The generated `remote.enterpriseAuth` surface this service consumes.
 *
 * Every method resolves to a `RemoteResult`; the Gateway folds carrier failures
 * into the `error` branch, so only assembly faults reject.
 */
export interface EnterpriseAuthRemote {
  login(input: LoginInput): Promise<RemoteResult<LoginResult>>
  currentUser(token: SessionToken): Promise<RemoteResult<AuthPrincipal>>
  logout(token: SessionToken): Promise<RemoteResult<void>>
}

/** Construction options; every external effect is replaceable in tests. */
export interface PortalAuthOptions {
  /** Generated Remote namespace mounted by the plugin. */
  readonly remote: EnterpriseAuthRemote
  /** Token storage; defaults to `globalThis.sessionStorage` at construction. */
  readonly sessionStorage?: SessionStorageLike
  /** Clock in epoch milliseconds; defaults to `Date.now`. */
  readonly now?: () => number
}

/** One auth state value with synchronous change notification. */
class AuthStateSource implements Observable<AuthState> {
  private value: AuthState = { status: 'bootstrapping' }
  private readonly listeners = new Set<() => void>()

  /** Current state for `useSyncExternalStore` and plain readers. */
  readonly getSnapshot = (): AuthState => this.value

  /**
   * Subscribe to state changes.
   * @param listener - called after every transition.
   * @returns unsubscribe.
   */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Replace the value and notify every listener synchronously. */
  set(next: AuthState): void {
    this.value = next
    for (const listener of [...this.listeners]) listener()
  }
}

/**
 * The portal session service provided as `ctx.portalAuth`.
 *
 * State rules:
 * - `start()` reads the stored token and validates it through `currentUser`;
 *   `auth/expired` and `auth/unauthenticated` clear the token and go anonymous.
 * - `login()` persists the returned token and atomically becomes authenticated.
 *   Refusals are values (`LoginOutcome`), never exceptions.
 * - `logout()` clears local state first and then revokes the token remotely;
 *   it is idempotent and all later calls are no-ops.
 * - `requireToken()` is the only accessor that throws: `auth/unauthenticated`
 *   when no session exists, `auth/expired` when the principal's `expiresAt`
 *   has elapsed (in which case the local session is cleared).
 */
export class PortalAuthService implements PortalAuth {
  private readonly source = new AuthStateSource()
  /** Observable state consumed by the login gate and the shell. */
  readonly state: Observable<AuthState> = this.source

  private readonly remote: EnterpriseAuthRemote
  private readonly store: SessionStore
  private readonly now: () => number
  private principalValue: AuthPrincipal | undefined
  private tokenValue: SessionToken | undefined
  private started = false

  constructor(options: PortalAuthOptions) {
    this.remote = options.remote
    this.now = options.now ?? (() => Date.now())
    this.store = createSessionStore(options.sessionStorage ?? browserSessionStorage())
  }

  /**
   * Restore the session once per instance: read the stored token, validate it
   * with `currentUser`, and enter the matching state.
   * @returns after the initial state settles.
   */
  async start(): Promise<void> {
    if (this.started) return
    this.started = true
    const stored = this.store.read()
    if (stored === undefined) {
      this.source.set({ status: 'anonymous' })
      return
    }
    this.tokenValue = stored
    const principal = await this.resolveCurrentUser(stored)
    if (principal === undefined) return
    this.principalValue = principal
    this.source.set({ status: 'authenticated', principal })
  }

  /**
   * Exchange credentials for a session.
   * @param username - login name.
   * @param password - plaintext password; never retained locally.
   * @returns the outcome; refusals are `{ kind: 'failed' }`, not exceptions.
   */
  async login(username: string, password: string): Promise<LoginOutcome> {
    this.tokenValue = undefined
    this.principalValue = undefined
    this.store.clear()
    this.source.set({ status: 'authenticating' })
    let result: RemoteResult<LoginResult>
    try {
      result = await this.remote.login({ username, password })
    } catch (error) {
      const mapped = mapRemoteError(error)
      this.clearSession()
      return { kind: 'failed', code: mapped.code, message: mapped.message }
    }
    if (!result.ok) {
      const mapped = mapRemoteError(result.error)
      this.clearSession()
      return { kind: 'failed', code: mapped.code, message: mapped.message }
    }
    const { token, principal } = result.value
    if (this.isExpired(principal)) {
      this.clearSession()
      return { kind: 'failed', code: 'auth/expired', message: 'the session has expired' }
    }
    this.tokenValue = token
    this.principalValue = principal
    this.store.write(token)
    this.source.set({ status: 'authenticated', principal })
    return { kind: 'ok', principal }
  }

  /**
   * Clear the local session and revoke the token when one exists. The local
   * state is cleared first, so a slow or failing Host cannot trap the user in
   * an authenticated shell after they asked to leave.
   * @returns after the revocation attempt settles.
   */
  async logout(): Promise<void> {
    const token = this.tokenValue ?? this.store.read()
    this.clearSession()
    if (token === undefined) return
    try {
      await this.remote.logout(token)
    } catch {
      // The Host revokes sessions idempotently; a failed call still leaves the
      // local tab anonymous, and the next login supersedes the old token.
    }
  }

  /** The signed-in principal, if any. */
  principal(): AuthPrincipal | undefined {
    return this.principalValue
  }

  /** The current session token, if any. Does not validate expiry. */
  token(): SessionToken | undefined {
    return this.tokenValue
  }

  /**
   * The token, or a typed error that tells the caller to show the login gate.
   * An elapsed principal is cleared as a side effect.
   * @returns the live token.
   * @throws {@link PortalAuthError} with `auth/unauthenticated` or `auth/expired`.
   */
  requireToken(): SessionToken {
    const token = this.tokenValue
    const principal = this.principalValue
    if (token === undefined || principal === undefined) {
      this.clearSession()
      throw new PortalAuthError('auth/unauthenticated')
    }
    if (this.isExpired(principal)) {
      this.clearSession()
      throw new PortalAuthError('auth/expired')
    }
    return token
  }

  /**
   * Whether the current principal holds one permission.
   * @param permission - permission point to test.
   * @returns `false` when anonymous or expired.
   */
  can(permission: Permission): boolean {
    const principal = this.principalValue
    if (principal === undefined || this.isExpired(principal)) return false
    return principal.permissions.includes(permission)
  }

  /**
   * Subscribe to auth state changes.
   * @param listener - called after every transition.
   * @returns unsubscribe.
   */
  subscribe(listener: () => void): () => void {
    return this.state.subscribe(listener)
  }

  /** Validate the stored token and translate failures into the boot states. */
  private async resolveCurrentUser(token: SessionToken): Promise<AuthPrincipal | undefined> {
    let result: RemoteResult<AuthPrincipal>
    try {
      result = await this.remote.currentUser(token)
    } catch (error) {
      this.failBootstrap(mapRemoteError(error))
      return undefined
    }
    if (!result.ok) {
      this.failBootstrap(mapRemoteError(result.error))
      return undefined
    }
    if (this.isExpired(result.value)) {
      this.clearSession()
      return undefined
    }
    return result.value
  }

  /**
   * Boot failure: auth errors return to the gate; anything else is surfaced as
   * a system error while still discarding the unusable local token.
   */
  private failBootstrap(mapped: MappedRemoteError): void {
    this.tokenValue = undefined
    this.principalValue = undefined
    this.store.clear()
    if (mapped.kind === 'unauthenticated' || mapped.kind === 'expired') {
      this.source.set({ status: 'anonymous' })
      return
    }
    this.source.set({ status: 'error', message: mapped.message })
  }

  /** Forget the local session and announce the anonymous state. */
  private clearSession(): void {
    this.tokenValue = undefined
    this.principalValue = undefined
    this.store.clear()
    this.source.set({ status: 'anonymous' })
  }

  /** Whether the principal's ISO expiry is at or before the injected clock. */
  private isExpired(principal: AuthPrincipal): boolean {
    const expiresAt = Date.parse(principal.expiresAt)
    if (Number.isNaN(expiresAt)) return true
    return expiresAt <= this.now()
  }
}
