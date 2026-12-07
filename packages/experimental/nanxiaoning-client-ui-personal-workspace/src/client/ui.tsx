/**
 * Shared V6-styled primitives for the personal workspace pages.
 *
 * The class names come from `Personal.module.css`, which mirrors the approved
 * reference portal's light panel/table language.
 *
 * @module @nanxiaoning/dsh-client-ui-personal-workspace/client
 */

import type { ReactNode } from 'react'
import css from './Personal.module.css'

/** Page title plus its one-line description. */
export function PageHeader({ title, subtitle, extra }: {
  readonly title: string
  readonly subtitle: string
  readonly extra?: ReactNode
}): ReactNode {
  return <header className={css.heading}>
    <div className={css.row}>
      <div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {extra === undefined ? null : <div style={{ marginLeft: 'auto' }}>{extra}</div>}
    </div>
  </header>
}

/** One white content panel with an optional trailing action. */
export function Panel({ title, action, children }: {
  readonly title: string
  readonly action?: ReactNode
  readonly children: ReactNode
}): ReactNode {
  return <section className={css.panel}>
    <div className={css.panelHead}>
      <h3>{title}</h3>
      {action}
    </div>
    {children}
  </section>
}

/** Small status pill. */
export function Badge({ tone = 'blue', children }: {
  readonly tone?: 'blue' | 'green' | 'amber'
  readonly children: ReactNode
}): ReactNode {
  const toneClass = tone === 'green' ? css.badgeGreen : tone === 'amber' ? css.badgeAmber : css.badgeBlue
  return <span className={`${css.badge} ${toneClass}`}>{children}</span>
}

/** The blue explanatory bar used at the bottom of reference pages. */
export function NoteBar({ children }: { readonly children: ReactNode }): ReactNode {
  return <div className={css.note}>{children}</div>
}

/** Shared table shell. */
export function DataTable({ head, children }: {
  readonly head: readonly string[]
  readonly children: ReactNode
}): ReactNode {
  return <div className={css.tableWrap}>
    <table className={css.table}>
      <thead><tr>{head.map(column => <th key={column}>{column}</th>)}</tr></thead>
      <tbody>{children}</tbody>
    </table>
  </div>
}

/** One full-width empty table row. */
export function EmptyRow({ colSpan, children }: {
  readonly colSpan: number
  readonly children: ReactNode
}): ReactNode {
  return <tr><td colSpan={colSpan} className={css.empty}>{children}</td></tr>
}

/** Reference-style footer line. */
export function PageFooter(): ReactNode {
  return <div className={css.footer}>V6.0 端云协同原型 · 示例业务数据 · 无真实服务端连接</div>
}

/** Modal dialog for previews and note editing. */
export function Dialog({ title, onClose, footer, children }: {
  readonly title: string
  readonly onClose: () => void
  readonly footer?: ReactNode
  readonly children: ReactNode
}): ReactNode {
  return <div className={css.modalOverlay} role="presentation" onClick={(event) => {
    if (event.target === event.currentTarget) onClose()
  }}>
    <div className={css.modal} role="dialog" aria-modal="true" aria-label={title}>
      <div className={css.modalHead}>
        <h3>{title}</h3>
        <button type="button" className={`${css.small} ${css.plain}`} onClick={onClose}>关闭</button>
      </div>
      {children}
      {footer === undefined ? null : <div className={css.modalFoot}>{footer}</div>}
    </div>
  </div>
}

/** Format a byte size the way the reference does. */
export function sizeText(size: number): string {
  return `${Math.max(1, Math.ceil(size / 1024))} KB`
}
