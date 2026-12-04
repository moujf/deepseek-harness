/**
 * Wire-shape readers for the assistant surfaces: card details guards, card
 * counting and decision lookup.
 *
 * No state is stored here. Everything is derived from the official
 * `actionCards` projection, and a malformed card degrades to an empty or
 * fallback rendering instead of throwing.
 *
 * @module @nanxiaoning/dsh-client-ui-assistant/client
 */

import type { ActionCardDecision, ActionCardProposal, ActionCardView } from './types.ts'
import type { AssistantLocaleKey } from './locales.ts'

/** Action value of the task-plan card. */
export const PORTAL_TASK_PLAN = 'portal_task_plan'
/** Action value of the result-confirmation card. */
export const PORTAL_RESULT_CONFIRM = 'portal_result_confirm'
/** Action value of the export-confirmation card. */
export const PORTAL_EXPORT_CONFIRM = 'portal_export_confirm'
/** Action value of the task-receipt card. */
export const PORTAL_RECEIPT = 'portal_receipt'

/** Phases counted as completed by the status bar. */
const DONE_PHASES: ReadonlySet<string> = new Set(['accepted', 'exported', 'succeeded'])
/** Phases counted as failed by the status bar. */
const FAILED_PHASES: ReadonlySet<string> = new Set(['rejected', 'cancelled', 'failed'])
/** Step statuses the task pane renders. */
const STEP_STATUSES: ReadonlySet<string> = new Set(['pending', 'running', 'done', 'failed'])
/** Artifact kinds the result card renders. */
const ARTIFACT_KINDS: ReadonlySet<string> = new Set(['document', 'table', 'chart', 'file'])
/** Environment kinds the plan card renders. */
const ENVIRONMENT_KINDS: ReadonlySet<string> = new Set(['local', 'cloud', 'edge'])
/** Export targets the export card renders. */
const EXPORT_TARGETS: ReadonlySet<string> = new Set(['edge', 'cloud'])

/** One step of a task plan. */
export interface PlanStep {
  readonly id: string
  readonly label: string
  readonly detail?: string
  readonly status?: 'pending' | 'running' | 'done' | 'failed'
}

/** Execution environment of a task plan. */
export interface PlanEnvironment {
  readonly kind: 'local' | 'cloud' | 'edge'
  readonly label: string
}

/** Parsed details of `portal_task_plan`. */
export interface TaskPlanDetails {
  readonly title: string
  readonly summary?: string
  readonly steps: readonly PlanStep[]
  readonly environment?: PlanEnvironment
}

/** One artifact a result card lists. */
export interface ResultArtifact {
  readonly name: string
  readonly kind: 'document' | 'table' | 'chart' | 'file'
  readonly ref?: string
}

/** Parsed details of `portal_result_confirm`. */
export interface ResultDetails {
  readonly title: string
  readonly summary: string
  readonly taskId?: string
  readonly artifacts: readonly ResultArtifact[]
}

/** Parsed details of `portal_export_confirm`. */
export interface ExportDetails {
  readonly targets: readonly ('edge' | 'cloud')[]
  readonly summary: string
  readonly metrics?: Readonly<Record<string, number>>
}

/** Parsed details of `portal_receipt`. */
export interface ReceiptDetails {
  readonly taskId: string
  readonly result: 'succeeded' | 'failed'
  readonly summary: string
  readonly completedAt: string
}

/** Counts the status bar shows. */
export interface CardCounts {
  readonly pending: number
  readonly done: number
  readonly failed: number
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function optionalText(record: Readonly<Record<string, unknown>>, key: string): string | undefined {
  return textOf(record[key])
}

function parseStep(value: unknown): PlanStep | undefined {
  if (!isRecord(value)) return undefined
  const id = textOf(value.id)
  const label = textOf(value.label)
  if (id === undefined || label === undefined) return undefined
  const detail = optionalText(value, 'detail')
  const status = typeof value.status === 'string' && STEP_STATUSES.has(value.status)
    ? value.status as PlanStep['status'] : undefined
  return {
    id,
    label,
    ...detail === undefined ? {} : { detail },
    ...status === undefined ? {} : { status },
  }
}

function parseEnvironment(value: unknown): PlanEnvironment | undefined {
  if (!isRecord(value)) return undefined
  const kind = value.kind
  const label = textOf(value.label)
  if (typeof kind !== 'string' || !ENVIRONMENT_KINDS.has(kind) || label === undefined) return undefined
  return { kind: kind as PlanEnvironment['kind'], label }
}

function parseArtifact(value: unknown): ResultArtifact | undefined {
  if (!isRecord(value)) return undefined
  const name = textOf(value.name)
  const kind = value.kind
  if (name === undefined || typeof kind !== 'string' || !ARTIFACT_KINDS.has(kind)) return undefined
  const ref = optionalText(value, 'ref')
  return {
    name,
    kind: kind as ResultArtifact['kind'],
    ...ref === undefined ? {} : { ref },
  }
}

function parseMetrics(value: unknown): Readonly<Record<string, number>> | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value)) return undefined
  const metrics: Record<string, number> = {}
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined
    metrics[key] = raw
  }
  return metrics
}

/**
 * Validate `portal_task_plan` details from the wire.
 * @param value - model-written details.
 * @returns parsed details, or undefined for a malformed card.
 */
export function parseTaskPlanDetails(value: unknown): TaskPlanDetails | undefined {
  if (!isRecord(value)) return undefined
  const title = textOf(value.title)
  if (title === undefined || !Array.isArray(value.steps)) return undefined
  const steps: PlanStep[] = []
  for (const raw of value.steps) {
    const step = parseStep(raw)
    if (step === undefined) return undefined
    steps.push(step)
  }
  const summary = optionalText(value, 'summary')
  const environment = value.environment === undefined ? undefined : parseEnvironment(value.environment)
  if (value.environment !== undefined && environment === undefined) return undefined
  return {
    title,
    ...summary === undefined ? {} : { summary },
    steps,
    ...environment === undefined ? {} : { environment },
  }
}

/**
 * Validate `portal_result_confirm` details from the wire.
 * @param value - model-written details.
 * @returns parsed details, or undefined for a malformed card.
 */
export function parseResultDetails(value: unknown): ResultDetails | undefined {
  if (!isRecord(value)) return undefined
  const title = textOf(value.title)
  const summary = textOf(value.summary)
  if (title === undefined || summary === undefined || !Array.isArray(value.artifacts)) return undefined
  const artifacts: ResultArtifact[] = []
  for (const raw of value.artifacts) {
    const artifact = parseArtifact(raw)
    if (artifact === undefined) return undefined
    artifacts.push(artifact)
  }
  const taskId = optionalText(value, 'taskId')
  return {
    title,
    summary,
    ...taskId === undefined ? {} : { taskId },
    artifacts,
  }
}

/**
 * Validate `portal_export_confirm` details from the wire.
 * @param value - model-written details.
 * @returns parsed details, or undefined for a malformed card.
 */
export function parseExportDetails(value: unknown): ExportDetails | undefined {
  if (!isRecord(value)) return undefined
  const summary = textOf(value.summary)
  if (summary === undefined || !Array.isArray(value.targets)) return undefined
  const targets: ('edge' | 'cloud')[] = []
  for (const raw of value.targets) {
    if (typeof raw !== 'string' || !EXPORT_TARGETS.has(raw)) return undefined
    targets.push(raw as 'edge' | 'cloud')
  }
  const metrics = parseMetrics(value.metrics)
  if (value.metrics !== undefined && metrics === undefined) return undefined
  return {
    targets,
    summary,
    ...metrics === undefined ? {} : { metrics },
  }
}

/**
 * Validate `portal_receipt` details from the wire.
 * @param value - model-written details.
 * @returns parsed details, or undefined for a malformed card.
 */
export function parseReceiptDetails(value: unknown): ReceiptDetails | undefined {
  if (!isRecord(value)) return undefined
  const taskId = textOf(value.taskId)
  const summary = textOf(value.summary)
  const completedAt = textOf(value.completedAt)
  const result = value.result
  if (taskId === undefined || summary === undefined || completedAt === undefined) return undefined
  if (result !== 'succeeded' && result !== 'failed') return undefined
  return { taskId, result, summary, completedAt }
}

/**
 * Count task cards by outcome for the status bar.
 * @param view - the `actionCards` projection, or undefined when absent.
 * @returns pending, done and failed counts.
 */
export function countCards(view: ActionCardView | undefined): CardCounts {
  let pending = 0
  let done = 0
  let failed = 0
  const decisions = view?.decisions ?? {}
  for (const proposal of Object.values(view?.proposals ?? {})) {
    const decision = Object.hasOwn(decisions, proposal.cardId) ? decisions[proposal.cardId] : undefined
    if (decision === undefined) pending += 1
    else if (DONE_PHASES.has(decision.phase)) done += 1
    else if (FAILED_PHASES.has(decision.phase)) failed += 1
  }
  return { pending, done, failed }
}

/**
 * Read one card's latest decision.
 * @param view - the `actionCards` projection.
 * @param cardId - card identity.
 * @returns the decision, or undefined while the card is unstarted.
 */
export function decisionOf(view: ActionCardView | undefined, cardId: string): ActionCardDecision | undefined {
  return view !== undefined && Object.hasOwn(view.decisions, cardId) ? view.decisions[cardId] : undefined
}

/**
 * Proposals of one action kind, in projection order.
 * @param view - the `actionCards` projection.
 * @param action - action value to keep.
 * @returns matching proposals.
 */
export function proposalsOf(view: ActionCardView | undefined, action: string): readonly ActionCardProposal[] {
  return Object.values(view?.proposals ?? {}).filter(proposal => proposal.action === action)
}

/**
 * Copy key of one recorded phase.
 * @param phase - recorded phase.
 * @returns the label key, or undefined for a kind-defined phase this package does not know.
 */
export function phaseLabelKey(phase: string): AssistantLocaleKey | undefined {
  switch (phase) {
    case 'approved': return 'card.phaseApproved'
    case 'cancelled': return 'card.phaseCancelled'
    case 'accepted': return 'card.phaseAccepted'
    case 'rejected': return 'card.phaseRejected'
    case 'exported': return 'card.phaseExported'
    case 'dismissed': return 'card.phaseDismissed'
    case 'succeeded': return 'card.phaseSucceeded'
    case 'failed': return 'card.phaseFailed'
    default: return undefined
  }
}

/**
 * Copy key of one plan-step status.
 * @param status - step status, absent for a not-yet-started step.
 * @returns the label key.
 */
export function stepStatusKey(status: string | undefined): AssistantLocaleKey {
  switch (status) {
    case 'running': return 'task.stepRunning'
    case 'done': return 'task.stepDone'
    case 'failed': return 'task.stepFailed'
    default: return 'task.stepPending'
  }
}
