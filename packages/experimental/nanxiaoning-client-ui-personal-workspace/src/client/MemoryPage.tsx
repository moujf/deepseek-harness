/**
 * Personal memory page: preference and project notes kept in the browser.
 *
 * @module @nanxiaoning/dsh-client-ui-personal-workspace/client
 */

import type { ReactNode } from 'react'
import { useState } from 'react'
import css from './Personal.module.css'
import { DataTable, Dialog, EmptyRow, NoteBar, PageFooter, PageHeader, Panel } from './ui.tsx'
import { useWorkspaceStore } from './use-workspace-store.ts'
import { removeNote, upsertNote, nextLocalId, type MemoryNote } from './workspace-store.ts'
import type { StorageLike } from './personal-store.ts'
import type { PersonalTranslate } from './locales.ts'

/** Dependencies of the memory page. */
export interface MemoryPageDeps {
  readonly storage: () => StorageLike | undefined
  readonly t: PersonalTranslate
}

/** Editor state: an existing note or a new one. */
interface NoteDraft {
  readonly id: string | undefined
  readonly name: string
  readonly body: string
}

/**
 * Render the personal memory page.
 * @param props - captured dependencies.
 * @returns the page main element.
 */
export function createMemoryPage(deps: MemoryPageDeps) {
  return function MemoryPage(): ReactNode {
    return <MemoryContent {...deps} />
  }
}

/**
 * Memory page body.
 * @param props - storage and translator.
 * @returns the page content.
 */
function MemoryContent({ storage, t }: MemoryPageDeps): ReactNode {
  const { state, update } = useWorkspaceStore(storage)
  const [draft, setDraft] = useState<NoteDraft | undefined>(undefined)

  const openNew = (): void => { setDraft({ id: undefined, name: '', body: '' }) }
  const openEdit = (note: MemoryNote): void => { setDraft({ id: note.id, name: note.name, body: note.body }) }

  const save = (): void => {
    if (draft === undefined || draft.name.trim() === '' || draft.body.trim() === '') return
    const note: MemoryNote = {
      id: draft.id ?? nextLocalId(),
      name: draft.name.trim(),
      body: draft.body.trim(),
    }
    update(current => upsertNote(current, note))
    setDraft(undefined)
  }

  return <main className={css.page} data-portal-page="personal-memory">
    <PageHeader title={t('memoryTitle')} subtitle={t('memorySubtitle')} />
    <Panel
      title={t('memoryHeading')}
      action={<button type="button" className={`${css.primary} ${css.small}`} onClick={openNew}>
        ＋ {t('addMemory')}
      </button>}
    >
      <DataTable head={[t('nameLabel'), t('contentLabel'), t('actionsLabel')]}>
        {state.notes.length === 0
          ? <EmptyRow colSpan={3}>{t('emptyRecords')}</EmptyRow>
          : state.notes.map(note => <tr key={note.id}>
            <td><b>{note.name}</b></td>
            <td>{note.body}</td>
            <td>
              <span className={css.actions}>
                <button type="button" className={`${css.plain} ${css.small}`} onClick={() => { openEdit(note) }}>
                  {t('edit')}
                </button>
                <button type="button" className={`${css.plain} ${css.small}`} onClick={() => {
                  update(current => removeNote(current, note.id))
                }}>{t('delete')}</button>
              </span>
            </td>
          </tr>)}
      </DataTable>
    </Panel>
    <NoteBar>{t('memoryNote')}</NoteBar>
    <PageFooter />
    {draft === undefined ? null : <Dialog
      title={draft.id === undefined ? t('addMemory') : t('editMemory')}
      onClose={() => { setDraft(undefined) }}
      footer={<>
        <button type="button" className={css.small} onClick={() => { setDraft(undefined) }}>{t('cancel')}</button>
        <button type="button" className={`${css.primary} ${css.small}`} onClick={save}>{t('save')}</button>
      </>}
    >
      <div className={css.form}>
        <label>
          {t('nameLabel')}
          <input type="text" value={draft.name} onChange={(event) => {
            setDraft({ ...draft, name: event.target.value })
          }} />
        </label>
        <label>
          {t('contentLabel')}
          <textarea rows={5} value={draft.body} onChange={(event) => {
            setDraft({ ...draft, body: event.target.value })
          }} />
        </label>
      </div>
    </Dialog>}
  </main>
}
