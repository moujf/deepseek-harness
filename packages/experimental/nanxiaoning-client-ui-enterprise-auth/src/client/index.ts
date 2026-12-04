/**
 * Client half of the enterprise identity plugin: mounts the `enterpriseAuth`
 * Remote, provides `ctx.portalAuth`, and registers the full-screen login gate
 * on `shell.overlay`.
 *
 * The skeleton only declares its service dependencies; the login gate and the
 * sessionStorage lifecycle are implemented under A3-5/A3-6.
 *
 * @module @nanxiaoning/dsh-client-ui-enterprise-auth/client
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'

/** Services this plugin requires before activation. */
export const inject = ['slots', 'locale', 'remote'] as const

/**
 * Activate the client identity plugin.
 * @param _ctx - Client root context.
 */
export function apply(_ctx: ClientContext): void {}
