/**
 * Zod schemas for the four portal action-card kinds.
 *
 * The model writes `details` into an `action-card` answer block; the official
 * frame validates it before offering a user action, and every kind validates
 * it again inside `act`. Malformed JSON or a missing field therefore leaves
 * only the frame's dismiss affordance.
 *
 * @module @nanxiaoning/dsh-portal-task-cards
 */

import { z } from 'zod'

/** Execution status of one plan step. */
export const STEP_STATUSES = ['pending', 'running', 'done', 'failed'] as const

/** Environment an approved plan runs in. */
export const ENVIRONMENT_KINDS = ['local', 'cloud', 'edge'] as const

/** Kind of artifact a result card confirms. */
export const ARTIFACT_KINDS = ['document', 'table', 'chart', 'file'] as const

/** Destination of an export confirmation. */
export const EXPORT_TARGETS = ['edge', 'cloud'] as const

/** Final result of one task receipt. */
export const RECEIPT_RESULTS = ['succeeded', 'failed'] as const

/** One step of a task plan. */
export const taskStepSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  detail: z.string().optional(),
  status: z.enum(STEP_STATUSES).optional(),
}).strict()

/** Execution environment of a task plan. */
export const environmentSchema = z.object({
  kind: z.enum(ENVIRONMENT_KINDS),
  label: z.string().min(1),
}).strict()

/** Details of `portal_task_plan`. */
export const portalTaskPlanDetailsSchema = z.object({
  title: z.string().min(1),
  summary: z.string().optional(),
  steps: z.array(taskStepSchema),
  environment: environmentSchema.optional(),
}).strict()

/** One artifact a result card lists. */
export const artifactSchema = z.object({
  name: z.string().min(1),
  kind: z.enum(ARTIFACT_KINDS),
  ref: z.string().optional(),
}).strict()

/** Details of `portal_result_confirm`. */
export const portalResultDetailsSchema = z.object({
  title: z.string().min(1),
  summary: z.string().min(1),
  taskId: z.string().min(1).optional(),
  artifacts: z.array(artifactSchema),
}).strict()

/** Details of `portal_export_confirm`. */
export const portalExportDetailsSchema = z.object({
  targets: z.array(z.enum(EXPORT_TARGETS)),
  summary: z.string().min(1),
  metrics: z.record(z.string(), z.number()).optional(),
}).strict()

/** Details of `portal_receipt`. */
export const portalReceiptDetailsSchema = z.object({
  taskId: z.string().min(1),
  result: z.enum(RECEIPT_RESULTS),
  summary: z.string().min(1),
  completedAt: z.string().min(1),
}).strict()

/**
 * Payload accepted by every P0 verb. The browser sends none; strictness makes
 * an unrecognized client field a refusal instead of silently ignored input.
 */
export const emptyPayloadSchema = z.object({}).strict()

/** Parsed details of `portal_task_plan`. */
export type PortalTaskPlanDetails = z.infer<typeof portalTaskPlanDetailsSchema>
/** Parsed details of `portal_result_confirm`. */
export type PortalResultDetails = z.infer<typeof portalResultDetailsSchema>
/** Parsed details of `portal_export_confirm`. */
export type PortalExportDetails = z.infer<typeof portalExportDetailsSchema>
/** Parsed details of `portal_receipt`. */
export type PortalReceiptDetails = z.infer<typeof portalReceiptDetailsSchema>
