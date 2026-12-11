/**
 * Personal skill page: the session's skill catalog plus management of the
 * personal skill directory (create, edit, enable/disable, remove, test run).
 *
 * The catalog comes from the official `remote.skills` listing (all sources);
 * write operations go to the Host `personalSkills` service and apply only to
 * the personal skill root (`~/.dsh/skills`). Other sources stay read-only.
 *
 * @module @nanxiaoning/dsh-client-ui-personal-workspace/client
 */

import type { ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import css from './Personal.module.css'
import { Badge, DataTable, Dialog, EmptyRow, NoteBar, PageFooter, PageHeader, Panel } from './ui.tsx'
import { SKILL_NAME_PATTERN, splitSkillFile, renderSkillFile, type SkillDraft } from './skill-form.ts'
import type {
  PersonalSkillEntryLike,
  PersonalSkillsFace,
  SessionsFace,
  SkillEntryLike,
  SkillsFace,
  StartSessionFace,
} from './types.ts'
import type { PersonalTranslate } from './locales.ts'

/** Dependencies of the skill page. */
export interface SkillsPageDeps {
  readonly remote: { readonly skills: SkillsFace }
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

/** Skill catalog load state. */
type SkillsState =
  | { readonly kind: 'idle' | 'loading' }
  | { readonly kind: 'ready'; readonly skills: readonly SkillEntryLike[] }
  | { readonly kind: 'error'; readonly code: string; readonly message: string }

/** Editor state for the create/edit dialog. */
interface DraftState {
  readonly editing: boolean
  readonly name: string
  readonly description: string
  readonly whenToUse: string
  readonly body: string
  readonly expectedVersion: number | undefined
}

/**
 * Render the personal skill page.
 * @param props - captured dependencies.
 * @returns the page main element.
 */
export function createSkillsPage(deps: SkillsPageDeps) {
  return function SkillsPage(): ReactNode {
    return <SkillsContent {...deps} />
  }
}

/**
 * Skill page body.
 * @param props - remote, sessions, translator, and management faces.
 * @returns the page content.
 */
function SkillsContent({
  remote, sessions, t, personalSkills, readToken, openPage, startSession,
}: SkillsPageDeps): ReactNode {
  const subscribe = useCallback((listener: () => void) => sessions.list.subscribe(listener), [sessions])
  const read = useCallback(() => sessions.list.getSnapshot(), [sessions])
  const snapshot = useSyncExternalStore(subscribe, read)
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined)
  const [skills, setSkills] = useState<SkillsState>({ kind: 'idle' })
  const [detail, setDetail] = useState<SkillEntryLike | undefined>(undefined)
  const [managed, setManaged] = useState<readonly PersonalSkillEntryLike[]>([])
  const [draft, setDraft] = useState<DraftState | undefined>(undefined)
  const [search, setSearch] = useState('')
  const [error, setError] = useState<string | undefined>(undefined)

  useEffect(() => {
    void sessions.refresh().catch(() => {})
  }, [sessions])

  useEffect(() => {
    const ids = snapshot.ids
    const first = ids[0]
    if (ids.length === 0) {
      if (selectedId !== undefined) setSelectedId(undefined)
      return
    }
    if (selectedId === undefined || !ids.includes(selectedId)) {
      if (first !== undefined) setSelectedId(first)
    }
  }, [snapshot, selectedId])

  const reloadManaged = useCallback((): void => {
    const token = readToken()
    if (token === undefined) {
      setManaged([])
      return
    }
    void personalSkills.list(token).then((result) => {
      if (result.ok) setManaged(result.value)
    }, () => {})
  }, [personalSkills, readToken])

  useEffect(() => { reloadManaged() }, [reloadManaged])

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
      (failure: unknown) => {
        if (controller.signal.aborted) return
        setSkills({ kind: 'error', code: 'gateway/internal', message: failure instanceof Error ? failure.message : String(failure) })
      },
    )
    return () => { controller.abort() }
  }, [remote, selectedId])

  /** Managed entries keyed by name for status/version/row actions. */
  const managedByName = useMemo(() => {
    const map = new Map<string, PersonalSkillEntryLike>()
    for (const entry of managed) map.set(entry.name, entry)
    return map
  }, [managed])

  const list = skills.kind === 'ready' ? skills.skills : []
  const visible = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (query === '') return list
    return list.filter(skill => `${skill.name} ${skill.description}`.toLowerCase().includes(query))
  }, [list, search])

  const openCreate = (): void => {
    setError(undefined)
    setDraft({ editing: false, name: '', description: '', whenToUse: '', body: '', expectedVersion: undefined })
  }

  const openEdit = (name: string): void => {
    const token = readToken()
    const entry = managedByName.get(name)
    if (token === undefined) {
      setError(t('skillSaveNoToken'))
      return
    }
    if (entry !== undefined) {
      setError(undefined)
      setDraft({
        editing: true,
        name: entry.name,
        description: entry.description,
        whenToUse: entry.whenToUse ?? '',
        body: entry.body,
        expectedVersion: entry.version,
      })
      return
    }
    // Not a managed entry: fetch the full body before editing.
    void personalSkills.read(token, name).then((result) => {
      if (!result.ok) {
        setError(`${result.error.code}: ${result.error.message}`)
        return
      }
      setError(undefined)
      setDraft({
        editing: true,
        name: result.value.name,
        description: result.value.description,
        whenToUse: result.value.whenToUse ?? '',
        body: result.value.body,
        expectedVersion: result.value.version,
      })
    }, (failure: unknown) => {
      setError(failure instanceof Error ? failure.message : String(failure))
    })
  }

  const saveDraft = (): void => {
    const token = readToken()
    if (token === undefined || draft === undefined) {
      setError(t('skillSaveNoToken'))
      return
    }
    const name = draft.name.trim()
    const description = draft.description.trim()
    const body = draft.body.trim()
    if (name === '' || body === '') {
      setError(t('skillBodyRequired'))
      return
    }
    if (!SKILL_NAME_PATTERN.test(name)) {
      setError(t('skillNameInvalid'))
      return
    }
    const input = {
      name,
      description,
      body,
      ...(draft.whenToUse.trim() === '' ? {} : { whenToUse: draft.whenToUse.trim() }),
      ...(draft.expectedVersion === undefined ? {} : { expectedVersion: draft.expectedVersion }),
    }
    void personalSkills.save(token, input).then((result) => {
      if (!result.ok) {
        setError(`${result.error.code}: ${result.error.message}`)
        return
      }
      setDraft(undefined)
      setError(undefined)
      reloadManaged()
    }, (failure: unknown) => {
      setError(failure instanceof Error ? failure.message : String(failure))
    })
  }

  const importFile = (file: File): void => {
    void file.text().then((text) => {
      const parsed = splitSkillFile(text)
      if (parsed === undefined) {
        setError(t('skillBodyRequired'))
        return
      }
      setError(undefined)
      setDraft({
        editing: false,
        name: parsed.name === '' ? '' : parsed.name,
        description: parsed.description,
        whenToUse: parsed.whenToUse ?? '',
        body: parsed.body,
        expectedVersion: undefined,
      })
    }, (failure: unknown) => {
      setError(failure instanceof Error ? failure.message : String(failure))
    })
  }

  const toggle = (name: string, enabled: boolean): void => {
    const token = readToken()
    if (token === undefined) {
      setError(t('skillSaveNoToken'))
      return
    }
    const call = enabled ? personalSkills.disable(token, name) : personalSkills.enable(token, name)
    void call.then((result) => {
      if (!result.ok) {
        setError(`${result.error.code}: ${result.error.message}`)
        return
      }
      setError(undefined)
      reloadManaged()
    }, () => {})
  }

  const removeSkill = (name: string): void => {
    const token = readToken()
    if (token === undefined) {
      setError(t('skillSaveNoToken'))
      return
    }
    if (!window.confirm(t('deleteSkillConfirm'))) return
    void personalSkills.delete(token, name).then((result) => {
      if (!result.ok) {
        setError(`${result.error.code}: ${result.error.message}`)
        return
      }
      setError(undefined)
      reloadManaged()
    }, () => {})
  }

  const testRun = (name: string): void => {
    const prompt = t('testRunPrompt').replaceAll('{name}', name)
    openPage('assistant')
    if (startSession !== undefined) {
      startSession.startSession(undefined, { prompt, clearPreviousDraft: true })
    } else if (selectedId === undefined) {
      setError(t('testRunNoSession'))
    }
  }

  return <main className={css.page} data-portal-page="personal-skills">
    <PageHeader title={t('skillsPageTitle')} subtitle={t('skillsPageSubtitle')} />
    <Panel
      title={t('skillsPageHeading')}
      action={<div className={css.toolbar}>
        <button type="button" className={`${css.primary} ${css.small}`} onClick={openCreate}>
          {t('createSkill')}
        </button>
        <label className={css.fileBtn}>
          {t('importSkill')}
          <input
            type="file"
            accept=".md,.txt"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file !== undefined) importFile(file)
              event.target.value = ''
            }}
          />
        </label>
        <input
          type="search"
          className={css.search}
          placeholder={t('searchSkill')}
          value={search}
          onChange={(event) => { setSearch(event.target.value) }}
        />
      </div>}
    >
      {error === undefined ? null : <p role="alert" className={css.alert}>{error}</p>}
      {selectedId === undefined ? <p className={css.empty}>{t('noSession')}</p> : null}
      {skills.kind === 'loading' ? <p className={css.empty}>{t('loading')}</p> : null}
      {skills.kind === 'error' ? <p role="alert" className={css.alert}>{skills.code}: {skills.message}</p> : null}
      {skills.kind === 'ready' ? <DataTable head={[
        t('skillName'), t('skillVersion'), t('sourceLabel'), t('descriptionLabel'), t('skillStatus'), t('actionsLabel'),
      ]}>
        {visible.length === 0
          ? <EmptyRow colSpan={6}>{t('skillsEmpty')}</EmptyRow>
          : visible.map((skill) => {
            const entry = managedByName.get(skill.name)
            const editable = entry !== undefined
            return <tr key={skill.name}>
              <td><b>{skill.name}</b></td>
              <td>{entry === undefined ? '—' : `v${String(entry.version)}`}</td>
              <td>{skill.path ?? t('builtinSource')}</td>
              <td>{skill.description}</td>
              <td>{entry === undefined
                ? <Badge>{skill.modelInvocable ? t('modelVisible') : t('userOnly')}</Badge>
                : (entry.enabled
                  ? <Badge tone="green">{t('enabledSkill')}</Badge>
                  : <Badge tone="amber">{t('disabledSkill')}</Badge>)}
              </td>
              <td>
                <span className={css.actions}>
                  <button type="button" className={`${css.plain} ${css.small}`} onClick={() => { setDetail(skill) }}>
                    {t('details')}
                  </button>
                  {editable ? <>
                    <button type="button" className={`${css.plain} ${css.small}`} onClick={() => { openEdit(skill.name) }}>
                      {t('edit')}
                    </button>
                    <button type="button" className={`${css.plain} ${css.small}`} onClick={() => { toggle(skill.name, entry.enabled) }}>
                      {entry.enabled ? t('disableSkill') : t('enableSkill')}
                    </button>
                    <button type="button" className={`${css.plain} ${css.small}`} onClick={() => { testRun(skill.name) }}>
                      {t('testRun')}
                    </button>
                    <button type="button" className={`${css.plain} ${css.small}`} onClick={() => { removeSkill(skill.name) }}>
                      {t('deleteSkill')}
                    </button>
                  </> : null}
                </span>
              </td>
            </tr>
          })}
      </DataTable> : null}
    </Panel>
    <NoteBar>{t('skillsNote')}</NoteBar>
    <PageFooter />
    {detail === undefined ? null : <Dialog title={detail.name} onClose={() => { setDetail(undefined) }}>
      <div className={css.previewMeta}>
        <span>{t('sourceLabel')}</span><b>{detail.path ?? t('builtinSource')}</b>
        <span>{t('descriptionLabel')}</span><b>{detail.description}</b>
        {detail.whenToUse === undefined ? null : <>
          <span>{t('whenToUseLabel')}</span><b>{detail.whenToUse}</b>
        </>}
        <span>{t('kindLabel')}</span><b>{detail.modelInvocable ? t('modelVisible') : t('userOnly')}</b>
      </div>
      {managedByName.has(detail.name) ? null : <Badge>{t('readOnly')}</Badge>}
    </Dialog>}
    {draft === undefined ? null : <Dialog
      title={draft.editing ? t('editSkillTitle') : t('createSkillTitle')}
      onClose={() => { setDraft(undefined); setError(undefined) }}
      footer={<>
        <button type="button" className={css.small} onClick={() => { setDraft(undefined); setError(undefined) }}>
          {t('cancel')}
        </button>
        <button type="button" className={`${css.primary} ${css.small}`} onClick={saveDraft}>{t('saveSkill')}</button>
      </>}
    >
      <div className={css.form}>
        <label>
          {t('skillNameField')}
          <input
            type="text"
            value={draft.name}
            disabled={draft.editing}
            onChange={(event) => { setDraft({ ...draft, name: event.target.value }) }}
          />
        </label>
        <label>
          {t('skillDescField')}
          <input
            type="text"
            value={draft.description}
            onChange={(event) => { setDraft({ ...draft, description: event.target.value }) }}
          />
        </label>
        <label>
          {t('skillWhenToUseField')}
          <input
            type="text"
            value={draft.whenToUse}
            onChange={(event) => { setDraft({ ...draft, whenToUse: event.target.value }) }}
          />
        </label>
        <label>
          {t('skillBodyField')}
          <textarea
            rows={7}
            value={draft.body}
            onChange={(event) => { setDraft({ ...draft, body: event.target.value }) }}
          />
        </label>
      </div>
    </Dialog>}
  </main>
}

/** Re-exported for tests and consumers of the page's form helpers. */
export { SKILL_NAME_PATTERN, splitSkillFile, renderSkillFile, type SkillDraft }
