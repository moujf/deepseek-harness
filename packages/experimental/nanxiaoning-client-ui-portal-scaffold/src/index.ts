/**
 * Root type entry of the portal client scaffold package.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-scaffold
 */

export type { ScaffoldPrincipal } from './client/index.ts'

/**
 * Inert Host-side entry for the Client scaffold.
 *
 * The bundle patch inserts this package into the Client roster by package name,
 * so its root must be a loadable Cordis plugin. The Host half registers nothing;
 * the browser half lives in `./client`.
 */
export function apply(): void {}
