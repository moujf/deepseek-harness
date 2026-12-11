/**
 * Structural service faces consumed by the personal workspace page.
 *
 * These are declared locally rather than imported from the official packages
 * so this experimental package's compiler face stays narrow; the Client
 * implementation is a structural superset, and `apply` narrows the live
 * context once. Every face mirrors a contract the official implementation
 * already satisfies.
 *
 * @module @nanxiaoning/dsh-client-ui-personal-workspace/client
 */

import type { AuthPrincipal, PortalPageDescriptor } from '@nanxiaoning/dsh-portal-contract/types'
import type { PersonalTranslate } from './locales.ts'
import type { StorageLike } from './personal-store.ts'

/** One row of the Host session list. */
export interface SessionSummaryLike {
  /** Session identity. */
  readonly id: string
  /** Human-facing title. */
  readonly displayTitle: string
}

/** Snapshot of the Host session catalog. */
export interface SessionListSnapshotLike {
  /** Host list order. */
  readonly ids: readonly string[]
  /** Rows keyed by session identity. */
  readonly byId: Readonly<Record<string, SessionSummaryLike | undefined>>
}

/** Minimal observable snapshot face (getSnapshot/subscribe). */
export interface ObservableLike<Value> {
  getSnapshot(): Value
  subscribe(listener: () => void): () => void
}

/** The `ctx.sessions` slice the page uses. */
export interface SessionsFace {
  readonly list: ObservableLike<SessionListSnapshotLike>
  /** Refresh the Host-authoritative session list. */
  refresh(): Promise<void>
}

/** One declared Host failure. */
export interface RemoteFailureLike {
  readonly code: string
  readonly message: string
}

/** The Remote result envelope shared by unary calls. */
export type RemoteResultLike<Value> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly error: RemoteFailureLike }

/** One direct child of a listed workspace directory. */
export interface DirectoryEntryLike {
  readonly name: string
  readonly type: 'file' | 'directory' | 'other'
  readonly size?: number
}

/** One workspace directory listing. */
export interface DirectoryListingLike {
  readonly path: string
  readonly entries: readonly DirectoryEntryLike[]
  readonly truncated: boolean
}

/** Workspace file metadata. */
export interface FileStatLike {
  readonly absolutePath: string
  readonly version: string
  readonly bytes?: number
}

/** One page of workspace text. */
export interface FileTextLike extends FileStatLike {
  readonly offset: number
  readonly text: string
  readonly lines: number
  readonly eof: boolean
}

/** One skill in the session's human-facing catalog. */
export interface SkillEntryLike {
  readonly path?: string
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly modelInvocable: boolean
}

/** Human-invocable skills visible through one session. */
export interface SkillListValueLike {
  readonly skills: readonly SkillEntryLike[]
}

/** The `workspaceFiles` methods the page calls. */
export interface WorkspaceFilesFace {
  list(sessionId: string, path: string, signal?: AbortSignal): Promise<RemoteResultLike<DirectoryListingLike>>
  stat(sessionId: string, path: string, signal?: AbortSignal): Promise<RemoteResultLike<FileStatLike>>
  read(
    sessionId: string,
    path: string,
    range: { readonly offset?: number; readonly limit?: number },
    signal?: AbortSignal,
  ): Promise<RemoteResultLike<FileTextLike>>
}

/** The `skills` methods the page calls. */
export interface SkillsFace {
  list(request: { readonly sessionId: string }, signal?: AbortSignal): Promise<RemoteResultLike<SkillListValueLike>>
}

/** One editable personal skill managed by the Host `personalSkills` service. */
export interface PersonalSkillEntryLike {
  readonly name: string
  readonly path: string
  readonly description: string
  readonly whenToUse?: string
  readonly body: string
  readonly enabled: boolean
  readonly version: number
}

/** The `personalSkills` Remote methods the page calls. */
export interface PersonalSkillsFace {
  list(token: string): Promise<RemoteResultLike<readonly PersonalSkillEntryLike[]>>
  read(token: string, name: string): Promise<RemoteResultLike<PersonalSkillEntryLike>>
  save(
    token: string,
    input: {
      readonly name: string
      readonly description: string
      readonly whenToUse?: string
      readonly body: string
      readonly expectedVersion?: number
    },
  ): Promise<RemoteResultLike<PersonalSkillEntryLike>>
  disable(token: string, name: string): Promise<RemoteResultLike<PersonalSkillEntryLike>>
  enable(token: string, name: string): Promise<RemoteResultLike<PersonalSkillEntryLike>>
  delete(token: string, name: string): Promise<RemoteResultLike<boolean>>
}

/** The Remote namespaces the page consumes. */
export interface PersonalWorkspaceRemote {
  readonly workspaceFiles: WorkspaceFilesFace
  readonly skills: SkillsFace
  /** Personal skill management service, when the Host plugin is loaded. */
  readonly personalSkills?: PersonalSkillsFace
}

/** Locale face used by `apply` to register and bind the page namespace. */
export interface LocaleFace {
  register(namespace: string, dictionaries: Readonly<Record<string, Readonly<Record<string, string>>>>): () => void
  bind(namespace: string): PersonalTranslate
}

/** Page registry face used by `apply`; the skills page also opens pages. */
export interface PortalNavFace {
  register(page: PortalPageDescriptor): () => void
  /** Open one registered page by id; false when absent or not visible. */
  open(pageId: string): boolean
}

/** The live Client context narrowed to the services this package consumes. */
export interface PersonalWorkspaceHost {
  readonly locale: LocaleFace
  readonly portalNav: PortalNavFace
  readonly remote: PersonalWorkspaceRemote
  readonly sessions: SessionsFace
}

/** Dependencies captured by the page component factory. */
export interface PersonalWorkspaceDeps {
  readonly remote: PersonalWorkspaceRemote
  readonly sessions: SessionsFace
  readonly t: PersonalTranslate
  /** Resolved lazily so no browser API runs at module scope. */
  readonly storage: () => StorageLike | undefined
  /** Optional display-only principal from `ctx.portalAuth`. */
  readonly readPrincipal: () => AuthPrincipal | undefined
}

/** Structural view of the workspace session starter the skills page uses. */
export interface StartSessionFace {
  /**
   * Start one session with an optional pre-filled draft prompt; the workspace
   * falls back to the current or recent workspace when the id is omitted.
   */
  startSession(workspaceId?: string, options?: { readonly prompt?: string; readonly clearPreviousDraft?: boolean }): void
}

/** Dependencies captured by the skills page component factory. */
export interface SkillsPageDeps {
  readonly remote: PersonalWorkspaceRemote
  readonly sessions: SessionsFace
  readonly t: PersonalTranslate
  /** Remote skill management face from `ctx.remote.personalSkills`. */
  readonly personalSkills: PersonalSkillsFace
  /** Portal session token reader from `ctx.portalAuth`. */
  readonly readToken: () => string | undefined
  /** Page navigation used by the test-run jump. */
  readonly openPage: (pageId: string) => boolean
  /** Session starter that also pre-fills the assistant input, when available. */
  readonly startSession?: StartSessionFace
}
