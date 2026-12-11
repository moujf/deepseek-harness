/**
 * V6-styled primitives for the capability plaza pages.
 *
 * Class names come from `Capability.module.css`; nothing here is exported from
 * the package's public `/client` entry (the export discipline keeps
 * implementation components internal).
 *
 * @module @nanxiaoning/dsh-client-ui-capability-plaza/client
 */

import type { ReactNode } from 'react'
import css from './Capability.module.css'

/** Page title plus its one-line description. */
export function PageHeader({ title, subtitle }: {
  readonly title: string
  readonly subtitle: string
}): ReactNode {
  return <header className={css.heading}>
    <h1>{title}</h1>
    <p>{subtitle}</p>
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
      {action === undefined ? null : action}
    </div>
    {children}
  </section>
}

/** Small status pill. */
export function Badge({ tone = 'blue', children }: {
  readonly tone?: 'blue' | 'green' | 'grey'
  readonly children: ReactNode
}): ReactNode {
  const toneClass = tone === 'green' ? css.badgeGreen : tone === 'grey' ? css.badgeGrey : css.badgeBlue
  return <span className={`${css.badge} ${toneClass}`}>{children}</span>
}

/** A button honouring the V6 sizing and disabled state. */
export function ActionButton({ label, primary = false, disabled = false, onClick }: {
  readonly label: string
  readonly primary?: boolean
  readonly disabled?: boolean
  readonly onClick: () => void
}): ReactNode {
  return <button
    type="button"
    className={`${css.button}${primary ? ` ${css.primary}` : ''}`}
    disabled={disabled}
    onClick={onClick}
  >{label}</button>
}

/** Reference-style footer line. */
export function PageFooter({ text }: { readonly text: string }): ReactNode {
  return <div className={css.footer}>{text}</div>
}
