/**
 * Preview dialog for one locally registered file.
 *
 * @module @nanxiaoning/dsh-client-ui-personal-workspace/client
 */

import type { ReactNode } from 'react'
import css from './Personal.module.css'
import { Dialog, sizeText } from './ui.tsx'
import { typeOfName, type LocalFileEntry } from './workspace-store.ts'

/**
 * Render a local file's metadata and, when kept, its text.
 * @param props - entry and close callback.
 * @returns the dialog.
 */
export function LocalFilePreview({ entry, onClose }: {
  readonly entry: LocalFileEntry
  readonly onClose: () => void
}): ReactNode {
  return <Dialog title={`文件预览 · ${entry.name}`} onClose={onClose}>
    <div className={css.previewMeta}>
      <span>文件类型</span><b>{entry.type || typeOfName(entry.name)}</b>
      <span>大小</span><b>{sizeText(entry.size)}</b>
      <span>导入时间</span><b>{entry.time}</b>
    </div>
    {entry.text === undefined
      ? <p className={css.hint}>
        当前仅保存元数据，不能预览该文件格式。浏览器原型仅对小型文本文件保留文本内容。
      </p>
      : <pre className={css.pre}>{entry.text}</pre>}
  </Dialog>
}
