/**
 * Root type entry of the client identity package (A3 Client face).
 *
 * The Host half is an inert plugin; the browser half lives in `./client`.
 *
 * @module @nanxiaoning/dsh-client-ui-enterprise-auth
 */

export type { AuthState, LoginOutcome, PortalAuth } from './client/types.ts'

/**
 * Inert Host-side entry for the Client identity plugin.
 *
 * The bundle patch inserts this package into the Client roster by package
 * name, so its root must be a loadable Cordis plugin.
 */
export function apply(): void {}
