/**
 * Right-Sidebar body: the current Session's task plans, their step statuses
 * and task receipts, all read from the official `actionCards` projection.
 *
 * @module @nanxiaoning/dsh-client-ui-assistant/client
 */

import type { ReactNode } from 'react'
import type { ActionCardDecision, ActionCardProposal, AssistantTranslate, TaskTabProps } from './types.ts'
import {
  PORTAL_RECEIPT,
  PORTAL_TASK_PLAN,
  parseReceiptDetails,
  parseTaskPlanDetails,
  phaseLabelKey,
  proposalsOf,
  stepStatusKey,
} from './model.ts'
import { styles } from './styles.ts'

function phaseText(decision: ActionCardDecision, t: AssistantTranslate): string {
  const key = phaseLabelKey(decision.phase)
  return key === undefined ? decision.phase : t(key)
}

/** One plan proposal with its steps. */
function PlanItem({ proposal, decision, t }: {
  readonly proposal: ActionCardProposal
  readonly decision: ActionCardDecision | undefined
  readonly t: AssistantTranslate
}): ReactNode {
  const details = parseTaskPlanDetails(proposal.details)
  return <article style={styles.card}>
    <h4 style={styles.title}>{details?.title ?? proposal.title}</h4>
    {details?.summary !== undefined && <p style={styles.summary}>{details.summary}</p>}
    {details?.environment !== undefined && <p style={styles.meta}>
      {t('task.environment')}: {details.environment.label}
    </p>}
    {details === undefined
      ? <p style={styles.error}>{t('card.errorUnavailable')}</p>
      : <ol style={styles.list}>
        {details.steps.map(step => <li key={step.id} style={styles.step}>
          <span style={styles.stepLine}>
            <span>{step.label}</span>
            <span style={styles.stepStatus}>{t(stepStatusKey(step.status))}</span>
          </span>
          {step.detail !== undefined && <span style={styles.meta}>{step.detail}</span>}
        </li>)}
      </ol>}
    {decision !== undefined && <p role="status" style={styles.status}>{phaseText(decision, t)}</p>}
  </article>
}

/** One receipt proposal with its final result. */
function ReceiptItem({ proposal, decision, t }: {
  readonly proposal: ActionCardProposal
  readonly decision: ActionCardDecision | undefined
  readonly t: AssistantTranslate
}): ReactNode {
  const details = parseReceiptDetails(proposal.details)
  return <article style={styles.card}>
    <h4 style={styles.title}>{proposal.title}</h4>
    {details === undefined
      ? <p style={styles.error}>{t('card.errorUnavailable')}</p>
      : <>
        <p style={styles.meta}>{t('task.taskId')}: {details.taskId}</p>
        <p style={styles.meta}>{t('task.result')}: {
          t(details.result === 'succeeded' ? 'task.resultSucceeded' : 'task.resultFailed')
        }</p>
        <p style={styles.summary}>{details.summary}</p>
        <p style={styles.meta}>{t('task.completedAt')}: {details.completedAt}</p>
      </>}
    {decision !== undefined && <p role="status" style={styles.status}>{phaseText(decision, t)}</p>}
  </article>
}

/**
 * Render every plan and receipt of the current Session.
 * @param props - Session identity, projection reader and copy.
 * @returns the task detail body, or the empty state.
 */
export function TaskTab({ sessionId, useProjection, t }: TaskTabProps): ReactNode {
  const view = useProjection('actionCards')
  const plans = proposalsOf(view, PORTAL_TASK_PLAN)
  const receipts = proposalsOf(view, PORTAL_RECEIPT)
  if (plans.length === 0 && receipts.length === 0) {
    return <div style={styles.taskBody} data-session-id={sessionId}>
      <p role="status" style={styles.empty}>{t('task.empty')}</p>
    </div>
  }
  const decisionFor = (proposal: ActionCardProposal): ActionCardDecision | undefined =>
    view !== undefined && Object.hasOwn(view.decisions, proposal.cardId) ? view.decisions[proposal.cardId] : undefined
  return <div style={styles.taskBody} data-session-id={sessionId}>
    <h3 style={styles.heading}>{t('task.title')}</h3>
    {plans.length > 0 && <section>
      <h4 style={styles.sectionHeading}>{t('task.planHeading')}</h4>
      <div style={styles.taskBody}>
        {plans.map(proposal => <PlanItem
          key={proposal.cardId}
          proposal={proposal}
          decision={decisionFor(proposal)}
          t={t}
        />)}
      </div>
    </section>}
    {receipts.length > 0 && <section>
      <h4 style={styles.sectionHeading}>{t('task.receiptHeading')}</h4>
      <div style={styles.taskBody}>
        {receipts.map(proposal => <ReceiptItem
          key={proposal.cardId}
          proposal={proposal}
          decision={decisionFor(proposal)}
          t={t}
        />)}
      </div>
    </section>}
  </div>
}
