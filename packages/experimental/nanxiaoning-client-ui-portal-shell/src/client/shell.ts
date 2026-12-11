/**
 * Slot bindings and hash routing for the portal shell.
 *
 * `bindPortalShell` translates the visible page ledger into official
 * `main`/`sidebar.panellist` registrations and rebuilds them whenever the
 * principal's permissions change; each `main` panel renders inside the V6
 * topbar frame. `bindPortalSidebar` shadows the official sidebar column with
 * the portal sidebar. `installHashRouter` turns `location.hash` into
 * `portalNav.open` calls with 403/404 fallbacks.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell/client
 */

import type { ComponentType } from 'react'
import type { AuthPrincipal, PortalPageDescriptor } from '@nanxiaoning/dsh-portal-contract/types'
import { AuthFooter, BrandName, ForbiddenPage, NotFoundPage, PortalMenuIcon } from './components.tsx'
import type { PortalAuthLike, PortalLayoutLike, PortalNavController } from './nav.ts'
import type { PortalNavSource } from './nav-source.ts'
import { createPortalFrame } from './PortalFrame.tsx'
import type { PortalFrameProps } from './PortalFrame.tsx'
import { PortalSidebar } from './PortalSidebar.tsx'
import { parseHashRoute, resolveRoute } from './routing.ts'
import type { PortalTranslate } from './locales.ts'

/** One fake-compatible slot registration. */
export interface SlotEntryLike {
  readonly options: {
    readonly key?: string
    readonly id?: string
  }
}

/** Slot registry face used by the shell. */
export interface PortalSlotsLike {
  /**
   * Register into an official slot.
   * @param options - slot registration options.
   * @param component - React component.
   * @returns the unregister function.
   */
  register(options: Record<string, unknown>, component: unknown): () => void
  /**
   * Install an effect for each declaration lifetime of a slot.
   * @param key - declared slot key.
   * @param callback - creates one disposer for the declaration lifetime.
   * @returns the disposer for the wait and the active effect.
   */
  inject(key: string, callback: () => () => void): () => void
  /** Current entries for one slot key. */
  entries(key: string): readonly SlotEntryLike[]
}

/** Locale face used to resolve menu labels. */
export interface PortalLocaleLike {
  /**
   * Bind a locale namespace.
   * @param namespace - descriptor `locale`.
   * @returns a translate function that falls back to the key.
   */
  bind(namespace: string): (key: string, params?: Record<string, unknown>) => string
  /**
   * Register one namespace's dictionaries.
   * @param namespace - locale namespace.
   * @param dictionaries - translations keyed by locale.
   * @returns the unregister function.
   */
  register(namespace: string, dictionaries: Readonly<Record<string, Readonly<Record<string, string>>>>): () => void
}

/** Auth face the shell needs, beyond the navigation subset. */
export interface PortalShellAuthLike extends PortalAuthLike {
  /** Clear the session. */
  logout(): Promise<void>
}

/** Layout face the shell needs, beyond panel selection. */
export interface PortalShellLayoutLike extends PortalLayoutLike {
  /** Collapse or expand the sidebar column. */
  toggleSidebar(): void
}

/** Faces the shell registers into. */
export interface PortalShellHost {
  readonly slots: PortalSlotsLike
  readonly locale: PortalLocaleLike
  readonly layout: PortalShellLayoutLike
  readonly auth: PortalShellAuthLike
}

/** Per-page values injected into a registered main component. */
export interface PortalPageInjection {
  readonly page: PortalPageDescriptor
  readonly principal: AuthPrincipal | undefined
  readonly params: Readonly<Record<string, string>>
  readonly navigate: (path: string) => void
}

/** Options for {@link bindPortalShell}. */
export interface PortalShellBindOptions {
  /** Read the current product name (synced Config). */
  readonly productName: () => string
  /** Navigate to a portal path through the shell. */
  readonly navigate: (path: string) => void
  /** Translate the shell's own `portal.v6` namespace. */
  readonly t: PortalTranslate
  /** Resolve one page's label in its own namespace. */
  readonly labelOf: (page: PortalPageDescriptor) => string
}

/** Handle returned by {@link bindPortalShell}. */
export interface PortalShellBinding {
  /** Reconcile slot registrations with the current principal. */
  rebuild(): void
  /** Remove every registration owned by the binding. */
  dispose(): void
}

/** Main panel keys reserved for the shell's own status routes. */
export const FORBIDDEN_PANEL = 'portal-403'
export const NOT_FOUND_PANEL = 'portal-404'

/**
 * Build the injected props a page component receives.
 * @param nav - navigation service.
 * @param auth - auth face.
 * @param page - descriptor being injected.
 * @param navigate - shell navigation callback.
 * @returns the injected page props.
 */
function pageInjection(
  nav: PortalNavController,
  auth: PortalShellAuthLike,
  page: PortalPageDescriptor,
  navigate: (path: string) => void,
): PortalPageInjection {
  return {
    page,
    get principal() {
      return auth.principal()
    },
    get params() {
      const current = nav.current()
      return current !== undefined && current.page.id === page.id ? current.params : {}
    },
    navigate,
  }
}

/**
 * Resolve one page's sidebar and breadcrumb label in its own namespace.
 * @param host - shell faces.
 * @returns the label resolver.
 */
export function createPageLabelResolver(host: PortalShellHost): (page: PortalPageDescriptor) => string {
  return page => host.locale.bind(page.locale)(page.labelKey)
}

/**
 * Register the page's `main` panel.
 *
 * A descriptor without a component reuses an official panel, so no `main`
 * registration is made (registering one would shadow the official owner).
 *
 * @param host - shell faces.
 * @param nav - navigation service.
 * @param page - visible page.
 * @param options - bind options carrying the navigate callback and frame copy.
 * @returns the unregister function.
 */
function registerMain(
  host: PortalShellHost,
  nav: PortalNavController,
  page: PortalPageDescriptor,
  options: PortalShellBindOptions,
): () => void {
  const registration: Record<string, unknown> = {
    name: 'main',
    key: page.panelId ?? page.id,
    inject: () => pageInjection(nav, host.auth, page, options.navigate),
  }
  if (page.slots !== undefined) registration.children = page.slots
  const frame = createPortalFrame({
    component: page.component as ComponentType<PortalFrameProps>,
    t: options.t,
    labelOf: options.labelOf,
  })
  return host.slots.register(registration, frame)
}

/**
 * Register the page's sidebar menu entry.
 * @param host - shell faces.
 * @param nav - navigation service.
 * @param page - visible page.
 * @returns the unregister function.
 */
function registerMenu(host: PortalShellHost, nav: PortalNavController, page: PortalPageDescriptor): () => void {
  const translate = host.locale.bind(page.locale)
  const onOpen = (): void => {
    nav.open(page.id)
  }
  return host.slots.inject('sidebar.panellist', () => host.slots.register({
    name: 'sidebar.panellist',
    // The official sidebar selects the row's id as the `main` panel key, so a
    // page that reuses an existing panel must register under that panel id.
    id: page.panelId ?? page.id,
    order: page.order,
    locale: page.locale,
    label: () => translate(page.labelKey),
    inject: () => ({ page, onOpen }),
  }, PortalMenuIcon))
}

/**
 * Bind the visible page ledger to official slots.
 *
 * Brand, menu, and account registrations wait for their official parent seat,
 * because the V6 sidebar shadow removes those seats while it is installed.
 *
 * @param host - shell faces.
 * @param nav - navigation service.
 * @param options - product name and navigate callbacks.
 * @returns the binding handle.
 */
export function bindPortalShell(
  host: PortalShellHost,
  nav: PortalNavController,
  options: PortalShellBindOptions,
): PortalShellBinding {
  const pageDisposers: Array<() => void> = []
  // The V6 sidebar takes over the `sidebar` seat and declares no children, so
  // every official child seat below disappears while it is installed. Waiting
  // for each declaration keeps this binding dormant instead of failing, and it
  // installs automatically if the V6 sidebar is ever removed.
  const disposeBrand = host.slots.inject('sidebar.brand.name', () => host.slots.register({
    name: 'sidebar.brand.name',
    inject: () => ({ productName: options.productName(), subtitle: options.t('brandSubtitle') }),
  }, BrandName))

  const signature = (): string => nav.pages()
    .map(page => `${page.id}:${page.order}:${page.component === undefined ? 'panel' : 'main'}`)
    .join('|')
  let lastSignature = ''

  const rebuild = (): void => {
    while (pageDisposers.length > 0) pageDisposers.pop()?.()
    const principal = host.auth.principal()
    if (principal !== undefined) {
      const onLogout = (): void => {
        void host.auth.logout()
      }
      pageDisposers.push(host.slots.inject('sidebar.footer.action', () => host.slots.register({
        name: 'sidebar.footer.action',
        id: 'portal-auth',
        order: 100,
        inject: () => ({
          displayName: principal.displayName,
          roles: principal.roles,
          onLogout,
        }),
      }, AuthFooter)))
    }
    for (const page of nav.pages()) {
      pageDisposers.push(registerMenu(host, nav, page))
      if (page.component !== undefined) pageDisposers.push(registerMain(host, nav, page, options))
    }
    lastSignature = signature()
  }

  rebuild()

  // Pages may register after the initial bind (and no permission change may
  // follow), so follow the ledger itself and rebuild only when its visible set
  // or order actually changes; plain navigation notifications are ignored.
  const unsubscribe = nav.subscribe(() => {
    if (signature() !== lastSignature) rebuild()
  })

  return {
    rebuild,
    dispose() {
      unsubscribe()
      while (pageDisposers.length > 0) pageDisposers.pop()?.()
      disposeBrand()
    },
  }
}

/** Options for {@link bindPortalSidebar}. */
export interface PortalSidebarBindOptions {
  /** Snapshot source the sidebar renders its menu from. */
  readonly source: PortalNavSource
  /** Translate the shell's own `portal.v6` namespace. */
  readonly t: PortalTranslate
  /** Resolve one page's label in its own namespace. */
  readonly labelOf: (page: PortalPageDescriptor) => string
  /** Read the current product name (synced Config). */
  readonly productName: () => string
  /** Navigate to a portal path through the shell. */
  readonly navigate: (path: string) => void
}

/**
 * Shadow the official sidebar column with the V6 portal sidebar.
 *
 * The registration waits for the official `sidebar` declaration and takes
 * precedence at `priority: -1` without declaring any child seat, so the
 * official entries stay in the ledger and return as soon as this disposer runs.
 * While it is installed the official workspace browser and settings seats are
 * unreachable, because the column they belong to no longer renders.
 *
 * @param host - shell faces.
 * @param options - nav source, copy, and navigation callbacks.
 * @returns the function that restores the official sidebar.
 */
export function bindPortalSidebar(host: PortalShellHost, options: PortalSidebarBindOptions): () => void {
  return host.slots.inject('sidebar', () => host.slots.register({
    name: 'sidebar',
    priority: -1,
    inject: () => ({
      source: options.source,
      t: options.t,
      labelOf: options.labelOf,
      productName: options.productName(),
      navigate: options.navigate,
      onToggle: () => {
        host.layout.toggleSidebar()
      },
      onLogout: () => {
        void host.auth.logout()
      },
    }),
  }, PortalSidebar))
}

/** Result of {@link bindStatusPages}. */
export interface PortalStatusBinding {
  /**
   * Show one status route.
   * @param kind - forbidden or not-found.
   */
  show(kind: 'forbidden' | 'not-found'): void
  /** Remove the status panels. */
  dispose(): void
}

/**
 * Register the shell-owned 403/404 panels and expose the selector.
 * @param host - shell faces.
 * @param t - translate function of the shell's own namespace.
 * @returns the status binding.
 */
export function bindStatusPages(host: PortalShellHost, t: PortalTranslate): PortalStatusBinding {
  const disposeForbidden = host.slots.register({
    name: 'main',
    key: FORBIDDEN_PANEL,
    inject: () => ({ t }),
  }, ForbiddenPage)
  const disposeNotFound = host.slots.register({
    name: 'main',
    key: NOT_FOUND_PANEL,
    inject: () => ({ t }),
  }, NotFoundPage)
  return {
    show(kind) {
      host.layout.selectPanel(kind === 'forbidden' ? FORBIDDEN_PANEL : NOT_FOUND_PANEL)
    },
    dispose() {
      disposeForbidden()
      disposeNotFound()
    },
  }
}

/** Browser window subset the hash router reads and writes. */
export interface PortalHashWindowLike {
  /** Current location; only `hash` is read and written. */
  readonly location: { hash: string }
  /** Subscribe to fragment changes. */
  addEventListener(type: 'hashchange', listener: () => void): void
  /** Drop a fragment-change listener. */
  removeEventListener(type: 'hashchange', listener: () => void): void
}

/** Options for {@link installHashRouter}. */
export interface PortalHashRouterOptions {
  /** Browser window carrying `location` and `hashchange`. */
  readonly window: PortalHashWindowLike
  readonly nav: PortalNavController
  /** Default page id used when the hash carries no path. */
  readonly defaultPage: () => string
  /** Show a status panel. */
  readonly showStatus: (kind: 'forbidden' | 'not-found') => void
}

/**
 * Install the hash listener and process the current location.
 * @param options - window, nav, defaults, and status renderer.
 * @returns navigation plus the uninstall function.
 */
export interface PortalHashRouterHandle {
  /**
   * Update the hash and route immediately when it did not change.
   * @param path - portal path beginning with `/`.
   */
  navigate(path: string): void
  /** Remove the listener. */
  dispose(): void
}

/**
 * Install the hash listener and process the current location.
 * @param options - window, nav, defaults, and status renderer.
 * @returns navigation plus the uninstall function.
 */
export function installHashRouter(options: PortalHashRouterOptions): PortalHashRouterHandle {
  let pending: { readonly id: string; readonly params: Readonly<Record<string, string>> } | undefined
  let lastStatus: 'forbidden' | 'not-found' | undefined

  const tryOpen = (id: string, params: Readonly<Record<string, string>>): boolean => {
    pending = undefined
    lastStatus = undefined
    if (options.nav.open(id, params)) return true
    pending = { id, params }
    return false
  }

  const route = (): void => {
    const parsed = parseHashRoute(options.window.location.hash)
    if (parsed === undefined) {
      lastStatus = undefined
      const target = options.defaultPage()
      if (target !== '') tryOpen(target, {})
      return
    }
    const result = resolveRoute(parsed.path, options.nav.allPages(), page => options.nav.isVisible(page))
    switch (result.kind) {
      case 'page':
        tryOpen(result.page.id, parsed.params)
        return
      case 'forbidden':
        lastStatus = 'forbidden'
        options.nav.clearCurrent()
        options.showStatus('forbidden')
        return
      case 'not-found':
        lastStatus = 'not-found'
        options.nav.clearCurrent()
        options.showStatus('not-found')
    }
  }

  const navigate = (path: string): void => {
    const target = path.startsWith('/') ? path : `/${path}`
    const nextHash = `#${target}`
    if (options.window.location.hash === nextHash) {
      route()
      return
    }
    options.window.location.hash = nextHash
  }

  const listener = (): void => {
    route()
  }
  options.window.addEventListener('hashchange', listener)
  const unsubscribe = options.nav.subscribe(() => {
    if (options.nav.current() !== undefined) lastStatus = undefined
    if (pending !== undefined) {
      tryOpen(pending.id, pending.params)
      return
    }
    if (lastStatus === 'not-found') route()
  })
  route()

  return {
    navigate,
    dispose() {
      unsubscribe()
      options.window.removeEventListener('hashchange', listener)
    },
  }
}
