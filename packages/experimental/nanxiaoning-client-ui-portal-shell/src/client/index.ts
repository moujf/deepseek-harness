/**
 * Client half of the portal shell: provides `ctx.portalNav`, registers page
 * mains on `main`, sidebar entries on `sidebar.panellist`, and owns hash
 * routing with 403/404 handling.
 *
 * The skeleton only declares its service dependencies; page registration and
 * routing are implemented under F1-1/F1-2.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell/client
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'

/** Services this plugin requires before activation. */
export const inject = ['slots', 'locale', 'layout', 'portalAuth'] as const

/**
 * Activate the portal shell plugin.
 * @param _ctx - Client root context.
 */
export function apply(_ctx: ClientContext): void {}
