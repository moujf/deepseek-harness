/**
 * Unified mapping of Host Remote failures onto the portal client vocabulary.
 *
 * Every enterprise Remote failure crosses the wire as a `RemoteError` (or as
 * the `error` branch of a `RemoteResult`); the portal only needs to distinguish
 * "log in again" (`auth/unauthenticated`), "the session elapsed"
 * (`auth/expired`), and "the caller is known but lacks the permission"
 * (`auth/forbidden`). Everything else stays a generic failure.
 *
 * Interface contract: `nanxiaoning-portal/02design/02-插件接口契约.md` §3.5, §12.
 *
 * @module @nanxiaoning/dsh-client-ui-enterprise-auth/client/errors
 */

import { remoteErrorOf } from '@deepseek-ai/dsh-typert-protocol'

/** Client-side classification of one Remote failure. */
export type RemoteErrorKind = 'unauthenticated' | 'expired' | 'forbidden' | 'other'

/** Normalized Remote failure shared by the session service and the UI. */
export interface MappedRemoteError {
  /** Action the caller should take. */
  readonly kind: RemoteErrorKind
  /** Stable Remote error code, or `unknown` for non-Remote throws. */
  readonly code: string
  /** Human-readable diagnostic from the Host (or the local throw). */
  readonly message: string
}

/** A normalized 403 notice that a panel can render without touching the wire. */
export interface ForbiddenNotice {
  readonly kind: 'forbidden'
  readonly code: 'auth/forbidden'
  readonly message: string
}

/** Read a printable message from an arbitrary caught value. */
function messageOf(value: unknown): string {
  if (typeof value === 'string') return value
  if (value instanceof Error) return value.message
  return 'unexpected remote failure'
}

/**
 * Normalize one thrown value or `RemoteResult.error` into the portal branches.
 *
 * `auth/expired` and `auth/unauthenticated` mean "go back to the login gate";
 * `auth/forbidden` means "the caller is authenticated but not allowed".
 * All other codes (including `auth/invalid-credentials` and
 * `auth/user-disabled`) remain `other` and are rendered by the login form.
 * @param error - a caught value, a `RemoteResult.error`, or a plain message.
 * @returns the normalized failure.
 */
export function mapRemoteError(error: unknown): MappedRemoteError {
  const failure = remoteErrorOf(error)
  if (failure !== undefined) {
    const code: string = failure.code
    const message: string = failure.message
    if (code === 'auth/unauthenticated') return { kind: 'unauthenticated', code, message }
    if (code === 'auth/expired') return { kind: 'expired', code, message }
    if (code === 'auth/forbidden') return { kind: 'forbidden', code, message }
    return { kind: 'other', code, message }
  }
  return { kind: 'other', code: 'unknown', message: messageOf(error) }
}

/**
 * Reusable 403 helper for panels: returns the notice when `error` is an
 * `auth/forbidden` failure, or `undefined` for every other outcome.
 * @param error - a caught Remote failure.
 * @returns the forbidden notice, when applicable.
 */
export function handleForbidden(error: unknown): ForbiddenNotice | undefined {
  const mapped = mapRemoteError(error)
  if (mapped.kind !== 'forbidden') return undefined
  return { kind: 'forbidden', code: 'auth/forbidden', message: mapped.message }
}
