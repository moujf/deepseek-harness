/**
 * Root type entry of the personal workspace package (F3 Client face).
 *
 * The Host half is an inert plugin; the browser half lives in `./client`.
 *
 * @module @nanxiaoning/dsh-client-ui-personal-workspace
 */

/**
 * Inert Host-side entry for the personal workspace plugin.
 *
 * The bundle patch inserts this package into the Client roster by package
 * name, so its root must be a loadable Cordis plugin.
 */
export function apply(): void {}
