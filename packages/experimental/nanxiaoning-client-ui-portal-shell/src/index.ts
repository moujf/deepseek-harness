/**
 * Root type entry of the portal shell package (F1 Client face).
 *
 * The Host half is an inert plugin that declares the volatile Config schema;
 * the browser half lives in `./client` and receives those fields through its
 * synced Config.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell
 */

import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import type { PortalShellConfigRefs } from './client/types.ts'

export type {
  PortalNav,
  PortalPageProps,
  PortalPageSnapshot,
  PortalShellConfig,
  PortalShellConfigRefs,
} from './client/types.ts'

/** Host-resolved shell configuration: every schema field is volatile, so the Loader hands it over as references. */
export type Config = PortalShellConfigRefs

/** Shell configuration synced to the browser; every field is volatile. */
export const Config = Schema.object({
  productName: Schema.string().default('南小宁').volatile(),
  defaultPage: Schema.string().default('assistant').volatile(),
  fallbackPage: Schema.string().volatile(),
})

/**
 * Inert Host-side entry for the portal shell plugin.
 *
 * The bundle patch inserts this package into the Client roster by package
 * name, so its root must be a loadable Cordis plugin.
 * @param _ctx - Host context; unused.
 * @param _config - validated Config; unused on the Host.
 */
export function apply(_ctx: Context, _config: Config): void {}
