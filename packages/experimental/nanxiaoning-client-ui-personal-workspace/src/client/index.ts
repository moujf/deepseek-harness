/**
 * Client half of the personal workspace group.
 *
 * Registers six portal pages under the `personal` group: the workspace, the
 * personal knowledge base, the read-only skill catalog, memory notes, material
 * assets, and local runtime configuration.
 *
 * @module @nanxiaoning/dsh-client-ui-personal-workspace/client
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { AuthPrincipal, PortalPageDescriptor } from '@nanxiaoning/dsh-portal-contract/types'
import { createPersonalWorkspacePage } from './WorkspacePage.tsx'
import { createKnowledgePage } from './KnowledgePage.tsx'
import { createSkillsPage } from './SkillsPage.tsx'
import { createMemoryPage } from './MemoryPage.tsx'
import { createAssetsPage } from './AssetsPage.tsx'
import { createRuntimePage } from './RuntimePage.tsx'
import { PERSONAL_LOCALE_NAMESPACE, en, zh, type PersonalLocaleKey } from './locales.ts'
import type { StorageLike } from './personal-store.ts'
import type { PersonalWorkspaceHost } from './types.ts'

export type {
  PersonalWorkspaceDeps,
  PersonalWorkspaceRemote,
  SessionsFace,
  SessionListSnapshotLike,
  SessionSummaryLike,
} from './types.ts'
export type { PersonalWorkspacePageProps } from './WorkspacePage.tsx'
export { PersonalWorkspaceContent, createPersonalWorkspacePage } from './WorkspacePage.tsx'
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
export {
  MAX_LOCAL_ENTRIES,
  MAX_LOCAL_TEXT_BYTES,
  WORKSPACE_STORAGE_KEY,
  addLocalFile,
  createLocalEntry,
  keepsText,
  parseWorkspaceState,
  readWorkspaceState,
  removeLocalFile,
  removeNote,
  savePreferences,
  setKnowledge,
  upsertNote,
  writeWorkspaceState,
  type LocalFileEntry,
  type MemoryNote,
  type RuntimeLogEntry,
  type RuntimePreferences,
  type WorkspaceState,
} from './workspace-store.ts'
export { importLocalFiles, useWorkspaceStore } from './use-workspace-store.ts'

/** Services this plugin requires before activation. */
export const inject = [
  'slots', 'locale', 'portalNav', 'remote', 'remote.workspaceFiles', 'remote.skills', 'sessions',
] as const

/** Page id, also the default `main` panel key. */
export const PERSONAL_PAGE_ID = 'personal'
/** Hash route of the personal page. */
export const PERSONAL_PAGE_PATH = '/personal'
/** Permission required to see and open every page in this group. */
export const PERSONAL_PAGE_PERMISSION = 'personal.use'
/** Menu order of the workspace page. */
export const PERSONAL_PAGE_ORDER = 10

/** One registered page in the personal group. */
export interface PersonalPageSpec {
  /** Page id and main panel key. */
  readonly id: string
  /** Hash route. */
  readonly path: `/${string}`
  /** Dictionary key of the sidebar label. */
  readonly labelKey: PersonalLocaleKey
  /** Menu order. */
  readonly order: number
  /** Component registered as the `main` panel. */
  readonly component: PortalPageDescriptor['component']
}

/**
 * Build one page descriptor.
 * @param spec - id, path, label key, order, and component.
 * @returns the descriptor handed to `ctx.portalNav.register`.
 */
export function createPersonalPageDescriptor(spec: PersonalPageSpec): PortalPageDescriptor {
  return {
    id: spec.id,
    path: spec.path,
    group: 'personal',
    locale: PERSONAL_LOCALE_NAMESPACE,
    labelKey: spec.labelKey,
    permission: PERSONAL_PAGE_PERMISSION,
    order: spec.order,
    component: spec.component,
  }
}

/** The six pages registered by this plugin, in sidebar order. */
export const PERSONAL_PAGES = {
  workspace: { id: 'personal', path: '/personal', labelKey: 'nav', order: 10 },
  knowledge: { id: 'personal-knowledge', path: '/personal/knowledge', labelKey: 'navKnowledge', order: 11 },
  skills: { id: 'personal-skills', path: '/personal/skills', labelKey: 'navSkills', order: 12 },
  memory: { id: 'personal-memory', path: '/personal/memory', labelKey: 'navMemory', order: 13 },
  assets: { id: 'personal-assets', path: '/personal/assets', labelKey: 'navAssets', order: 14 },
  runtime: { id: 'personal-runtime', path: '/personal/runtime', labelKey: 'navRuntime', order: 15 },
} as const satisfies Record<string, Omit<PersonalPageSpec, 'component'>>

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
 * Activate the personal workspace plugin: register its dictionaries and pages.
 * @param ctx - Client root context.
 */
export function apply(ctx: ClientContext): void {
  const host = ctx as unknown as PersonalWorkspaceHost
  const t = host.locale.bind(PERSONAL_LOCALE_NAMESPACE)
  const principal = createPrincipalReader(ctx)
  const pages: PortalPageDescriptor[] = [
    createPersonalPageDescriptor({
      ...PERSONAL_PAGES.workspace,
      component: createPersonalWorkspacePage({
        remote: host.remote,
        sessions: host.sessions,
        t,
        storage: browserStorage,
        readPrincipal: principal,
      }),
    }),
    createPersonalPageDescriptor({
      ...PERSONAL_PAGES.knowledge,
      component: createKnowledgePage({ storage: browserStorage, t }),
    }),
    createPersonalPageDescriptor({
      ...PERSONAL_PAGES.skills,
      component: createSkillsPage({ remote: host.remote, sessions: host.sessions, t }),
    }),
    createPersonalPageDescriptor({
      ...PERSONAL_PAGES.memory,
      component: createMemoryPage({ storage: browserStorage, t }),
    }),
    createPersonalPageDescriptor({
      ...PERSONAL_PAGES.assets,
      component: createAssetsPage({ storage: browserStorage, t }),
    }),
    createPersonalPageDescriptor({
      ...PERSONAL_PAGES.runtime,
      component: createRuntimePage({ storage: browserStorage, t }),
    }),
  ]

  ctx.effect(() => host.locale.register(PERSONAL_LOCALE_NAMESPACE, { zh, en }), 'personal-workspace: dictionaries')
  for (const page of pages) {
    ctx.effect(() => host.portalNav.register(page), `personal-workspace: page ${page.id}`)
  }
}
