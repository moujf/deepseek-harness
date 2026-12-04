/**
 * Client identity types and the `ctx.portalAuth` service contract.
 *
 * Mirrors `nanxiaoning-portal/02design/02-插件接口契约.md` §3.5. The token is
 * stored in `sessionStorage['nx.session']` by the service implementation; this
 * module only declares the surface so the shell can type its consumption.
 *
 * @module @nanxiaoning/dsh-client-ui-enterprise-auth/client
 */

import type { Observable } from '@nanxiaoning/dsh-portal-contract'
import type { AuthPrincipal, Permission, SessionToken } from '@nanxiaoning/dsh-portal-contract/types'

/** Lifecycle of the client half of the enterprise session. */
export type AuthState =
  | { readonly status: 'bootstrapping' }
  | { readonly status: 'anonymous' }
  | { readonly status: 'authenticating' }
  | { readonly status: 'authenticated'; readonly principal: AuthPrincipal }
  | { readonly status: 'error'; readonly message: string }

/** Outcome of one login attempt; refusals are values, not exceptions. */
export type LoginOutcome =
  | { readonly kind: 'ok'; readonly principal: AuthPrincipal }
  | { readonly kind: 'failed'; readonly code: string; readonly message: string }

/** The two conditions that force a return to the login gate. */
export type PortalAuthErrorCode = 'auth/unauthenticated' | 'auth/expired'

/** Raised by {@link PortalAuth.requireToken} when the session is unusable. */
export class PortalAuthError extends Error {
  /** Which session condition rejected the call. */
  readonly code: PortalAuthErrorCode

  /**
   * @param code - the session condition.
   * @param message - optional detail; defaults to the code.
   */
  constructor(code: PortalAuthErrorCode, message?: string) {
    super(message ?? code)
    this.name = 'PortalAuthError'
    this.code = code
  }
}

/** Browser-side enterprise session service. */
export interface PortalAuth {
  /** Current state, readable through React's `useSyncExternalStore`. */
  readonly state: Observable<AuthState>
  /** Attempt a login and persist the returned token in sessionStorage. */
  login(username: string, password: string): Promise<LoginOutcome>
  /** Clear the local session; safe when already anonymous. */
  logout(): Promise<void>
  /** The signed-in principal, if any. */
  principal(): AuthPrincipal | undefined
  /** The session token, if any. */
  token(): SessionToken | undefined
  /** The token, or a {@link PortalAuthError} when absent or expired. */
  requireToken(): SessionToken
  /** Whether the current principal holds `permission`. */
  can(permission: Permission): boolean
  /** Subscribe to state changes. */
  subscribe(listener: () => void): () => void
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Browser-side enterprise session provided by this plugin. */
    portalAuth: PortalAuth
  }
}
