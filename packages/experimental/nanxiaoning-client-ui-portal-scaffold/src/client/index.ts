/**
 * Empty Client plugin used as the buildable template for portal browser plugins.
 *
 * It imports the shared contract to prove the Client face can depend on it,
 * and deliberately activates nothing.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-scaffold
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { AuthPrincipal } from '@nanxiaoning/dsh-portal-contract'

/** Services this plugin requires; the empty scaffold needs none. */
export const inject = [] as const

/** Principal type available to scaffold consumers. */
export type ScaffoldPrincipal = AuthPrincipal

/**
 * Activate the scaffold plugin.
 * @param _ctx - Client root context.
 */
export function apply(_ctx: ClientContext): void {}
