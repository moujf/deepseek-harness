/**
 * `portalNav` service: page registration, permission filtering, and panel
 * selection.
 *
 * The implementation is React-free so it can be unit tested against fake
 * slots/layout/auth faces. Slot mounting lives in `shell.ts`; this module only
 * owns the page ledger and the `current()` snapshot.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell/client
 */

import type { AuthPrincipal, Permission, PortalPageDescriptor, PortalPageSnapshot } from '@nanxiaoning/dsh-portal-contract/types'
import { FORBIDDEN_PATH } from './routing.ts'
import type { PortalNav } from './types.ts'

/** Layout face used to select a `main` panel. */
export interface PortalLayoutLike {
  /**
   * Select a registered `main` panel.
   * @param panelId - main panel key.
   */
  selectPanel(panelId: string): void
}

/** Auth face consumed by the navigation service. */
export interface PortalAuthLike {
  /** Current principal, or undefined while anonymous. */
  principal(): AuthPrincipal | undefined
  /** Whether the current principal holds `permission`. */
  can(permission: Permission): boolean
  /** Subscribe to principal/permission changes. */
  subscribe(listener: () => void): () => void
}

/** Construction options for {@link createPortalNav}. */
export interface PortalNavOptions {
  readonly layout: PortalLayoutLike
  readonly auth: PortalAuthLike
  /**
   * Rebuild slot registrations for the new permission set. Called before the
   * current page is reconciled so the target panel exists when navigation runs.
   */
  readonly onPermissionsChanged?: () => void
  /** Called with `/403` when the current page is lost and no page remains. */
  readonly onBlocked?: (path: string) => void
}

/** `portalNav` plus the inspection/controller seams the shell needs. */
export interface PortalNavController extends PortalNav {
  /** Every registered page, independent of visibility, in menu order. */
  allPages(): readonly PortalPageDescriptor[]
  /** Whether the current principal may see `page`. */
  isVisible(page: PortalPageDescriptor): boolean
  /** Re-check the current page after a permission change. */
  reconcile(): void
  /** Drop the current snapshot without navigating (used by 403/404 routes). */
  clearCurrent(): void
  /** Remove the auth subscription and every listener. */
  dispose(): void
}

/** Path shown when the principal may not open the requested page. */
export { FORBIDDEN_PATH }

/**
 * Resolve a page's `main` panel key.
 * @param page - page descriptor.
 * @returns `page.panelId` when set, otherwise `page.id`.
 */
export function panelIdOf(page: PortalPageDescriptor): string {
  return page.panelId ?? page.id
}

/**
 * Create the `portalNav` service.
 * @param options - layout, auth, and permission-change hooks.
 * @returns the controller backing `ctx.portalNav`.
 */
export function createPortalNav(options: PortalNavOptions): PortalNavController {
  const registered: PortalPageDescriptor[] = []
  const listeners = new Set<() => void>()
  let currentSnapshot: PortalPageSnapshot | undefined

  const notify = (): void => {
    for (const listener of [...listeners]) listener()
  }

  const isVisible = (page: PortalPageDescriptor): boolean => {
    const principal = options.auth.principal()
    if (principal === undefined) return false
    if (page.permission !== undefined && !options.auth.can(page.permission)) return false
    if (page.group === 'admin' && !options.auth.can('admin.view')) return false
    if (page.roles !== undefined && !page.roles.some(role => principal.roles.includes(role))) return false
    return true
  }

  const orderedPages = (): PortalPageDescriptor[] => {
    const indexed = registered.map((page, index) => ({ page, index }))
    indexed.sort((left, right) => (left.page.order - right.page.order) || (left.index - right.index))
    return indexed.map(({ page }) => page)
  }

  const visiblePages = (): readonly PortalPageDescriptor[] => orderedPages().filter(isVisible)

  const open = (pageId: string, params?: Readonly<Record<string, string>>): boolean => {
    const page = registered.find(candidate => candidate.id === pageId)
    if (page === undefined || !isVisible(page)) return false
    const panelId = panelIdOf(page)
    try {
      options.layout.selectPanel(panelId)
    } catch {
      // The target plugin may still be loading; a failed selection is a miss,
      // not a crash (H1: unknown panels throw in ui-layout).
      return false
    }
    currentSnapshot = { page, panelId, params: params ?? {} }
    notify()
    return true
  }

  const reconcile = (): void => {
    const current = currentSnapshot
    if (current !== undefined && !isVisible(current.page)) {
      currentSnapshot = undefined
      const first = visiblePages()[0]
      if (first !== undefined && open(first.id)) return
      options.onBlocked?.(FORBIDDEN_PATH)
      notify()
    }
  }

  const controller: PortalNavController = {
    register(page) {
      if (registered.some(candidate => candidate.id === page.id)) {
        throw new Error(`portal page "${page.id}" is already registered`)
      }
      registered.push(page)
      notify()
      let removed = false
      return () => {
        if (removed) return
        removed = true
        registered.splice(registered.indexOf(page), 1)
        if (currentSnapshot?.page === page) currentSnapshot = undefined
        notify()
      }
    },
    allPages: orderedPages,
    pages: visiblePages,
    isVisible,
    open,
    current: () => currentSnapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    reconcile,
    clearCurrent() {
      currentSnapshot = undefined
    },
    dispose() {
      unsubscribeAuth()
      listeners.clear()
    },
  }

  const unsubscribeAuth = options.auth.subscribe(() => {
    options.onPermissionsChanged?.()
    controller.reconcile()
    notify()
  })

  return controller
}
