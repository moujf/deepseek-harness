/**
 * Client half of the personal workspace: registers the `personal` portal page
 * with workspace file registration/preview and a read-only skill catalog.
 *
 * F3-1 (file registration and text preview) and F3-2 (read-only skill
 * catalog) both live on this page.
 *
 * @module @nanxiaoning/dsh-client-ui-personal-workspace/client
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { AuthPrincipal, PortalPageDescriptor } from '@nanxiaoning/dsh-portal-contract/types'
import { createPersonalWorkspacePage } from './PersonalWorkspacePage.tsx'
import { PERSONAL_LOCALE_NAMESPACE, en, zh } from './locales.ts'
import type { StorageLike } from './personal-store.ts'
import type { PersonalWorkspaceHost } from './types.ts'

export type {
  PersonalWorkspaceDeps,
  PersonalWorkspaceRemote,
  SessionsFace,
  SessionListSnapshotLike,
  SessionSummaryLike,
} from './types.ts'
export type { PersonalWorkspacePageProps } from './PersonalWorkspacePage.tsx'
export { PersonalWorkspaceContent, createPersonalWorkspacePage } from './PersonalWorkspacePage.tsx'
export {
  MAX_PERSONAL_FILES,
  PERSONAL_FILES_STORAGE_KEY,
  addPersonalFile,
  extensionOf,
  parsePersonalFiles,
  readPersonalFiles,
  removePersonalFile,
  serializePersonalFiles,
  writePersonalFiles,
  type PersonalFileEntry,
  type StorageLike,
} from './personal-store.ts'
export {
  TEXT_PREVIEW_FIRST_LINE,
  TEXT_PREVIEW_LIMIT_BYTES,
  TEXT_PREVIEW_LINES,
  formatBytes,
  loadFilePreview,
  previewKindOf,
  type FilePreviewState,
  type MetadataReason,
} from './preview.ts'
export { PERSONAL_LOCALE_NAMESPACE, en, zh, type PersonalLocaleKey, type PersonalTranslate } from './locales.ts'

/** Services this plugin requires before activation. */
export const inject = [
  'slots', 'locale', 'portalNav', 'remote', 'remote.workspaceFiles', 'remote.skills', 'sessions',
] as const

/** Page id, also the default `main` panel key. */
export const PERSONAL_PAGE_ID = 'personal'
/** Hash route of the personal page. */
export const PERSONAL_PAGE_PATH = '/personal'
/** Permission required to see and open the page. */
export const PERSONAL_PAGE_PERMISSION = 'personal.use'
/** Menu order inside the personal group. */
export const PERSONAL_PAGE_ORDER = 10

/**
 * Build the `personal` page descriptor.
 * @param component - page component registered as the `main` panel.
 * @returns the descriptor handed to `ctx.portalNav.register`.
 */
export function createPersonalPageDescriptor(
  component: PortalPageDescriptor['component'],
): PortalPageDescriptor {
  return {
    id: PERSONAL_PAGE_ID,
    path: PERSONAL_PAGE_PATH,
    group: 'personal',
    locale: PERSONAL_LOCALE_NAMESPACE,
    labelKey: 'nav',
    permission: PERSONAL_PAGE_PERMISSION,
    order: PERSONAL_PAGE_ORDER,
    component,
  }
}

/**
 * Resolve browser storage lazily; called only from component effects.
 * @returns `localStorage`, or undefined outside a browser or when blocked.
 */
export function browserStorage(): StorageLike | undefined {
  if (typeof window === 'undefined') return undefined
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

/** Structural view of the optional portal auth service. */
interface OptionalPortalAuth {
  principal(): unknown
}

/** Structural view of `ctx.get` without importing the official service map. */
interface ServiceLookup {
  get(name: string, strict?: boolean): unknown
}

/**
 * Read the optional principal through `ctx.portalAuth` without requiring the
 * service (it is display-only). Missing or malformed services yield undefined.
 * @param ctx - client root context.
 * @returns a reader for the current principal.
 */
export function createPrincipalReader(ctx: ClientContext): () => AuthPrincipal | undefined {
  const lookup = ctx as unknown as ServiceLookup
  return () => {
    let candidate: unknown
    try {
      candidate = lookup.get('portalAuth', false)
    } catch {
      return undefined
    }
    if (typeof candidate !== 'object' || candidate === null) return undefined
    const principal = (candidate as Partial<OptionalPortalAuth>).principal
    if (typeof principal !== 'function') return undefined
    const value: unknown = principal.call(candidate)
    return isAuthPrincipal(value) ? value : undefined
  }
}

/**
 * Whether a value carries the display fields of a principal.
 * @param value - unknown value.
 * @returns true for an object with a string display name.
 */
function isAuthPrincipal(value: unknown): value is AuthPrincipal {
  if (typeof value !== 'object' || value === null) return false
  return typeof (value as { displayName?: unknown }).displayName === 'string'
}

/**
 * Activate the personal workspace plugin: register its dictionaries and page.
 * @param ctx - Client root context.
 */
export function apply(ctx: ClientContext): void {
  const host = ctx as unknown as PersonalWorkspaceHost
  const t = host.locale.bind(PERSONAL_LOCALE_NAMESPACE)
  const page = createPersonalPageDescriptor(createPersonalWorkspacePage({
    remote: host.remote,
    sessions: host.sessions,
    t,
    storage: browserStorage,
    readPrincipal: createPrincipalReader(ctx),
  }))

  ctx.effect(() => host.locale.register(PERSONAL_LOCALE_NAMESPACE, { zh, en }), 'personal-workspace: dictionaries')
  ctx.effect(() => host.portalNav.register(page), 'personal-workspace: page')
}
