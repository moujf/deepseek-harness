/**
 * Root type entry of the portal shell package (F1 Client face).
 *
 * The Host half is an inert plugin; the browser half lives in `./client`.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell
 */

export type {
  PortalNav,
  PortalPageProps,
  PortalPageSnapshot,
  PortalShellConfig,
} from './client/types.ts'

/**
 * Inert Host-side entry for the portal shell plugin.
 *
 * The bundle patch inserts this package into the Client roster by package
 * name, so its root must be a loadable Cordis plugin.
 */
export function apply(): void {}
