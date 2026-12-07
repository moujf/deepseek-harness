/**
 * Local runtime configuration page: environment facts, preferences, and the
 * local task log.
 *
 * @module @nanxiaoning/dsh-client-ui-personal-workspace/client
 */

import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import css from './Personal.module.css'
import { DataTable, EmptyRow, NoteBar, PageFooter, PageHeader, Panel } from './ui.tsx'
import { useWorkspaceStore } from './use-workspace-store.ts'
import { savePreferences, type RuntimePreferences } from './workspace-store.ts'
import type { StorageLike } from './personal-store.ts'
import type { PersonalTranslate } from './locales.ts'

/** Dependencies of the runtime page. */
export interface RuntimePageDeps {
  readonly storage: () => StorageLike | undefined
  readonly t: PersonalTranslate
}

/**
 * Render the local runtime configuration page.
 * @param props - captured dependencies.
 * @returns the page main element.
 */
export function createRuntimePage(deps: RuntimePageDeps) {
  return function RuntimePage(): ReactNode {
    return <RuntimeContent {...deps} />
  }
}

/**
 * Runtime page body.
 * @param props - storage and translator.
 * @returns the page content.
 */
function RuntimeContent({ storage, t }: RuntimePageDeps): ReactNode {
  const { state, update } = useWorkspaceStore(storage)
  const [draft, setDraft] = useState<RuntimePreferences>(state.preferences)

  // The store loads after mount, so seed the form once its value arrives.
  useEffect(() => {
    setDraft(state.preferences)
  }, [state.preferences])

  const save = (): void => {
    update(current => savePreferences(current, {
      folder: draft.folder.trim() === '' ? t('defaultFolder') : draft.folder.trim(),
      model: draft.model,
      allowLocalTasks: draft.allowLocalTasks,
    }))
  }

  return <main className={css.page} data-portal-page="personal-runtime">
    <PageHeader title={t('runtimeTitle')} subtitle={t('runtimeSubtitle')} />
    <Panel title={t('runtimeEnvironment')}>
      <div className={css.kv}>
        <span>{t('runtimeClient')}</span><b>{t('runtimeClientValue')}</b>
        <span>{t('runtimeFiles')}</span><b>{t('runtimeFilesValue')}</b>
        <span>{t('runtimeNetwork')}</span><b>{t('runtimeNetworkValue')}</b>
        <span>{t('runtimeModel')}</span><b>{t('runtimeModelValue')}</b>
      </div>
    </Panel>
    <Panel title={t('runtimePreferences')}>
      <div className={css.form}>
        <label>
          {t('runtimeFolder')}
          <input type="text" value={draft.folder} onChange={(event) => {
            setDraft({ ...draft, folder: event.target.value })
          }} />
        </label>
        <label>
          {t('runtimeModelPref')}
          <select value={draft.model} onChange={(event) => {
            setDraft({ ...draft, model: event.target.value === 'server' ? 'server' : 'local' })
          }}>
            <option value="local">{t('runtimeModelLocal')}</option>
            <option value="server">{t('runtimeModelServer')}</option>
          </select>
        </label>
        <label className={css.check}>
          <input type="checkbox" checked={draft.allowLocalTasks} onChange={(event) => {
            setDraft({ ...draft, allowLocalTasks: event.target.checked })
          }} />
          {t('runtimeAllowTasks')}
        </label>
        <label className={css.check}>
          <input type="checkbox" disabled />
          {t('runtimeForbidWrite')}
        </label>
      </div>
      <button type="button" className={`${css.primary} ${css.small}`} onClick={save}>{t('saveConfig')}</button>
    </Panel>
    <Panel title={t('runtimeLog')}>
      <DataTable head={[t('timeLabel'), '任务编号', t('eventLabel')]}>
        {state.logs.length === 0
          ? <EmptyRow colSpan={3}>{t('emptyRecords')}</EmptyRow>
          : state.logs.map((log, index) => <tr key={`${log.time}-${index}`}>
            <td>{log.time}</td>
            <td>{log.task}</td>
            <td>{log.event}</td>
          </tr>)}
      </DataTable>
    </Panel>
    <NoteBar>{t('runtimeNote')}</NoteBar>
    <PageFooter />
  </main>
}
