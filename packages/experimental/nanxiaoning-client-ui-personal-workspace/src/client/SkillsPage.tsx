/**
 * Personal skill page: the session's skill catalog, read-only in P0.
 *
 * @module @nanxiaoning/dsh-client-ui-personal-workspace/client
 */

import type { ReactNode } from 'react'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import css from './Personal.module.css'
import { Badge, DataTable, Dialog, EmptyRow, NoteBar, PageFooter, PageHeader, Panel } from './ui.tsx'
import type { SessionsFace, SkillEntryLike, SkillsFace } from './types.ts'
import type { PersonalTranslate } from './locales.ts'

/** Dependencies of the skill page. */
export interface SkillsPageDeps {
  readonly remote: { readonly skills: SkillsFace }
  readonly sessions: SessionsFace
  readonly t: PersonalTranslate
}

/** Skill catalog load state. */
type SkillsState =
  | { readonly kind: 'idle' | 'loading' }
  | { readonly kind: 'ready'; readonly skills: readonly SkillEntryLike[] }
  | { readonly kind: 'error'; readonly code: string; readonly message: string }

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
 * @param props - remote, sessions, and translator.
 * @returns the page content.
 */
function SkillsContent({ remote, sessions, t }: SkillsPageDeps): ReactNode {
  const subscribe = useCallback((listener: () => void) => sessions.list.subscribe(listener), [sessions])
  const read = useCallback(() => sessions.list.getSnapshot(), [sessions])
  const snapshot = useSyncExternalStore(subscribe, read)
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined)
  const [skills, setSkills] = useState<SkillsState>({ kind: 'idle' })
  const [detail, setDetail] = useState<SkillEntryLike | undefined>(undefined)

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
        setSkills({ kind: 'error', code: 'gateway/internal', message: error instanceof Error ? error.message : String(error) })
      },
    )
    return () => { controller.abort() }
  }, [remote, selectedId])

  const list = skills.kind === 'ready' ? skills.skills : []

  return <main className={css.page} data-portal-page="personal-skills">
    <PageHeader title={t('skillsPageTitle')} subtitle={t('skillsPageSubtitle')} />
    <Panel
      title={t('skillsPageHeading')}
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
      {selectedId === undefined ? <p className={css.empty}>{t('noSession')}</p> : null}
      {skills.kind === 'loading' ? <p className={css.empty}>{t('loading')}</p> : null}
      {skills.kind === 'error' ? <p role="alert" className={css.alert}>{skills.code}: {skills.message}</p> : null}
      {skills.kind === 'ready' ? <DataTable head={[t('skillName'), t('sourceLabel'), t('descriptionLabel'), t('actionsLabel')]}>
        {list.length === 0
          ? <EmptyRow colSpan={4}>{t('skillsEmpty')}</EmptyRow>
          : list.map(skill => <tr key={skill.name}>
            <td><b>{skill.name}</b></td>
            <td>{skill.path ?? t('builtinSource')}</td>
            <td>{skill.description}</td>
            <td>
              <button type="button" className={`${css.plain} ${css.small}`} onClick={() => { setDetail(skill) }}>
                {t('details')}
              </button>
            </td>
          </tr>)}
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
      <Badge>{t('readOnly')}</Badge>
    </Dialog>}
  </main>
}
