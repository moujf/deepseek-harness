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
import personalSkillsRemote from '@nanxiaoning/dsh-personal-skills/remote'
import { createPersonalWorkspacePage } from './WorkspacePage.tsx'
import { createKnowledgePage } from './KnowledgePage.tsx'
import { createSkillsPage } from './SkillsPage.tsx'
import { createMemoryPage } from './MemoryPage.tsx'
import { createAssetsPage } from './AssetsPage.tsx'
import { createRuntimePage } from './RuntimePage.tsx'
import { PERSONAL_LOCALE_NAMESPACE, en, zh, type PersonalLocaleKey } from './locales.ts'
import type { StorageLike } from './personal-store.ts'
import type {
  PersonalSkillEntryLike,
  PersonalSkillsFace,
  PersonalWorkspaceHost,
  RemoteResultLike,
  StartSessionFace,
} from './types.ts'

export type {
  PersonalWorkspaceDeps,
  PersonalWorkspaceRemote,
  PersonalSkillsFace,
  PersonalSkillEntryLike,
  SessionsFace,
  SessionListSnapshotLike,
  SessionSummaryLike,
  StartSessionFace,
} from './types.ts'
export { SKILL_NAME_PATTERN, splitSkillFile, renderSkillFile, type SkillDraft } from './skill-form.ts'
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
  token(): unknown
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
 * Read the optional session token through `ctx.portalAuth` without requiring
 * the service. Missing or malformed services yield undefined.
 * @param ctx - client root context.
 * @returns a reader for the current token.
 */
export function createTokenReader(ctx: ClientContext): () => string | undefined {
  const lookup = ctx as unknown as ServiceLookup
  return () => {
    let candidate: unknown
    try {
      candidate = lookup.get('portalAuth', false)
    } catch {
      return undefined
    }
    if (typeof candidate !== 'object' || candidate === null) return undefined
    const token = (candidate as Partial<OptionalPortalAuth>).token
    if (typeof token !== 'function') return undefined
    const value: unknown = token.call(candidate)
    return typeof value === 'string' && value !== '' ? value : undefined
  }
}

/** Structural view of the official workspace navigation service. */
interface OptionalUiWorkspace {
  startSession(workspaceId?: string, options?: { readonly prompt?: string; readonly clearPreviousDraft?: boolean }): void
}

/**
 * Read the optional `ctx.uiWorkspace` session starter. Missing or malformed
 * services yield undefined and the skills page degrades to navigation only.
 * @param ctx - client root context.
 * @returns the starter face, or undefined.
 */
export function readSessionStarter(ctx: ClientContext): StartSessionFace | undefined {
  const lookup = ctx as unknown as ServiceLookup
  let candidate: unknown
  try {
    candidate = lookup.get('uiWorkspace', false)
  } catch {
    return undefined
  }
  if (typeof candidate !== 'object' || candidate === null) return undefined
  const startSession = (candidate as Partial<OptionalUiWorkspace>).startSession
  if (typeof startSession !== 'function') return undefined
  return { startSession: (workspaceId, options) => { startSession.call(candidate, workspaceId, options) } }
}

/** Failure value returned by every management call when the Host service is absent. */
const offlineFailure = {
  ok: false as const,
  error: { code: 'gateway/internal', message: 'the personal skill service is not available' },
}

/** Pre-built offline results for each call shape. */
const offlineListValue: RemoteResultLike<readonly PersonalSkillEntryLike[]> = offlineFailure
const offlineRecord: RemoteResultLike<PersonalSkillEntryLike> = offlineFailure
const offlineBoolean: RemoteResultLike<boolean> = offlineFailure

/**
 * Build a face whose calls all fail, for compositions without the Host
 * `personalSkills` plugin; the page then stays a read-only catalog.
 * @returns the inert management face.
 */
function offlinePersonalSkills(): PersonalSkillsFace {
  return {
    list: () => Promise.resolve(offlineListValue),
    read: () => Promise.resolve(offlineRecord),
    save: () => Promise.resolve(offlineRecord),
    disable: () => Promise.resolve(offlineRecord),
    enable: () => Promise.resolve(offlineRecord),
    delete: () => Promise.resolve(offlineBoolean),
  }
}

/** Read the generated namespace from a context whose service type is erased. */
function personalRemote(ctx: ClientContext): { $mount(contribution: unknown): Promise<unknown> } {
  return (ctx as unknown as { remote: { $mount(contribution: unknown): Promise<unknown> } }).remote
}

/**
 * `ctx.inject` is contributed by Cordis' registry augmentation; this project's
 * fixed tsconfig loads that module through a different declaration identity,
 * so the method is declared structurally here while the runtime call is the
 * real one.
 */
interface InjectingContext {
  inject(dependencies: readonly string[], callback: (scope: ClientContext) => void): unknown
}

/**
 * Activate the personal workspace plugin: mount the `personalSkills` Remote
 * namespace, then register its dictionaries and pages.
 *
 * The namespace does not exist until this contribution is mounted, so the
 * inject array deliberately omits `remote.personalSkills` (a static entry
 * would wait for the service this plugin itself provides); the pages are
 * registered in a dynamically injected scope instead, matching the
 * enterprise-auth pattern.
 *
 * @param ctx - Client root context.
 */
export async function apply(ctx: ClientContext): Promise<void> {
  await personalRemote(ctx).$mount(personalSkillsRemote)

  const injecting = ctx as unknown as InjectingContext
  injecting.inject(['remote.personalSkills'], (scope) => {
    const host = scope as unknown as PersonalWorkspaceHost
    const t = host.locale.bind(PERSONAL_LOCALE_NAMESPACE)
    const principal = createPrincipalReader(scope)
    const token = createTokenReader(scope)
    const startSession = readSessionStarter(scope)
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
        component: createSkillsPage({
          remote: host.remote,
          sessions: host.sessions,
          t,
          personalSkills: host.remote.personalSkills ?? offlinePersonalSkills(),
          readToken: token,
          openPage: pageId => host.portalNav.open(pageId),
          ...(startSession === undefined ? {} : { startSession }),
        }),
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

    scope.effect(() => host.locale.register(PERSONAL_LOCALE_NAMESPACE, { zh, en }), 'personal-workspace: dictionaries')
    for (const page of pages) {
      scope.effect(() => host.portalNav.register(page), `personal-workspace: page ${page.id}`)
    }
  })
}
