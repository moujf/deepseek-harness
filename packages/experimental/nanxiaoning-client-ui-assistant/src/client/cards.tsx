/**
 * Browser halves of the four portal action kinds.
 *
 * Each body validates its own `details`, renders the frame's `summary` and its
 * kind-specific fields, and sends every user action through `act`. A body that
 * cannot parse `details` renders the frame's `fallback` unchanged. Once a
 * decision exists the buttons are replaced by its recorded outcome, so a
 * settled card cannot be submitted again from this browser.
 *
 * @module @nanxiaoning/dsh-client-ui-assistant/client
 */

import type { ReactNode } from 'react'
import type { ActionCardDecision, AssistantTranslate, CardBodyProps } from './types.ts'
import {
  parseExportDetails,
  parseReceiptDetails,
  parseResultDetails,
  parseTaskPlanDetails,
  phaseLabelKey,
  stepStatusKey,
} from './model.ts'
import { styles } from './styles.ts'
import { useCardAction } from './use-card-action.ts'

/** Render one recorded decision, or nothing while the card is unstarted. */
function DecisionStatus({ decision, t }: {
  readonly decision: ActionCardDecision | undefined
  readonly t: AssistantTranslate
}): ReactNode {
  if (decision === undefined) return null
  const key = phaseLabelKey(decision.phase)
  return <p role="status" style={styles.status}>{key === undefined ? decision.phase : t(key)}</p>
}

/** Render the failure copy of one card action. */
function ActionError({ error, t }: {
  readonly error: 'card.errorTransport' | 'card.errorUnavailable' | undefined
  readonly t: AssistantTranslate
}): ReactNode {
  return error === undefined ? null : <p role="alert" style={styles.error}>{t(error)}</p>
}

/**
 * Body of `portal_task_plan`: the plan's steps, their statuses and the
 * approve/cancel choice.
 */
export function PortalTaskPlanCard(props: CardBodyProps): ReactNode {
  const { proposal, decision, fallback, act, t } = props
  const details = parseTaskPlanDetails(proposal.details)
  const action = useCardAction(act)
  if (details === undefined) return <>{fallback}</>
  const busy = action.pending !== undefined
  return <div style={styles.body}>
    {props.summary}
    <h4 style={styles.title}>{details.title}</h4>
    {details.summary !== undefined && <p style={styles.summary}>{details.summary}</p>}
    {details.environment !== undefined && <p style={styles.meta}>
      {t('task.environment')}: {details.environment.label}
    </p>}
    <h4 style={styles.sectionHeading}>{t('task.stepsHeading')}</h4>
    <ol style={styles.list}>
      {details.steps.map(step => <li key={step.id} style={styles.step}>
        <span style={styles.stepLine}>
          <span>{step.label}</span>
          <span style={styles.stepStatus}>{t(stepStatusKey(step.status))}</span>
        </span>
        {step.detail !== undefined && <span style={styles.meta}>{step.detail}</span>}
      </li>)}
    </ol>
    <DecisionStatus decision={decision} t={t} />
    <ActionError error={action.error} t={t} />
    {decision === undefined && <footer style={styles.footer}>
      <button type="button" style={busy ? { ...styles.button, ...styles.disabled } : styles.button}
        disabled={busy} onClick={() => { action.run('dismiss') }}>{t('card.dismiss')}</button>
      <button type="button" style={busy ? { ...styles.button, ...styles.disabled } : styles.button}
        disabled={busy} onClick={() => { action.run('cancel') }}>{t('card.cancel')}</button>
      <button type="button" style={busy ? { ...styles.primary, ...styles.disabled } : styles.primary}
        disabled={busy} onClick={() => { action.run('approve') }}>
        {action.pending === 'approve' ? t('card.working') : t('card.approve')}
      </button>
    </footer>}
  </div>
}

/** Body of `portal_result_confirm`: the artifacts and the accept/reject choice. */
export function PortalResultCard(props: CardBodyProps): ReactNode {
  const { proposal, decision, fallback, act, t } = props
  const details = parseResultDetails(proposal.details)
  const action = useCardAction(act)
  if (details === undefined) return <>{fallback}</>
  const busy = action.pending !== undefined
  return <div style={styles.body}>
    {props.summary}
    <h4 style={styles.title}>{details.title}</h4>
    <p style={styles.summary}>{details.summary}</p>
    {details.artifacts.length > 0 && <>
      <h4 style={styles.sectionHeading}>{t('card.artifacts')}</h4>
      <ul style={styles.inlineList}>
        {details.artifacts.map((artifact, index) => <li key={`${artifact.name}-${String(index)}`} style={styles.tag}>
          {artifact.kind} · {artifact.name}
        </li>)}
      </ul>
    </>}
    <DecisionStatus decision={decision} t={t} />
    <ActionError error={action.error} t={t} />
    {decision === undefined && <footer style={styles.footer}>
      <button type="button" style={busy ? { ...styles.button, ...styles.disabled } : styles.button}
        disabled={busy} onClick={() => { action.run('dismiss') }}>{t('card.dismiss')}</button>
      <button type="button" style={busy ? { ...styles.button, ...styles.disabled } : styles.button}
        disabled={busy} onClick={() => { action.run('reject') }}>{t('card.reject')}</button>
      <button type="button" style={busy ? { ...styles.primary, ...styles.disabled } : styles.primary}
        disabled={busy} onClick={() => { action.run('accept') }}>
        {action.pending === 'accept' ? t('card.working') : t('card.accept')}
      </button>
    </footer>}
  </div>
}

/** Body of `portal_export_confirm`: targets, metrics and the export/cancel choice. */
export function PortalExportCard(props: CardBodyProps): ReactNode {
  const { proposal, decision, fallback, act, t } = props
  const details = parseExportDetails(proposal.details)
  const action = useCardAction(act)
  if (details === undefined) return <>{fallback}</>
  const busy = action.pending !== undefined
  return <div style={styles.body}>
    {props.summary}
    <p style={styles.summary}>{details.summary}</p>
    <p style={styles.meta}>
      {t('card.targets')}: {details.targets.map(target => t(target === 'edge' ? 'card.targetEdge' : 'card.targetCloud')).join(' / ')}
    </p>
    {details.metrics !== undefined && Object.keys(details.metrics).length > 0 && <p style={styles.meta}>
      {t('card.metrics')}: {Object.entries(details.metrics).map(([key, value]) => `${key}=${String(value)}`).join(', ')}
    </p>}
    <DecisionStatus decision={decision} t={t} />
    <ActionError error={action.error} t={t} />
    {decision === undefined && <footer style={styles.footer}>
      <button type="button" style={busy ? { ...styles.button, ...styles.disabled } : styles.button}
        disabled={busy} onClick={() => { action.run('dismiss') }}>{t('card.dismiss')}</button>
      <button type="button" style={busy ? { ...styles.button, ...styles.disabled } : styles.button}
        disabled={busy} onClick={() => { action.run('cancel') }}>{t('card.cancel')}</button>
      <button type="button" style={busy ? { ...styles.primary, ...styles.disabled } : styles.primary}
        disabled={busy} onClick={() => { action.run('export') }}>
        {action.pending === 'export' ? t('card.working') : t('card.export')}
      </button>
    </footer>}
  </div>
}

/** Body of `portal_receipt`: the final result, dismissible only. */
export function PortalReceiptCard(props: CardBodyProps): ReactNode {
  const { proposal, decision, fallback, act, t } = props
  const details = parseReceiptDetails(proposal.details)
  const action = useCardAction(act)
  if (details === undefined) return <>{fallback}</>
  const busy = action.pending !== undefined
  return <div style={styles.body}>
    {props.summary}
    <p style={styles.meta}>{t('task.taskId')}: {details.taskId}</p>
    <p style={styles.meta}>{t('task.result')}: {
      t(details.result === 'succeeded' ? 'task.resultSucceeded' : 'task.resultFailed')
    }</p>
    <p style={styles.summary}>{details.summary}</p>
    <p style={styles.meta}>{t('task.completedAt')}: {details.completedAt}</p>
    <DecisionStatus decision={decision} t={t} />
    <ActionError error={action.error} t={t} />
    {decision === undefined && <footer style={styles.footer}>
      <button type="button" style={busy ? { ...styles.button, ...styles.disabled } : styles.button}
        disabled={busy} onClick={() => { action.run('dismiss') }}>{t('card.dismiss')}</button>
    </footer>}
  </div>
}
