/**
 * The four P0 portal action kinds and their user-action handlers.
 *
 * Registration proves only that a card is known. Every successful action
 * re-validates its details and payload, appends the decision to the owning
 * Session through the official service, and reports that same decision back so
 * the browser can update without a second round trip.
 *
 * @module @nanxiaoning/dsh-portal-task-cards
 */

import type {
  ActionCardDecision, ActionCardFields, ActionCardProposal, ActionCardResult, ActionCardVerb,
  PortalCardKind, PortalCardRecorder, DetailsValidator,
} from './contract.ts'
import {
  emptyPayloadSchema,
  portalExportDetailsSchema,
  portalReceiptDetailsSchema,
  portalResultDetailsSchema,
  portalTaskPlanDetailsSchema,
} from './schema.ts'

/** Action value of the task-plan card. */
export const PORTAL_TASK_PLAN = 'portal_task_plan'
/** Action value of the result-confirmation card. */
export const PORTAL_RESULT_CONFIRM = 'portal_result_confirm'
/** Action value of the export-confirmation card. */
export const PORTAL_EXPORT_CONFIRM = 'portal_export_confirm'
/** Action value of the task-receipt card. */
export const PORTAL_RECEIPT = 'portal_receipt'

function refused(reason: string): ActionCardResult {
  return { status: 'refused', reason }
}

/** One kind's static configuration plus its verb-to-phase table. */
interface KindConfig {
  readonly action: string
  readonly details: DetailsValidator
  readonly verbs: Readonly<Record<string, ActionCardVerb>>
  readonly phaseByVerb: Readonly<Record<string, string>>
  readonly openPhases?: readonly string[]
  readonly recorder: PortalCardRecorder
}

/**
 * Build one kind whose `act` re-validates before recording.
 * @param config - static kind identity, schemas, verbs and phase table.
 * @returns the kind handed to `ctx.actionCards.register`.
 */
function createKind(config: KindConfig): PortalCardKind {
  const kind: PortalCardKind = {
    action: config.action,
    details: config.details,
    verbs: config.verbs,
    ...config.openPhases === undefined ? {} : { openPhases: config.openPhases },
    act(agent, proposal, verb, payload): Promise<ActionCardResult> {
      const phase = Object.hasOwn(config.phaseByVerb, verb) ? config.phaseByVerb[verb] : undefined
      if (phase === undefined) return Promise.resolve(refused('unavailable'))
      // The official service validates details before calling a kind, but a
      // kind never trusts a proposal that reached it by another path.
      if (!config.details.safeParse(proposal.details).success) return Promise.resolve(refused('unavailable'))
      if (!emptyPayloadSchema.safeParse(payload ?? {}).success) return Promise.resolve(refused('invalid-payload'))
      const decision: ActionCardDecision = { cardId: proposal.cardId, action: config.action, phase }
      config.recorder.record(agent, decision)
      return Promise.resolve({ status: 'settled', decision })
    },
  }
  return kind
}

/**
 * Build the four P0 kinds in registration order.
 * @param recorder - official service decision recorder.
 * @returns plan, result, export and receipt kinds.
 */
export function createPortalCardKinds(recorder: PortalCardRecorder): readonly PortalCardKind[] {
  return [
    createKind({
      action: PORTAL_TASK_PLAN,
      details: portalTaskPlanDetailsSchema,
      verbs: { approve: { writes: true }, cancel: { writes: true } },
      phaseByVerb: { approve: 'approved', cancel: 'cancelled' },
      openPhases: ['proposed'],
      recorder,
    }),
    createKind({
      action: PORTAL_RESULT_CONFIRM,
      details: portalResultDetailsSchema,
      verbs: { accept: { writes: true }, reject: { writes: true } },
      phaseByVerb: { accept: 'accepted', reject: 'rejected' },
      recorder,
    }),
    createKind({
      action: PORTAL_EXPORT_CONFIRM,
      details: portalExportDetailsSchema,
      verbs: { export: { writes: true, global: true }, cancel: { writes: true } },
      phaseByVerb: { export: 'exported', cancel: 'cancelled' },
      recorder,
    }),
    createKind({
      action: PORTAL_RECEIPT,
      details: portalReceiptDetailsSchema,
      // A receipt is information: the user may only dismiss it.
      verbs: {},
      phaseByVerb: {},
      recorder,
    }),
  ]
}

/** Details schemas exported for tests and model-facing skill documentation. */
export const DETAILS_SCHEMAS = {
  [PORTAL_TASK_PLAN]: portalTaskPlanDetailsSchema,
  [PORTAL_RESULT_CONFIRM]: portalResultDetailsSchema,
  [PORTAL_EXPORT_CONFIRM]: portalExportDetailsSchema,
  [PORTAL_RECEIPT]: portalReceiptDetailsSchema,
} as const

/** Probe whether one card's details satisfy its kind's schema. */
export function detailsOf(kind: PortalCardKind, proposal: ActionCardProposal): unknown {
  const parsed = kind.details.safeParse(proposal.details)
  return parsed.success ? parsed.data : undefined
}

/** Re-export the payload type for kind authors and tests. */
export type { ActionCardFields }
