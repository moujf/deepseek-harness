/**
 * Session-header status bar: live counts of pending, done and failed task
 * cards, with click-through to the task detail pane.
 *
 * @module @nanxiaoning/dsh-client-ui-assistant/client
 */

import type { ReactNode } from 'react'
import type { StatusBarProps } from './types.ts'
import { countCards } from './model.ts'
import { styles } from './styles.ts'

/**
 * Render the live task counts.
 * @param props - session projection reader, copy and the open callback.
 * @returns the status button, or null when the Session has no cards.
 */
export function StatusBar({ useProjection, t, onOpen }: StatusBarProps): ReactNode {
  const view = useProjection('actionCards')
  const total = view === undefined ? 0 : Object.keys(view.proposals).length
  if (total === 0) return null
  const counts = countCards(view)
  return <button type="button" style={styles.bar} aria-label={t('status.aria')} onClick={onOpen}>
    <span style={styles.label}>{t('status.label')}</span>
    <span style={styles.count}>{`${t('status.pending')} ${String(counts.pending)}`}</span>
    <span style={styles.count}>{`${t('status.done')} ${String(counts.done)}`}</span>
    <span style={styles.count}>{`${t('status.failed')} ${String(counts.failed)}`}</span>
  </button>
}
