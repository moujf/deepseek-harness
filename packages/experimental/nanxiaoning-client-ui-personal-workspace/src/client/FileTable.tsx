/**
 * Table of locally registered files, shared by the workspace, knowledge, and
 * asset pages.
 *
 * @module @nanxiaoning/dsh-client-ui-personal-workspace/client
 */

import type { ReactNode } from 'react'
import css from './Personal.module.css'
import { Badge, DataTable, EmptyRow, sizeText } from './ui.tsx'
import type { LocalFileEntry } from './workspace-store.ts'

/** Actions offered on a row; omitted callbacks hide their button. */
export interface FileTableProps {
  readonly entries: readonly LocalFileEntry[]
  readonly onPreview: (entry: LocalFileEntry) => void
  readonly onRemove: (entry: LocalFileEntry) => void
  readonly onKnowledge?: (entry: LocalFileEntry) => void
  /** Text of the knowledge toggle, when the action is offered. */
  readonly knowledgeAction?: (entry: LocalFileEntry) => string
}

/**
 * Render the reference-style file table.
 * @param props - rows and actions.
 * @returns the table.
 */
export function FileTable({
  entries,
  onPreview,
  onRemove,
  onKnowledge,
  knowledgeAction,
}: FileTableProps): ReactNode {
  return <DataTable head={['文件名', '索引状态', '存储', '导入时间', '操作']}>
    {entries.length === 0
      ? <EmptyRow colSpan={5}>暂无记录</EmptyRow>
      : entries.map(entry => <tr key={entry.id}>
        <td>
          <b>{entry.name}</b>
          <small>{entry.type || '文件'} · {sizeText(entry.size)}</small>
        </td>
        <td>{entry.text === undefined ? '仅文件元数据' : '文本可预览'}</td>
        <td><Badge>本地</Badge></td>
        <td>{entry.time}</td>
        <td>
          <span className={css.actions}>
            <button type="button" className={`${css.plain} ${css.small}`} onClick={() => {
              onPreview(entry)
            }}>预览</button>
            {onKnowledge === undefined || knowledgeAction === undefined ? null : (
              <button type="button" className={`${css.plain} ${css.small}`} onClick={() => {
                onKnowledge(entry)
              }}>{knowledgeAction(entry)}</button>
            )}
            <button type="button" className={`${css.plain} ${css.small}`} onClick={() => {
              onRemove(entry)
            }}>移除记录</button>
          </span>
        </td>
      </tr>)}
  </DataTable>
}
