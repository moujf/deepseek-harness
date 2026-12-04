/**
 * Right-Sidebar chip title for the task-detail pane.
 *
 * @module @nanxiaoning/dsh-client-ui-assistant/client
 */

import type { ReactNode } from 'react'
import type { TaskTabTitleProps } from './types.ts'

/**
 * Render the task pane's chip label.
 * @param props - namespace-bound copy.
 * @returns the title text.
 */
export function TaskTabTitle({ t }: TaskTabTitleProps): ReactNode {
  return <span>{t('task.tab')}</span>
}
