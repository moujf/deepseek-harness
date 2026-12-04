/**
 * Host half of the Nan Xiaoning assistant task cards (F4-1).
 *
 * The plugin registers four portal action-card kinds into the official
 * `ctx.actionCards` service and a model-facing skill through `ctx.skills`.
 * It owns no Remote namespace; card actions run through the official
 * `actionCards.act` path inside the user's own Session.
 *
 * @module @nanxiaoning/dsh-portal-task-cards
 */

import type { Context } from '@deepseek-ai/cordis'
import type { PortalCardHost } from './contract.ts'
import { createPortalCardKinds } from './cards.ts'
import { loadPortalCardSkill, portalCardSkillCandidate } from './skill.ts'

export type {
  ActionCardDecision,
  ActionCardFields,
  ActionCardProposal,
  ActionCardResult,
  ActionCardVerb,
  PortalCardHost,
  PortalCardKind,
  PortalCardRecorder,
  PortalSkillCandidate,
  PortalSkillControl,
  PortalSkillDefinition,
  PortalSkillInvocation,
  PortalSkillLookupOptions,
  PortalSkillProvider,
} from './contract.ts'
export {
  DETAILS_SCHEMAS,
  PORTAL_EXPORT_CONFIRM,
  PORTAL_RECEIPT,
  PORTAL_RESULT_CONFIRM,
  PORTAL_TASK_PLAN,
  createPortalCardKinds,
  detailsOf,
} from './cards.ts'
export {
  PORTAL_CARD_SKILL_CONTENT,
  PORTAL_CARD_SKILL_DESCRIPTION,
  PORTAL_CARD_SKILL_NAME,
  PORTAL_CARD_SKILL_WHEN_TO_USE,
  loadPortalCardSkill,
  portalCardSkillCandidate,
} from './skill.ts'
export {
  EXPORT_TARGETS,
  RECEIPT_RESULTS,
  STEP_STATUSES,
  emptyPayloadSchema,
  portalExportDetailsSchema,
  portalReceiptDetailsSchema,
  portalResultDetailsSchema,
  portalTaskPlanDetailsSchema,
  type PortalExportDetails,
  type PortalReceiptDetails,
  type PortalResultDetails,
  type PortalTaskPlanDetails,
} from './schema.ts'

/** Services this Host plugin requires before activation. */
export const inject = ['actionCards', 'skills'] as const

/**
 * Activate the plugin: register the four kinds and the card skill.
 * @param ctx - Host root context carrying `actionCards` and `skills`.
 */
export function apply(ctx: Context): void {
  const host = ctx as unknown as PortalCardHost
  for (const kind of createPortalCardKinds(host.actionCards)) {
    ctx.effect(() => host.actionCards.register(kind), `portal-task-cards: ${kind.action}`)
  }
  ctx.effect(
    () => host.skills.registerProvider(
      host.actionCards.skillProvider(portalCardSkillCandidate, loadPortalCardSkill),
    ),
    'portal-task-cards: skill',
  )
}
