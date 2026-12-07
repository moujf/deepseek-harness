/**
 * Client half of the portal shell: provides `ctx.portalNav`, registers page
 * mains and sidebar entries into the official slots, and owns hash routing
 * with 403/404 handling.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell/client
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { createPortalNav } from './nav.ts'
import type { PortalLayoutLike } from './nav.ts'
import { bindPortalShell, bindStatusPages, installHashRouter } from './shell.ts'
import type { PortalHashRouterHandle, PortalShellAuthLike, PortalShellHost, PortalLocaleLike, PortalSlotsLike } from './shell.ts'
import { V6_TOKEN_SOURCE, V6_TOKENS, readThemeFace } from './v6-skin.ts'
import type { PortalShellConfigRefs } from './types.ts'
import './nanxiaoning-v6.css'

/** Services this plugin requires before activation. */
export const inject = ['slots', 'locale', 'layout', 'portalAuth', 'theme'] as const

/** Fallback brand when the Host sends no value. */
const DEFAULT_PRODUCT_NAME = '南小宁'
/** Fallback page when the Host sends no value. */
const DEFAULT_PAGE = 'assistant'

/** The client Context extended with the services this package consumes. */
interface PortalShellContext extends ClientContext {
  readonly slots: PortalSlotsLike
  readonly layout: PortalLayoutLike
  readonly locale: PortalLocaleLike
  readonly portalAuth: PortalShellAuthLike
}

/**
 * Activate the portal shell plugin.
 * @param ctx - Client root context.
 * @param config - Host-synced, volatile shell configuration.
 */
export function apply(ctx: ClientContext, config?: PortalShellConfigRefs): void {
  ctx.effect(() => {
    const shell = ctx as unknown as PortalShellContext
    const host: PortalShellHost = {
      slots: shell.slots,
      locale: shell.locale,
      layout: shell.layout,
      auth: shell.portalAuth,
    }
    const readProductName = (): string => config?.productName?.get() ?? DEFAULT_PRODUCT_NAME
    const readDefaultPage = (): string =>
      config?.fallbackPage?.get() ?? config?.defaultPage?.get() ?? DEFAULT_PAGE

    let rebuild = (): void => {}
    let showBlocked = (): void => {}

    const nav = createPortalNav({
      layout: host.layout,
      auth: host.auth,
      onPermissionsChanged: () => {
        rebuild()
      },
      onBlocked: () => {
        showBlocked()
      },
    })

    const status = bindStatusPages(host)
    showBlocked = () => {
      status.show('forbidden')
    }

    const router: PortalHashRouterHandle = typeof window === 'undefined'
      ? { navigate: (_path: string) => {}, dispose: () => {} }
      : installHashRouter({
        window,
        nav,
        defaultPage: readDefaultPage,
        showStatus: (kind) => {
          status.show(kind)
        },
      })

    const binding = bindPortalShell(host, nav, {
      productName: readProductName,
      navigate: (path) => {
        router.navigate(path)
      },
    })
    rebuild = () => {
      binding.rebuild()
    }

    // Apply the V6 palette through the official theme service when present; a
    // host without it still activates the shell with official styling.
    const theme = readThemeFace(ctx)
    const disposeSkin = theme === undefined
      ? () => {}
      : theme.overrideTokens(V6_TOKEN_SOURCE, V6_TOKENS)

    const disposeProvide = ctx.reflect.provide('portalNav', nav)

    return () => {
      disposeSkin()
      router.dispose()
      binding.dispose()
      status.dispose()
      nav.dispose()
      void disposeProvide()
    }
  }, 'portal-shell: portalNav, slots, hash routing, v6 skin')
}

export { PlaceholderPage, BrandName, BRAND_SUBTITLE } from './components.tsx'
export type { BrandNameProps } from './components.tsx'
export { V6_SIDEBAR_FILL, V6_TOKEN_SOURCE, V6_TOKENS, readThemeFace } from './v6-skin.ts'
export type { ThemeTokenFace, V6TokenModes, V6TokenOverrides } from './v6-skin.ts'
export { createPortalNav, panelIdOf } from './nav.ts'
export type { PortalNavController, PortalNavOptions } from './nav.ts'
export { FORBIDDEN_PATH, NOT_FOUND_PATH, parseHashRoute, resolveRoute } from './routing.ts'
export type { ParsedHashRoute, PortalRoute } from './routing.ts'
export { bindPortalShell, bindStatusPages, installHashRouter } from './shell.ts'
export type { PortalShellHost } from './shell.ts'
export type {
  PortalNav,
  PortalPageDescriptor,
  PortalPageProps,
  PortalPageSnapshot,
  PortalShellConfig,
  PortalShellConfigRefs,
} from './types.ts'
