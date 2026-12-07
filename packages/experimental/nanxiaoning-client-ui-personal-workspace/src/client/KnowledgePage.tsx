/**
 * Personal knowledge page: the workspace files marked as knowledge material.
 *
 * @module @nanxiaoning/dsh-client-ui-personal-workspace/client
 */

import type { ChangeEvent, ReactNode } from 'react'
import { useState } from 'react'
import css from './Personal.module.css'
import { FileTable } from './FileTable.tsx'
import { LocalFilePreview } from './LocalPreview.tsx'
import { NoteBar, PageFooter, PageHeader, Panel } from './ui.tsx'
import { useWorkspaceStore, importLocalFiles } from './use-workspace-store.ts'
import { addLocalFile, removeLocalFile, setKnowledge, type LocalFileEntry } from './workspace-store.ts'
import type { StorageLike } from './personal-store.ts'
import type { PersonalTranslate } from './locales.ts'

/** Dependencies of the knowledge page. */
export interface KnowledgePageDeps {
  readonly storage: () => StorageLike | undefined
  readonly t: PersonalTranslate
}

/**
 * Render the personal knowledge page.
 * @param props - captured dependencies.
 * @returns the page main element.
 */
export function createKnowledgePage(deps: KnowledgePageDeps) {
  return function KnowledgePage(): ReactNode {
    return <KnowledgeContent {...deps} />
  }
}

/**
 * Knowledge page body.
 * @param props - storage and translator.
 * @returns the page content.
 */
function KnowledgeContent({ storage, t }: KnowledgePageDeps): ReactNode {
  const { state, update } = useWorkspaceStore(storage)
  const [search, setSearch] = useState('')
  const [preview, setPreview] = useState<LocalFileEntry | undefined>(undefined)
  const knowledge = state.files.filter(entry => entry.knowledge)
  const visible = knowledge.filter(entry => entry.name.toLowerCase().includes(search.toLowerCase()))

  const importFiles = async (list: FileList | null): Promise<void> => {
    if (list === null || list.length === 0) return
    const entries = await importLocalFiles([...list], true)
    update(current => entries.reduce((next, entry) => addLocalFile(next, 'files', entry), current))
  }

  return <main className={css.page} data-portal-page="personal-knowledge">
    <PageHeader title={t('knowledgeTitle')} subtitle={t('knowledgeSubtitle')} />
    <Panel title={t('knowledgeHeading')}>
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
        entries={visible}
        onPreview={(entry) => { setPreview(entry) }}
        onRemove={(entry) => { update(current => removeLocalFile(current, 'files', entry.id)) }}
        onKnowledge={(entry) => { update(current => setKnowledge(current, entry.id, false)) }}
        knowledgeAction={() => t('removeFromKnowledge')}
      />
    </Panel>
    <NoteBar>{t('knowledgeNote')}</NoteBar>
    <PageFooter />
    {preview === undefined ? null : <LocalFilePreview entry={preview} onClose={() => { setPreview(undefined) }} />}
  </main>
}
