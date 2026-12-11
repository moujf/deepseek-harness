/**
 * Shared V6 page widgets: page shell, statistics, panels, tables, and badges.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell/client
 */

import type { ReactNode } from 'react'
import type { DemoStat, DemoTone } from './demo-data.ts'
import type { PortalTranslate } from './locales.ts'
import css from './Portal.module.css'
import { V6Icon } from './V6Icon.tsx'

/** Props of {@link PageShell}. */
export interface PageShellProps {
  /** Portal page id, exposed for tests and diagnostics. */
  readonly pageId: string
  /** Page heading. */
  readonly title: string
  /** Line under the heading. */
  readonly subtitle: string
  /** Namespace-bound translate function. */
  readonly t: PortalTranslate
  /** Page body; omitted by pages that only carry a heading. */
  readonly children?: ReactNode
}

/**
 * Render the V6 page frame: heading, body, and the prototype footer.
 * @param props - page id, heading, translator, and body.
 * @returns the page main element.
 */
export function PageShell({ pageId, title, subtitle, t, children }: PageShellProps): ReactNode {
  return <main className={css.page} data-portal-page={pageId}>
    <div className={css.heading}>
      <div>
        <h1 className={css.headingTitle}><V6Icon name="grid" />{title}</h1>
        <p className={css.headingDesc}>{subtitle}</p>
      </div>
    </div>
    {children}
    <div className={css.foot}>{t('pageFooter')}</div>
  </main>
}

/** Props of {@link StatsGrid}. */
export interface StatsGridProps {
  /** The role's four statistics. */
  readonly stats: readonly DemoStat[]
  /** Namespace-bound translate function. */
  readonly t: PortalTranslate
}

/**
 * Render the four headline statistics of one role.
 * @param props - statistics and translator.
 * @returns the statistics grid.
 */
export function StatsGrid({ stats, t }: StatsGridProps): ReactNode {
  return <div className={css.stats}>
    {stats.map(stat => <div key={stat.labelKey} className={css.stat}>
      <span className={css.statLabel}>{t(stat.labelKey)}</span>
      <b className={css.statValue}>{stat.value}</b>
      <small className={css.statCaption}>{t('statCaption')}</small>
      <i className={css.statIcon}><V6Icon name={stat.icon} /></i>
    </div>)}
  </div>
}

/** Props of {@link Panel}. */
export interface PanelProps {
  /** Panel heading. */
  readonly title: string
  /** Optional trailing action, such as a link to the full page. */
  readonly action?: ReactNode
  /** Panel body. */
  readonly children: ReactNode
}

/**
 * Render one white V6 panel with its heading row.
 * @param props - heading, optional action, and body.
 * @returns the panel section.
 */
export function Panel({ title, action, children }: PanelProps): ReactNode {
  return <section className={css.panel}>
    <div className={css.panelHead}>
      <h3 className={css.panelTitle}>{title}</h3>
      {action}
    </div>
    {children}
  </section>
}

/** Props of {@link DataTable}. */
export interface DataTableProps {
  /** Column headings, in order. */
  readonly head: readonly string[]
  /** Table rows. */
  readonly children: ReactNode
}

/**
 * Render the V6 table wrapper with its header row.
 * @param props - headings and rows.
 * @returns the table element.
 */
export function DataTable({ head, children }: DataTableProps): ReactNode {
  return <div className={css.tableWrap}>
    <table className={css.table}>
      <thead><tr>{head.map(cell => <th key={cell}>{cell}</th>)}</tr></thead>
      <tbody>{children}</tbody>
    </table>
  </div>
}

/** Props of {@link EmptyRow}. */
export interface EmptyRowProps {
  /** Number of columns the message spans. */
  readonly colSpan: number
  /** Message shown instead of rows. */
  readonly children: ReactNode
}

/**
 * Render the table's empty state row.
 * @param props - column span and message.
 * @returns the empty row.
 */
export function EmptyRow({ colSpan, children }: EmptyRowProps): ReactNode {
  return <tr><td className={css.empty} colSpan={colSpan}>{children}</td></tr>
}

/** Props of {@link Badge}. */
export interface BadgeProps {
  /** Badge tone. */
  readonly tone: DemoTone
  /** Badge content. */
  readonly children: ReactNode
}

/**
 * Render one status badge.
 * @param props - tone and content.
 * @returns the badge element.
 */
export function Badge({ tone, children }: BadgeProps): ReactNode {
  return <span className={css.badge} data-tone={tone}>{children}</span>
}
