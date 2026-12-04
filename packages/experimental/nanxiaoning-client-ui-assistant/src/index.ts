/**
 * Root type entry of the assistant package (F4-2 Client face).
 *
 * The Host half is an inert plugin; the browser half lives in `./client`.
 *
 * @module @nanxiaoning/dsh-client-ui-assistant
 */

/**
 * Inert Host-side entry for the assistant plugin.
 *
 * The bundle patch inserts this package into the Client roster by package
 * name, so its root must be a loadable Cordis plugin.
 */
export function apply(): void {}
