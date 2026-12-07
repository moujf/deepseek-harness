/**
 * The `personal` portal page: the reference portal's "我的工作区" with local
 * file registration, server workspace browsing, and personal成果 placeholder.
 *
 * @module @nanxiaoning/dsh-client-ui-personal-workspace/client
 */

import type { ChangeEvent, ReactNode } from 'react'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type { AuthPrincipal, PortalPageDescriptor } from '@nanxiaoning/dsh-portal-contract/types'
import css from './Personal.module.css'
import { FileTable } from './FileTable.tsx'
import { LocalFilePreview } from './LocalPreview.tsx'
import { PageFooter, PageHeader, Panel, DataTable, EmptyRow, NoteBar } from './ui.tsx'
import { useWorkspaceStore, importLocalFiles } from './use-workspace-store.ts'
import { addLocalFile, createLocalEntry, removeLocalFile, setKnowledge, type LocalFileEntry } from './workspace-store.ts'
import type {
  DirectoryEntryLike,
  PersonalWorkspaceDeps,
} from './types.ts'
import type { PersonalTranslate } from './locales.ts'
import { extensionOf, formatBytes, previewKindOf } from './preview.ts'

/** Injected props the portal shell supplies to a page component. */
export interface PersonalWorkspacePageProps {
  /** Descriptor being rendered (injected by the shell). */
  readonly page?: PortalPageDescriptor
  /** Principal, when the shell injects one. */
  readonly principal?: AuthPrincipal
  /** Route parameters. */
  readonly params?: Readonly<Record<string, string>>
  /** Navigate to another portal path. */
  readonly navigate?: (path: string) => void
}

/** State of the server-side workspace directory listing. */
type FilesState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly entries: readonly DirectoryEntryLike[]; readonly truncated: boolean }
  | { readonly kind: 'error'; readonly code: string; readonly message: string }

/** State of the server-side file preview. */
export type FilePreviewState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading'; readonly path: string }
  | { readonly kind: 'text'; readonly path: string; readonly text: string; readonly truncated: boolean; readonly stat: { absolutePath: string; bytes?: number } }
  | { readonly kind: 'metadata'; readonly path: string; readonly reason: string; readonly stat: { absolutePath: string; bytes?: number } }
  | { readonly kind: 'error'; readonly path: string; readonly code: string; readonly message: string }

/**
 * Describe an unknown thrown value for a user-visible error line.
 * @param error - thrown value.
 * @returns a non-empty message.
 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Props of the exported content component. */
interface PersonalWorkspaceContentProps extends PersonalWorkspacePageProps {
  readonly deps: PersonalWorkspaceDeps
}

/**
 * Render the personal workspace page.
 * @param props - injected page props plus captured dependencies.
 * @returns the page main element.
 */
export function PersonalWorkspaceContent({ deps, principal, navigate }: PersonalWorkspaceContentProps): ReactNode {
  const { remote, sessions, storage, t } = deps
  const { state, update } = useWorkspaceStore(storage)
  const subscribeSessions = useCallback((listener: () => void) => sessions.list.subscribe(listener), [sessions])
  const readSessions = useCallback(() => sessions.list.getSnapshot(), [sessions])
  const snapshot = useSyncExternalStore(subscribeSessions, readSessions)
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined)
  const [files, setFiles] = useState<FilesState>({ kind: 'idle' })
  const [selectedFile, setSelectedFile] = useState<DirectoryEntryLike | undefined>(undefined)
  const [preview, setPreview] = useState<FilePreviewState>({ kind: 'idle' })
  const [localPreview, setLocalPreview] = useState<LocalFileEntry | undefined>(undefined)
  const [search, setSearch] = useState('')

  useEffect(() => {
    void sessions.refresh().catch(() => {})
  }, [sessions])

  // Keep the selection valid as the Host list changes; default to the first row.
  useEffect(() => {
    const ids = snapshot.ids
    if (ids.length === 0) {
      if (selectedId !== undefined) setSelectedId(undefined)
      return
    }
    const first = ids[0]
    if (selectedId === undefined || !ids.includes(selectedId)) {
      if (first !== undefined) setSelectedId(first)
    }
  }, [snapshot, selectedId])

  useEffect(() => {
    setSelectedFile(undefined)
    setPreview({ kind: 'idle' })
  }, [selectedId])

  useEffect(() => {
    if (selectedId === undefined) {
      setFiles({ kind: 'idle' })
      return
    }
    const controller = new AbortController()
    setFiles({ kind: 'loading' })
    void remote.workspaceFiles.list(selectedId, '.', controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return
        setFiles(result.ok
          ? { kind: 'ready', entries: result.value.entries, truncated: result.value.truncated }
          : { kind: 'error', code: result.error.code, message: result.error.message })
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        setFiles({ kind: 'error', code: 'gateway/internal', message: messageOf(error) })
      },
    )
    return () => {
      controller.abort()
    }
  }, [remote, selectedId])

  useEffect(() => {
    if (selectedId === undefined || selectedFile === undefined) {
      setPreview({ kind: 'idle' })
      return
    }
    const controller = new AbortController()
    const sessionId = selectedId
    setPreview({ kind: 'loading', path: selectedFile.name })
    void loadServerPreview(remote, sessionId, selectedFile, controller.signal).then(
      (next) => {
        if (!controller.signal.aborted) setPreview(next)
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setPreview({ kind: 'error', path: selectedFile.name, code: 'gateway/internal', message: messageOf(error) })
        }
      },
    )
    return () => {
      controller.abort()
    }
  }, [remote, selectedId, selectedFile])

  const principalValue = principal ?? deps.readPrincipal()
  const visibleFiles = state.files.filter(entry => entry.name.toLowerCase().includes(search.toLowerCase()))

  const importFiles = async (list: FileList | null): Promise<void> => {
    if (list === null || list.length === 0) return
    const entries = await importLocalFiles([...list], false)
    update(current => entries.reduce((next, entry) => addLocalFile(next, 'files', entry), current))
  }

  const registerServerFile = (entry: DirectoryEntryLike): void => {
    update(current => addLocalFile(current, 'files', createLocalEntry(
      entry.name,
      extensionOf(entry.name) || 'file',
      entry.size ?? 0,
      undefined,
      false,
    )))
  }

  const folder = state.preferences.folder
  const openRuntime = (): void => {
    navigate?.('/personal/runtime')
  }

  return <main className={css.page} data-portal-page="personal">
    <PageHeader
      title={t('workspaceTitle')}
      subtitle={t('workspaceSubtitle')}
      extra={principalValue === undefined ? undefined : (
        <span className={css.principal} data-personal-principal={principalValue.displayName}>
          {t('principalLabel')}: {principalValue.displayName}
        </span>
      )}
    />

    <Panel
      title={t('workFolderHeading')}
      action={<button type="button" className={`${css.plain} ${css.small}`} onClick={openRuntime}>
        {t('runtimeLink')}
      </button>}
    >
      <div className={css.row}>
        <span className={css.ico}>DIR</span>
        <div>
          <b>{folder}</b>
          <div className={css.hint}>{t('folderHint')}</div>
        </div>
      </div>
    </Panel>

    <Panel title={t('workFilesHeading')}>
      <div className={css.toolbar}>
        <label className={css.fileBtn}>
          ＋ {t('chooseFiles')}
          <input type="file" multiple onChange={(event) => {
            void importFiles(event.target.files)
            event.target.value = ''
          }} />
        </label>
        <input
          type="search"
          className={css.search}
          aria-label={t('searchFiles')}
          placeholder={t('searchFiles')}
          value={search}
          onChange={(event: ChangeEvent<HTMLInputElement>) => { setSearch(event.target.value) }}
        />
        <span className={css.hint}>{t('localOnlyHint')}</span>
      </div>
      <FileTable
        entries={visibleFiles}
        onPreview={(entry) => { setLocalPreview(entry) }}
        onRemove={(entry) => { update(current => removeLocalFile(current, 'files', entry.id)) }}
        onKnowledge={(entry) => { update(current => setKnowledge(current, entry.id, !entry.knowledge)) }}
        knowledgeAction={entry => entry.knowledge ? t('removeFromKnowledge') : t('addToKnowledge')}
      />
    </Panel>

    <Panel title={t('outcomesHeading')}>
      <DataTable head={['时间', '任务编号', '成果', '状态']}>
        <EmptyRow colSpan={4}>{t('emptyRecords')}</EmptyRow>
      </DataTable>
    </Panel>

    <Panel
      title={t('serverHeading')}
      action={<label className={css.sessionRow}>
        <span>{t('sessionLabel')}</span>
        <select
          aria-label={t('sessionLabel')}
          value={selectedId ?? ''}
          onChange={(event) => {
            const value = event.target.value
            setSelectedId(value === '' ? undefined : value)
          }}
        >
          {snapshot.ids.map(id => <option key={id} value={id}>{snapshot.byId[id]?.displayTitle ?? id}</option>)}
        </select>
      </label>}
    >
      {selectedId === undefined
        ? <p className={css.empty}>{t('noSession')}</p>
        : <>
          {files.kind === 'loading' ? <p className={css.empty}>{t('loading')}</p> : null}
          {files.kind === 'error' ? <p role="alert" className={css.alert}>{files.code}: {files.message}</p> : null}
          {files.kind === 'ready' && files.entries.length === 0 ? <p className={css.empty}>{t('emptyFiles')}</p> : null}
          {files.kind === 'ready' && files.entries.length > 0 ? (
            <DataTable head={[t('nameLabel'), t('kindLabel'), t('sizeLabel'), t('actionsLabel')]}>
              {files.entries.map(entry => <tr key={entry.name}>
                <td>{entry.name}</td>
                <td>{entry.type === 'file' ? t('typeFile') : entry.type === 'directory' ? t('typeDirectory') : t('typeOther')}</td>
                <td>{formatBytes(entry.size, t('unknownSize'))}</td>
                <td>
                  <span className={css.actions}>
                    <button
                      type="button"
                      className={`${css.plain} ${css.small}`}
                      disabled={entry.type !== 'file'}
                      onClick={() => { setSelectedFile(entry) }}
                    >{t('preview')}</button>
                    <button
                      type="button"
                      className={`${css.plain} ${css.small}`}
                      disabled={entry.type !== 'file'}
                      onClick={() => { registerServerFile(entry) }}
                    >{t('register')}</button>
                  </span>
                </td>
              </tr>)}
            </DataTable>
          ) : null}
          {files.kind === 'ready' && files.truncated ? <p className={css.hint}>{t('listTruncated')}</p> : null}
          {preview.kind === 'idle' ? null : <div data-personal-preview={preview.kind} style={{ marginTop: '12px' }}>
            <h4 className={css.sectionTitle}>{t('previewHeading')}</h4>
            <ServerPreview preview={preview} t={t} />
          </div>}
        </>}
    </Panel>

    <NoteBar>{t('workspaceNote')}</NoteBar>
    <PageFooter />

    {localPreview === undefined ? null : (
      <LocalFilePreview entry={localPreview} onClose={() => { setLocalPreview(undefined) }} />
    )}
  </main>
}

/**
 * Render the server preview body.
 * @param props - preview, translator, and the local dialog entry (unused here).
 * @returns the preview lines.
 */
function ServerPreview({ preview, t }: {
  readonly preview: FilePreviewState
  readonly t: PersonalTranslate
}): ReactNode {
  if (preview.kind === 'loading') return <p className={css.empty}>{t('loading')}</p>
  if (preview.kind === 'error') return <p role="alert" className={css.alert}>{preview.code}: {preview.message}</p>
  if (preview.kind === 'idle') return null
  if (preview.kind === 'text') {
    return <div>
      <div className={css.previewMeta}>
        <span>{t('pathLabel')}</span><b>{preview.path}</b>
        <span>{t('sizeLabel')}</span><b>{formatBytes(preview.stat.bytes, t('unknownSize'))}</b>
      </div>
      <pre className={css.pre}>{preview.text}</pre>
      {preview.truncated ? <p className={css.hint}>{t('truncatedNote')}</p> : null}
    </div>
  }
  return <div>
    <div className={css.previewMeta}>
      <span>{t('pathLabel')}</span><b>{preview.path}</b>
      <span>{t('sizeLabel')}</span><b>{formatBytes(preview.stat.bytes, t('unknownSize'))}</b>
    </div>
    <p className={css.hint}>{t('metadataNote')}</p>
  </div>
}

/**
 * Load one server workspace file preview through `workspaceFiles`.
 * @param remote - remote faces.
 * @param sessionId - session whose workspace resolves the path.
 * @param entry - listed file.
 * @param signal - cancellation.
 * @returns the preview state.
 */
async function loadServerPreview(
  remote: PersonalWorkspaceDeps['remote'],
  sessionId: string,
  entry: DirectoryEntryLike,
  signal: AbortSignal,
): Promise<FilePreviewState> {
  const statResult = await remote.workspaceFiles.stat(sessionId, entry.name, signal)
  if (!statResult.ok) {
    return { kind: 'error', path: entry.name, code: statResult.error.code, message: statResult.error.message }
  }
  const stat = statResult.value
  const kind = previewKindOf(entry.name)
  if (kind === 'office' || kind === 'binary') {
    return { kind: 'metadata', path: entry.name, reason: kind, stat }
  }
  const readResult = await remote.workspaceFiles.read(
    sessionId,
    entry.name,
    { offset: 1, limit: 200 },
    signal,
  )
  if (!readResult.ok) {
    if (readResult.error.code === 'workspace-file/not-text') {
      return { kind: 'metadata', path: entry.name, reason: 'not-text', stat }
    }
    return { kind: 'error', path: entry.name, code: readResult.error.code, message: readResult.error.message }
  }
  return {
    kind: 'text',
    path: entry.name,
    text: readResult.value.text,
    truncated: !readResult.value.eof,
    stat,
  }
}

/**
 * Build the page component bound to its services.
 * @param deps - remote, sessions, locale, storage, and principal reader.
 * @returns the component registered in the page descriptor.
 */
export function createPersonalWorkspacePage(deps: PersonalWorkspaceDeps) {
  return function PersonalWorkspacePage(props: PersonalWorkspacePageProps): ReactNode {
    return <PersonalWorkspaceContent {...props} deps={deps} />
  }
}
