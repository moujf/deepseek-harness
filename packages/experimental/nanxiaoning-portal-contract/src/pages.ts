/**
 * Portal page descriptors registered with `portalNav`.
 *
 * `icon` and `component` stay `unknown` so the Host compiler face never pulls
 * in React types; the Client implementation narrows them at registration.
 *
 * @module @nanxiaoning/dsh-portal-contract/pages
 */

import type { AuthPrincipal, Permission, RoleId } from './roles.ts'

/** Sidebar grouping of a portal page. */
export type PortalPageGroup = 'core' | 'personal' | 'public' | 'admin'

/** Kind of an official slot. */
export type PortalSlotKind = 'single' | 'keyed' | 'list' | 'chain' | 'hoc'

/** Scope of an official slot. */
export type PortalSlotScope = 'root' | 'session' | 'session-maybe'

/** A child slot declared by a portal page. */
export interface PortalSlotDeclaration {
  /** Slot kind, matching the official slot registry. */
  readonly kind: PortalSlotKind
  /** Slot scope, matching the official slot registry. */
  readonly scope: PortalSlotScope
}

/** Description of one portal page. */
export interface PortalPageDescriptor {
  /** Globally unique; also the default `main` panel key and sidebar entry id. */
  readonly id: string
  /** Hash route beginning with `/`. */
  readonly path: `/${string}`
  /** Reuse an existing `main` panel such as the official `conversation`. */
  readonly panelId?: string
  /** Sidebar group. */
  readonly group: PortalPageGroup
  /** Locale namespace used to resolve `labelKey`. */
  readonly locale: string
  /** Message key of the sidebar label. */
  readonly labelKey: string
  /** Menu icon; narrowed to a component type by the Client implementation. */
  readonly icon?: unknown
  /** Required permission; omitted means visible to every authenticated user. */
  readonly permission?: Permission
  /** Roles allowed to see the page; omitted means every authenticated user. */
  readonly roles?: readonly RoleId[]
  /** Sort order inside its group. */
  readonly order: number
  /** Panel component; omitted means reuse the `panelId` panel. */
  readonly component?: unknown
  /** Child slots this page declares for other plugins. */
  readonly slots?: Readonly<Record<string, PortalSlotDeclaration>>
}

/** Injected props of a portal page component. */
export interface PortalPageProps {
  /** Descriptor of the page being rendered. */
  readonly page: PortalPageDescriptor
  /** Authenticated caller. */
  readonly principal: AuthPrincipal
  /** Route parameters. */
  readonly params: Readonly<Record<string, string>>
  /** Navigate to another portal path. */
  readonly navigate: (path: string) => void
}

/** The page currently open in the shell. */
export interface PortalPageSnapshot {
  /** Descriptor of the open page. */
  readonly page: PortalPageDescriptor
  /** `main` panel key actually selected. */
  readonly panelId: string
  /** Route parameters. */
  readonly params: Readonly<Record<string, string>>
}
