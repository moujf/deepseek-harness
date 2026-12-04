/**
 * Portal shell types and the `ctx.portalNav` service contract.
 *
 * Mirrors `nanxiaoning-portal/02design/02-插件接口契约.md` §4. Page shapes are
 * owned by the shared contract package so business plugins can register
 * without depending on this package.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell/client
 */

import type {
  PortalPageDescriptor,
  PortalPageProps,
  PortalPageSnapshot,
} from '@nanxiaoning/dsh-portal-contract/types'

export type { PortalPageDescriptor, PortalPageProps, PortalPageSnapshot }

/** Shell configuration from the bundle patch. */
export interface PortalShellConfig {
  /** Brand shown in the sidebar. */
  readonly productName: string
  /** Page opened after login when no path is requested. */
  readonly defaultPage: string
  /** Override for the post-login fallback; defaults to `defaultPage`. */
  readonly fallbackPage?: string
}

/**
 * Browser view of one synced Config field. The Host schema marks every shell
 * field volatile, so the Client face receives a `get()` reference per field.
 */
export interface ConfigRef<T> {
  /** Current synced value, absent until the Host sends one. */
  get(): T | undefined
}

/** Browser view of the shell's synced Config fields, as `apply` receives it. */
export interface PortalShellConfigRefs {
  readonly productName?: ConfigRef<string>
  readonly defaultPage?: ConfigRef<string>
  readonly fallbackPage?: ConfigRef<string>
}

/** Navigation service provided by the shell. */
export interface PortalNav {
  /** Register one page; the returned function removes it. */
  register(page: PortalPageDescriptor): () => void
  /** Pages currently visible to the signed-in principal. */
  pages(): readonly PortalPageDescriptor[]
  /** Open a page by id; unknown or unauthorised ids return false, never throw. */
  open(pageId: string, params?: Readonly<Record<string, string>>): boolean
  /** The page currently mounted, if any. */
  current(): PortalPageSnapshot | undefined
  /** Subscribe to registration, navigation, and permission changes. */
  subscribe(listener: () => void): () => void
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Page registry and hash router provided by the shell. */
    portalNav: PortalNav
  }
}
