/**
 * The two demo tables of the V6 skeleton: the role's business objects with
 * their agent-assistance state, and the agent task list.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell/client
 */

import type { ReactNode } from 'react'
import type { DemoBusinessObject, DemoTask } from './demo-data.ts'
import { DEMO_ENVIRONMENT_KEYS, DEMO_STATE_KEYS, demoToneOf } from './demo-data.ts'
import type { PortalTranslate } from './locales.ts'
import css from './Portal.module.css'
import { Badge, DataTable, EmptyRow } from './ui.tsx'

/** Props of {@link WorkTable}. */
export interface WorkTableProps {
  /** Business objects of the signed-in role. */
  readonly objects: readonly DemoBusinessObject[]
  /** Agent tasks, used to resolve each object's assistance state. */
  readonly tasks: readonly DemoTask[]
  /** Currently selected business numbers. */
  readonly selected: ReadonlySet<string>
  /** Namespace-bound translate function. */
  readonly t: PortalTranslate
  /** Toggle one row's selection. */
  readonly onToggle: (id: string) => void
  /** Start agent assistance for the given business numbers. */
  readonly onAssist: (ids: readonly string[]) => void
}

/**
 * Render the business object table with its batch toolbar.
 * @param props - objects, tasks, selection, translator, and callbacks.
 * @returns the toolbar and table.
 */
export function WorkTable({ objects, tasks, selected, t, onToggle, onAssist }: WorkTableProps): ReactNode {
  return <>
    <div className={css.toolbar}>
      <button
        type="button"
        className={`${css.btn} ${css.btnPrimary} ${css.btnSmall}`}
        onClick={() => { onAssist([...selected]) }}
      >{t('batchAssist')}</button>
      <span>{t('selectedCount', { count: selected.size })}</span>
    </div>
    <DataTable head={[t('colSelect'), t('colObject'), t('colBizStatus'), t('colAiStatus'), t('colActions')]}>
      {objects.length === 0
        ? <EmptyRow colSpan={5}>{t('emptyRecords')}</EmptyRow>
        : objects.map((object) => {
          const task = tasks.find(candidate => candidate.related.includes(object.id))
          return <tr key={object.id}>
            <td>
              <input
                type="checkbox"
                checked={selected.has(object.id)}
                aria-label={t('selectRow', { name: t(object.nameKey) })}
                onChange={() => { onToggle(object.id) }}
              />
            </td>
            <td>
              <b className={css.cellName}>{t(object.nameKey)}</b>
              <small className={css.cellSub}>{object.id}</small>
            </td>
            <td><Badge tone="amber">{t(object.statusKey)}</Badge></td>
            <td>
              {task === undefined
                ? t('notCreated')
                : <>
                  <Badge tone={demoToneOf(task.state)}>{t(DEMO_STATE_KEYS[task.state])}</Badge>
                  {task.receiptKey === undefined ? null : <small className={css.cellSub}>{t(task.receiptKey)}</small>}
                </>}
            </td>
            <td>
              <button
                type="button"
                className={`${css.btn} ${css.btnPlain} ${css.btnSmall}`}
                onClick={() => { onAssist([object.id]) }}
              >{t('actionAssist')}</button>
            </td>
          </tr>
        })}
    </DataTable>
  </>
}

/** Props of {@link TaskTable}. */
export interface TaskTableProps {
  /** Tasks to list. */
  readonly tasks: readonly DemoTask[]
  /** Whether the related-business column renders. */
  readonly showRelated: boolean
  /** Namespace-bound translate function. */
  readonly t: PortalTranslate
}

/**
 * Render the agent task table.
 * @param props - tasks, column choice, and translator.
 * @returns the task table.
 */
export function TaskTable({ tasks, showRelated, t }: TaskTableProps): ReactNode {
  const head = showRelated
    ? [t('colTask'), t('colEnv'), t('colStatus'), t('colRelated')]
    : [t('colTask'), t('colEnv'), t('colStatus')]
  return <DataTable head={head}>
    {tasks.length === 0
      ? <EmptyRow colSpan={head.length}>{t('emptyRecords')}</EmptyRow>
      : tasks.map(task => <tr key={task.id}>
        <td>
          <b className={css.cellName}>{t(task.nameKey)}</b>
          <small className={css.cellSub}>{task.id}</small>
        </td>
        <td><Badge tone="blue">{t(DEMO_ENVIRONMENT_KEYS[task.environment])}</Badge></td>
        <td><Badge tone={demoToneOf(task.state)}>{t(DEMO_STATE_KEYS[task.state])}</Badge></td>
        {showRelated
          ? <td>
            {task.related.length === 0 ? t('relatedPersonal') : task.related.join('、')}
            <small className={css.cellSub}>{task.receiptKey === undefined ? t('receiptNone') : t(task.receiptKey)}</small>
          </td>
          : null}
      </tr>)}
  </DataTable>
}
