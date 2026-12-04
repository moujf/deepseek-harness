/**
 * The `personal` portal page: workspace file registration with text preview
 * and a read-only skill catalog.
 *
 * The component receives its services through a factory closure so the page
 * descriptor's `component` field stays a plain React component and no module
 * top level touches `window`.
 *
 * @module @nanxiaoning/dsh-client-ui-personal-workspace/client
 */

import type { ChangeEvent, ComponentType, CSSProperties, ReactNode } from 'react'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type { AuthPrincipal, PortalPageDescriptor } from '@nanxiaoning/dsh-portal-contract/types'
import type {
  DirectoryEntryLike,
  PersonalWorkspaceDeps,
  SkillEntryLike,
} from './types.ts'
import type { PersonalTranslate } from './locales.ts'
import {
  addPersonalFile,
  extensionOf,
  readPersonalFiles,
  removePersonalFile,
  type PersonalFileEntry,
} from './personal-store.ts'
import {
  formatBytes,
  loadFilePreview,
  type FilePreviewState,
} from './preview.ts'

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

/** State of the workspace directory listing. */
type FilesState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly entries: readonly DirectoryEntryLike[]; readonly truncated: boolean }
  | { readonly kind: 'error'; readonly code: string; readonly message: string }

/** State of the read-only skill catalog. */
type SkillsState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly skills: readonly SkillEntryLike[] }
  | { readonly kind: 'error'; readonly code: string; readonly message: string }

const styles = {
  main: { padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px', font: '14px/1.5 system-ui, sans-serif' },
  header: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px' },
  title: { margin: 0, fontSize: '20px' },
  subtitle: { margin: '4px 0 0', color: '#666' },
  principal: { color: '#555', fontSize: '13px' },
  sessionRow: { display: 'flex', alignItems: 'center', gap: '8px' },
  select: { minWidth: '240px', padding: '4px 8px' },
  tabs: { display: 'flex', gap: '8px', marginBottom: '12px' },
  tab: { padding: '6px 12px', border: '1px solid #ccc', background: '#fff', borderRadius: '6px', cursor: 'pointer' },
  tabActive: { padding: '6px 12px', border: '1px solid #2b6cb0', background: '#ebf4ff', borderRadius: '6px', cursor: 'pointer' },
  columns: { display: 'flex', gap: '20px', alignItems: 'flex-start' },
  column: { flex: '1 1 0', minWidth: 0, border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px' },
  heading: { margin: '0 0 8px', fontSize: '15px' },
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '6px' },
  listItem: { display: 'flex', flexDirection: 'column', gap: '2px' },
  fileButton: {
    display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '2px', width: '100%',
    textAlign: 'left', padding: '8px', border: '1px solid #e2e8f0', borderRadius: '6px', background: '#fff', cursor: 'pointer',
  },
  fileButtonDisabled: {
    display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '2px', width: '100%',
    textAlign: 'left', padding: '8px', border: '1px solid #e2e8f0', borderRadius: '6px', background: '#f7fafc',
    cursor: 'default', color: '#718096',
  },
  meta: { color: '#718096', fontSize: '12px' },
  description: { color: '#4a5568', fontSize: '13px' },
  note: { color: '#975a16', fontSize: '12px' },
  empty: { color: '#718096' },
  pre: {
    margin: '8px 0', padding: '10px', background: '#f7fafc', border: '1px solid #e2e8f0',
    borderRadius: '6px', overflow: 'auto', maxHeight: '360px', fontFamily: 'ui-monospace, monospace', fontSize: '12px',
  },
  definition: { display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '4px 12px', margin: '8px 0' },
  definitionKey: { color: '#718096' },
  action: {
    padding: '6px 12px', border: '1px solid #2b6cb0', borderRadius: '6px',
    background: '#ebf4ff', cursor: 'pointer',
  },
  remove: { padding: '2px 8px', border: '1px solid #cbd5e0', borderRadius: '4px', background: '#fff', cursor: 'pointer' },
  registeredRow: { display: 'flex', alignItems: 'center', gap: '8px' },
  alert: { color: '#c53030' },
} satisfies Record<string, CSSProperties>

/**
 * Map an entry type to its localized label.
 * @param type - entry type.
 * @param t - bound translate.
 * @returns display label.
 */
function typeLabel(type: DirectoryEntryLike['type'], t: PersonalTranslate): string {
  if (type === 'file') return t('typeFile')
  if (type === 'directory') return t('typeDirectory')
  return t('typeOther')
}

/**
 * Localized note explaining why a file is metadata-only.
 * @param preview - metadata preview.
 * @param t - bound translate.
 * @returns the note.
 */
function metadataNote(preview: Extract<FilePreviewState, { kind: 'metadata' }>, t: PersonalTranslate): string {
  if (preview.reason === 'unsupported') return t('metadataNote')
  if (preview.reason === 'too-large') return t('tooLargeNote')
  return t('notTextNote')
}

/** Props of the metadata table. */
interface MetadataListProps {
  readonly path: string
  readonly size: number | undefined
  readonly absolutePath: string
  readonly kind: string
  readonly t: PersonalTranslate
}

/**
 * Render the metadata rows shared by text and metadata previews.
 * @param props - path, size, absolute path, kind, translate.
 * @returns the definition list.
 */
function MetadataList({ path, size, absolutePath, kind, t }: MetadataListProps): ReactNode {
  return (
    <dl style={styles.definition}>
      <dt style={styles.definitionKey}>{t('nameLabel')}</dt>
      <dd style={{ margin: 0 }}>{path}</dd>
      <dt style={styles.definitionKey}>{t('sizeLabel')}</dt>
      <dd style={{ margin: 0 }}>{formatBytes(size, t('unknownSize'))}</dd>
      <dt style={styles.definitionKey}>{t('kindLabel')}</dt>
      <dd style={{ margin: 0 }}>{kind}</dd>
      <dt style={styles.definitionKey}>{t('pathLabel')}</dt>
      <dd style={{ margin: 0, wordBreak: 'break-all' }}>{absolutePath}</dd>
    </dl>
  )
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
export function PersonalWorkspaceContent({ deps, principal }: PersonalWorkspaceContentProps): ReactNode {
  const { remote, sessions, storage, t } = deps
  const subscribeSessions = useCallback((listener: () => void) => sessions.list.subscribe(listener), [sessions])
  const readSessions = useCallback(() => sessions.list.getSnapshot(), [sessions])
  const snapshot = useSyncExternalStore(subscribeSessions, readSessions)
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined)
  const [tab, setTab] = useState<'files' | 'skills'>('files')
  const [files, setFiles] = useState<FilesState>({ kind: 'idle' })
  const [skills, setSkills] = useState<SkillsState>({ kind: 'idle' })
  const [selectedFile, setSelectedFile] = useState<DirectoryEntryLike | undefined>(undefined)
  const [preview, setPreview] = useState<FilePreviewState>({ kind: 'idle' })
  const [expandedSkill, setExpandedSkill] = useState<string | undefined>(undefined)
  const [registered, setRegistered] = useState<readonly PersonalFileEntry[]>([])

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

  // Clear per-file state when the session changes.
  useEffect(() => {
    setSelectedFile(undefined)
    setExpandedSkill(undefined)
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
    if (selectedId === undefined) {
      setSkills({ kind: 'idle' })
      return
    }
    const controller = new AbortController()
    setSkills({ kind: 'loading' })
    void remote.skills.list({ sessionId: selectedId }, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return
        setSkills(result.ok
          ? { kind: 'ready', skills: result.value.skills }
          : { kind: 'error', code: result.error.code, message: result.error.message })
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        setSkills({ kind: 'error', code: 'gateway/internal', message: messageOf(error) })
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
    void loadFilePreview(remote.workspaceFiles, sessionId, selectedFile, controller.signal).then(
      (state) => {
        if (!controller.signal.aborted) setPreview(state)
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setPreview({ kind: 'error', path: selectedFile.name, code: 'gateway/internal', message: messageOf(error) })
      },
    )
    return () => {
      controller.abort()
    }
  }, [remote, selectedId, selectedFile])

  // The registry is browser state, so it is read only after mount.
  useEffect(() => {
    const store = storage()
    setRegistered(store === undefined ? [] : readPersonalFiles(store))
  }, [storage])

  const registerFile = (entry: DirectoryEntryLike): void => {
    const store = storage()
    if (store === undefined) return
    setRegistered(addPersonalFile(store, {
      path: entry.name,
      title: entry.name,
      kind: extensionOf(entry.name) || 'file',
      ...(entry.size === undefined ? {} : { size: entry.size }),
    }))
  }

  const removeRegistered = (path: string): void => {
    const store = storage()
    if (store === undefined) return
    setRegistered(removePersonalFile(store, path))
  }

  const onSessionChange = (event: ChangeEvent<HTMLSelectElement>): void => {
    const value = event.target.value
    setSelectedId(value === '' ? undefined : value)
  }

  const principalValue = principal ?? deps.readPrincipal()
  const expanded = skills.kind === 'ready'
    ? skills.skills.find(skill => skill.name === expandedSkill)
    : undefined

  const previewBody = ((): ReactNode => {
    if (preview.kind === 'idle') return <p style={styles.empty}>{t('selectFileHint')}</p>
    if (preview.kind === 'loading') return <p style={styles.empty}>{t('loading')}</p>
    if (preview.kind === 'error') {
      return <p role="alert" style={styles.alert}>{preview.code}: {preview.message}</p>
    }
    if (preview.kind === 'text') {
      return (
        <div data-personal-preview="text">
          <MetadataList path={preview.path} size={preview.size} absolutePath={preview.stat.absolutePath}
            kind={extensionOf(preview.path) || t('typeFile')} t={t} />
          <pre style={styles.pre}>{preview.text}</pre>
          {preview.truncated ? <p style={styles.note}>{t('truncatedNote')}</p> : null}
        </div>
      )
    }
    return (
      <div data-personal-preview="metadata">
        <MetadataList path={preview.path} size={preview.size} absolutePath={preview.stat.absolutePath}
          kind={extensionOf(preview.path) || t('typeFile')} t={t} />
        <p style={styles.note}>{metadataNote(preview, t)}</p>
      </div>
    )
  })()

  const registerAction = selectedFile === undefined || preview.kind === 'idle' || preview.kind === 'loading' || preview.kind === 'error'
    ? null
    : <button type="button" style={styles.action} onClick={() => { registerFile(selectedFile) }}>{t('register')}</button>

  const filesColumns = (
    <div style={styles.columns}>
      <aside style={styles.column}>
        <h2 style={styles.heading}>{t('filesHeading')}</h2>
        {files.kind === 'loading' ? <p style={styles.empty}>{t('loading')}</p> : null}
        {files.kind === 'error' ? <p role="alert" style={styles.alert}>{files.code}: {files.message}</p> : null}
        {files.kind === 'ready' && files.entries.length === 0 ? <p style={styles.empty}>{t('emptyFiles')}</p> : null}
        {files.kind === 'ready' ? (
          <ul style={styles.list}>
            {files.entries.map(entry => (
              <li key={entry.name} style={styles.listItem}>
                <button
                  type="button"
                  disabled={entry.type !== 'file'}
                  style={entry.type === 'file' ? styles.fileButton : styles.fileButtonDisabled}
                  onClick={() => { setSelectedFile(entry) }}
                >
                  <span>{entry.name}</span>
                  <span style={styles.meta}>
                    {typeLabel(entry.type, t)} · {formatBytes(entry.size, t('unknownSize'))}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {files.kind === 'ready' && files.truncated ? <p style={styles.note}>{t('listTruncated')}</p> : null}
      </aside>
      <section style={styles.column}>
        <h2 style={styles.heading}>{t('previewHeading')}</h2>
        {previewBody}
        {registerAction}
        <h2 style={{ ...styles.heading, marginTop: '16px' }}>{t('registeredHeading')}</h2>
        <p style={styles.note}>{t('registeredLimit')}</p>
        {registered.length === 0 ? <p style={styles.empty}>{t('registeredEmpty')}</p> : null}
        <ul data-personal-registered style={styles.list}>
          {registered.map(entry => (
            <li key={entry.path} style={styles.registeredRow}>
              <span>{entry.title}</span>
              <span style={styles.meta}>{formatBytes(entry.size, t('unknownSize'))}</span>
              <button type="button" style={styles.remove} onClick={() => { removeRegistered(entry.path) }}>{t('remove')}</button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )

  const skillsColumns = (
    <div style={styles.columns}>
      <aside style={styles.column}>
        <h2 style={styles.heading}>{t('skillsHeading')}</h2>
        {skills.kind === 'loading' ? <p style={styles.empty}>{t('loading')}</p> : null}
        {skills.kind === 'error' ? (
          <p role="alert" style={styles.alert}>{t('skillsFailed')}: {skills.code} {skills.message}</p>
        ) : null}
        {skills.kind === 'ready' && skills.skills.length === 0 ? <p style={styles.empty}>{t('skillsEmpty')}</p> : null}
        {skills.kind === 'ready' ? (
          <ul data-personal-skills style={styles.list}>
            {skills.skills.map(skill => (
              <li key={skill.name} style={styles.listItem}>
                <button type="button" style={styles.fileButton} onClick={() => { setExpandedSkill(skill.name) }}>
                  <span>{skill.name}</span>
                  <span style={styles.meta}>{skill.path ?? t('builtinSource')}</span>
                  <span style={styles.description}>{skill.description}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </aside>
      <section style={styles.column}>
        <h2 style={styles.heading}>{t('skillsHeading')}</h2>
        {expanded === undefined ? <p style={styles.empty}>{t('detailHint')}</p> : (
          <div data-personal-skill-detail>
            <dl style={styles.definition}>
              <dt style={styles.definitionKey}>{t('nameLabel')}</dt>
              <dd style={{ margin: 0 }}>{expanded.name}</dd>
              <dt style={styles.definitionKey}>{t('sourceLabel')}</dt>
              <dd style={{ margin: 0, wordBreak: 'break-all' }}>{expanded.path ?? t('builtinSource')}</dd>
              <dt style={styles.definitionKey}>{t('descriptionLabel')}</dt>
              <dd style={{ margin: 0 }}>{expanded.description}</dd>
              {expanded.whenToUse === undefined ? null : (
                <>
                  <dt style={styles.definitionKey}>{t('whenToUseLabel')}</dt>
                  <dd style={{ margin: 0 }}>{expanded.whenToUse}</dd>
                </>
              )}
              <dt style={styles.definitionKey}>{t('kindLabel')}</dt>
              <dd style={{ margin: 0 }}>{expanded.modelInvocable ? t('modelVisible') : t('userOnly')}</dd>
            </dl>
          </div>
        )}
      </section>
    </div>
  )

  return (
    <main data-portal-page="personal" style={styles.main}>
      <header style={styles.header}>
        <div>
          <h1 style={styles.title}>{t('title')}</h1>
          <p style={styles.subtitle}>{t('subtitle')}</p>
        </div>
        {principalValue === undefined ? null : (
          <span style={styles.principal} data-personal-principal={principalValue.displayName}>
            {t('principalLabel')}: {principalValue.displayName}
          </span>
        )}
      </header>
      <label style={styles.sessionRow}>
        <span>{t('sessionLabel')}</span>
        <select aria-label={t('sessionLabel')} value={selectedId ?? ''} onChange={onSessionChange} style={styles.select}>
          {snapshot.ids.map(id => (
            <option key={id} value={id}>{snapshot.byId[id]?.displayTitle ?? id}</option>
          ))}
        </select>
      </label>
      {selectedId === undefined ? (
        <p data-personal-empty style={styles.empty}>{t('noSession')}</p>
      ) : (
        <div>
          <div style={styles.tabs}>
            <button type="button" style={tab === 'files' ? styles.tabActive : styles.tab}
              onClick={() => { setTab('files') }}>{t('filesTab')}</button>
            <button type="button" style={tab === 'skills' ? styles.tabActive : styles.tab}
              onClick={() => { setTab('skills') }}>{t('skillsTab')}</button>
          </div>
          {tab === 'files' ? filesColumns : skillsColumns}
        </div>
      )}
    </main>
  )
}

/**
 * Build the page component bound to its services.
 * @param deps - remote, sessions, locale, storage, and principal reader.
 * @returns the component registered in the page descriptor.
 */
export function createPersonalWorkspacePage(deps: PersonalWorkspaceDeps): ComponentType<PersonalWorkspacePageProps> {
  return function PersonalWorkspacePage(props: PersonalWorkspacePageProps): ReactNode {
    return <PersonalWorkspaceContent {...props} deps={deps} />
  }
}

/**
 * Describe an unknown thrown value for a user-visible error line.
 * @param error - thrown value.
 * @returns a non-empty message.
 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
