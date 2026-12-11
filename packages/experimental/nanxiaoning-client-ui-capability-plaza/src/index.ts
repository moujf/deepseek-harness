/**
 * Root type entry of the capability plaza package (F5 Client face).
 *
 * The Host half is an inert plugin; the browser half lives in `./client`.
 *
 * @module @nanxiaoning/dsh-client-ui-capability-plaza
 */

/**
 * Inert Host-side entry for the capability plaza plugin.
 *
 * The bundle patch inserts this package into the Client roster by package
 * name, so its root must be a loadable Cordis plugin.
 */
export function apply(): void {}
