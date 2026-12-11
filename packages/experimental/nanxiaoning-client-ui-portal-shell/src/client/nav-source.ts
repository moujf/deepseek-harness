/**
 * React-facing view of the portal navigation service.
 *
 * The shell's own chrome (sidebar, topbar) reads the page ledger through a
 * snapshot source rather than through `portalNav` directly: components need a
 * stable reference between changes to subscribe with
 * `useSyncExternalStore`, and the ledger itself allocates a fresh array on
 * every read.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell/client
 */

import type {
  AuthPrincipal,
  PortalPageDescriptor,
  PortalPageGroup,
  PortalPageSnapshot,
} from '@nanxiaoning/dsh-portal-contract/types'
import type { PortalAuthLike, PortalNavController } from './nav.ts'

/** Everything the chrome renders from one navigation state. */
export interface PortalNavSnapshot {
  /** Pages the current principal may open, in menu order. */
  readonly pages: readonly PortalPageDescriptor[]
  /** The open page, or undefined on a status route. */
  readonly current: PortalPageSnapshot | undefined
  /** The signed-in principal, or undefined while anonymous. */
  readonly principal: AuthPrincipal | undefined
}

/** Subscription seam over {@link PortalNavSnapshot}. */
export interface PortalNavSource {
  /** The state as of the last notification; stable until the next one. */
  readonly getSnapshot: () => PortalNavSnapshot
  /** Subscribe to navigation and permission changes. */
  readonly subscribe: (listener: () => void) => () => void
  /** Drop the navigation subscription and every listener. */
  readonly dispose: () => void
}

/**
 * Create the snapshot source over one navigation service.
 * @param nav - navigation controller owning the page ledger.
 * @param auth - auth face supplying the principal.
 * @returns the source, disposed with the shell.
 */
export function createPortalNavSource(nav: PortalNavController, auth: PortalAuthLike): PortalNavSource {
  const listeners = new Set<() => void>()
  const compute = (): PortalNavSnapshot => ({
    pages: nav.pages(),
    current: nav.current(),
    principal: auth.principal(),
  })
  let snapshot = compute()

  const unsubscribe = nav.subscribe(() => {
    snapshot = compute()
    for (const listener of [...listeners]) listener()
  })

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    dispose() {
      unsubscribe()
      listeners.clear()
    },
  }
}

/** One sidebar group with the pages it lists. */
export interface PortalNavGroup {
  /** Group the pages belong to. */
  readonly group: PortalPageGroup
  /** The group's visible pages, in menu order. */
  readonly pages: readonly PortalPageDescriptor[]
}

/** Sidebar groups in the reference prototype's order. */
const GROUP_ORDER: readonly PortalPageGroup[] = ['core', 'personal', 'public', 'admin']

/**
 * Bucket the visible pages into the sidebar's groups.
 * @param pages - visible pages in menu order.
 * @returns the non-empty groups, in prototype order.
 */
export function groupPages(pages: readonly PortalPageDescriptor[]): readonly PortalNavGroup[] {
  return GROUP_ORDER.flatMap((group) => {
    const members = pages.filter(page => page.group === group)
    return members.length === 0 ? [] : [{ group, pages: members }]
  })
}
