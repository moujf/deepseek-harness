/**
 * Client half of the portal shell: provides `ctx.portalNav`, registers the V6
 * page mains and sidebar entries into the official slots, shadows the sidebar
 * column with the portal sidebar, and owns hash routing with 403/404 handling.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell/client
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { PORTAL_LOCALE_NAMESPACE, en, zh } from './locales.ts'
import type { PortalTranslate } from './locales.ts'
import { createPortalNav } from './nav.ts'
import { createPortalNavSource } from './nav-source.ts'
import { createSkeletonPages } from './pages.ts'
import {
  bindPortalShell,
  bindPortalSidebar,
  bindStatusPages,
  createPageLabelResolver,
  installHashRouter,
} from './shell.ts'
import type {
  PortalHashRouterHandle,
  PortalLocaleLike,
  PortalShellAuthLike,
  PortalShellHost,
  PortalShellLayoutLike,
  PortalSlotsLike,
} from './shell.ts'
import { V6_TOKEN_SOURCE, V6_TOKENS, readThemeFace } from './v6-skin.ts'
import type { PortalShellConfigRefs } from './types.ts'
import './nanxiaoning-v6.css'

/** Services this plugin requires before activation. */
export const inject = ['slots', 'locale', 'layout', 'portalAuth', 'theme'] as const

/** Fallback brand when the Host sends no value. */
const DEFAULT_PRODUCT_NAME = '南小宁'
/** Fallback page when the Host sends no value. */
const DEFAULT_PAGE = 'home'
/** Stand-in for a binding that does not exist yet, and for a host without a browser window. */
const noop = (): void => {}

/** The client Context extended with the services this package consumes. */
interface PortalShellContext extends ClientContext {
  readonly slots: PortalSlotsLike
  readonly layout: PortalShellLayoutLike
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
    const shell = ctx as PortalShellContext
    const host: PortalShellHost = {
      slots: shell.slots,
      locale: shell.locale,
      layout: shell.layout,
      auth: shell.portalAuth,
    }
    const readProductName = (): string => config?.productName?.get() ?? DEFAULT_PRODUCT_NAME
    const readDefaultPage = (): string =>
      config?.fallbackPage?.get() ?? config?.defaultPage?.get() ?? DEFAULT_PAGE

    const disposeDictionary = host.locale.register(PORTAL_LOCALE_NAMESPACE, { zh, en })
    const t: PortalTranslate = host.locale.bind(PORTAL_LOCALE_NAMESPACE)
    const labelOf = createPageLabelResolver(host)

    let rebuild = noop
    let showBlocked = noop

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

    const pageDisposers = createSkeletonPages({ t, labelOf }).map(page => nav.register(page))
    const source = createPortalNavSource(nav, host.auth)

    const status = bindStatusPages(host, t)
    showBlocked = () => {
      status.show('forbidden')
    }

    const router: PortalHashRouterHandle = typeof window === 'undefined'
      ? { navigate: noop, dispose: noop }
      : installHashRouter({
        window,
        nav,
        defaultPage: readDefaultPage,
        showStatus: (kind) => {
          status.show(kind)
        },
      })

    const navigate = (path: string): void => {
      router.navigate(path)
    }
    const binding = bindPortalShell(host, nav, {
      productName: readProductName,
      navigate,
      t,
      labelOf,
    })
    rebuild = () => {
      binding.rebuild()
    }

    const disposeSidebar = bindPortalSidebar(host, {
      source,
      t,
      labelOf,
      productName: readProductName,
      navigate,
    })

    // Apply the V6 palette through the official theme service when present; a
    // host without it still activates the shell with official styling.
    const theme = readThemeFace(ctx)
    const disposeSkin = theme === undefined
      ? noop
      : theme.overrideTokens(V6_TOKEN_SOURCE, V6_TOKENS)

    const disposeProvide = ctx.reflect.provide('portalNav', nav)

    return () => {
      disposeSkin()
      disposeSidebar()
      router.dispose()
      binding.dispose()
      status.dispose()
      for (const disposePage of pageDisposers) disposePage()
      source.dispose()
      nav.dispose()
      disposeDictionary()
      void disposeProvide()
    }
  }, 'portal-shell: portalNav, slots, hash routing, v6 skin')
}

export { PlaceholderPage, BrandName } from './components.tsx'
export type { BrandNameProps } from './components.tsx'
export { V6_SIDEBAR_FILL, V6_TOKEN_SOURCE, V6_TOKENS, readThemeFace } from './v6-skin.ts'
export type { ThemeTokenFace, V6TokenModes, V6TokenOverrides } from './v6-skin.ts'
export { createPortalNav, panelIdOf } from './nav.ts'
export type { PortalNavController, PortalNavOptions } from './nav.ts'
export { FORBIDDEN_PATH, NOT_FOUND_PATH, parseHashRoute, resolveRoute } from './routing.ts'
export type { ParsedHashRoute, PortalRoute } from './routing.ts'
export { bindPortalShell, bindPortalSidebar, bindStatusPages, createPageLabelResolver, installHashRouter } from './shell.ts'
export type {
  PortalHashRouterHandle,
  PortalHashWindowLike,
  PortalShellHost,
  PortalSidebarBindOptions,
} from './shell.ts'
export type {
  PortalNav,
  PortalPageDescriptor,
  PortalPageProps,
  PortalPageSnapshot,
  PortalShellConfig,
  PortalShellConfigRefs,
} from './types.ts'
