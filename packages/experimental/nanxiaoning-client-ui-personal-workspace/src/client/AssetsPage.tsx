/**
 * Personal asset page: templates and reference files kept in the browser.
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
import { addLocalFile, removeLocalFile, type LocalFileEntry } from './workspace-store.ts'
import type { StorageLike } from './personal-store.ts'
import type { PersonalTranslate } from './locales.ts'

/** Dependencies of the asset page. */
export interface AssetsPageDeps {
  readonly storage: () => StorageLike | undefined
  readonly t: PersonalTranslate
}

/**
 * Render the personal asset page.
 * @param props - captured dependencies.
 * @returns the page main element.
 */
export function createAssetsPage(deps: AssetsPageDeps) {
  return function AssetsPage(): ReactNode {
    return <AssetsContent {...deps} />
  }
}

/**
 * Asset page body.
 * @param props - storage and translator.
 * @returns the page content.
 */
function AssetsContent({ storage, t }: AssetsPageDeps): ReactNode {
  const { state, update } = useWorkspaceStore(storage)
  const [search, setSearch] = useState('')
  const [preview, setPreview] = useState<LocalFileEntry | undefined>(undefined)
  const visible = state.assets.filter(entry => entry.name.toLowerCase().includes(search.toLowerCase()))

  const importFiles = async (list: FileList | null): Promise<void> => {
    if (list === null || list.length === 0) return
    const entries = await importLocalFiles([...list], false)
    update(current => entries.reduce((next, entry) => addLocalFile(next, 'assets', entry), current))
  }

  return <main className={css.page} data-portal-page="personal-assets">
    <PageHeader title={t('assetsTitle')} subtitle={t('assetsSubtitle')} />
    <Panel title={t('assetsHeading')}>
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
        onRemove={(entry) => { update(current => removeLocalFile(current, 'assets', entry.id)) }}
      />
    </Panel>
    <NoteBar>{t('assetsNote')}</NoteBar>
    <PageFooter />
    {preview === undefined ? null : <LocalFilePreview entry={preview} onClose={() => { setPreview(undefined) }} />}
  </main>
}
