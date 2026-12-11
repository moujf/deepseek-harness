/**
 * Demo content of the V6 portal skeleton, keyed by the signed-in principal's
 * role.
 *
 * The data mirrors the approved reference prototype: four statistics, three
 * business objects, and three agent tasks per role. Only identifiers, values,
 * and dictionary keys live here; every displayed string resolves through
 * `locales.ts`.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell/client
 */

import type { AuthPrincipal, RoleId } from '@nanxiaoning/dsh-portal-contract/types'
import type { V6IconName } from './icons.ts'
import type { PortalLocaleKey, PortalTranslate } from './locales.ts'

/** Environment a demo task executes in. */
export type DemoTaskEnvironment = 'local' | 'server' | 'hybrid'

/** Lifecycle state of a demo task. */
export type DemoTaskState =
  | 'plan'
  | 'running'
  | 'paused'
  | 'export'
  | 'review'
  | 'confirm'
  | 'done'
  | 'cancelled'
  | 'failed'

/** Badge tone shared by the prototype's status chips. */
export type DemoTone = 'blue' | 'green' | 'amber' | 'red'

/** One role statistic. */
export interface DemoStat {
  /** Dictionary key of the metric name. */
  readonly labelKey: PortalLocaleKey
  /** Displayed value. */
  readonly value: string
  /** Icon of the card, following the prototype's own cycle. */
  readonly icon: V6IconName
}

/** One business object of the role's work list. */
export interface DemoBusinessObject {
  /** Business number, also the link between objects and tasks. */
  readonly id: string
  /** Dictionary key of the object name. */
  readonly nameKey: PortalLocaleKey
  /** Dictionary key of the formal business status. */
  readonly statusKey: PortalLocaleKey
}

/** One agent task. */
export interface DemoTask {
  /** Task number. */
  readonly id: string
  /** Dictionary key of the task name. */
  readonly nameKey: PortalLocaleKey
  /** Where the task executes. */
  readonly environment: DemoTaskEnvironment
  /** Lifecycle state. */
  readonly state: DemoTaskState
  /** Business numbers this task serves; empty for personal work. */
  readonly related: readonly string[]
  /** Dictionary key of the receipt, when the task produced one. */
  readonly receiptKey?: PortalLocaleKey
}

/** Everything the skeleton renders for one role. */
export interface DemoRoleData {
  /** Dictionary key of the role name. */
  readonly nameKey: PortalLocaleKey
  /** Dictionary key of the role's post. */
  readonly subtitleKey: PortalLocaleKey
  /** The four headline statistics. */
  readonly stats: readonly DemoStat[]
  /** The role's key business objects. */
  readonly objects: readonly DemoBusinessObject[]
  /** The role's agent tasks. */
  readonly tasks: readonly DemoTask[]
}

/** Dictionary key of each execution environment. */
export const DEMO_ENVIRONMENT_KEYS: Readonly<Record<DemoTaskEnvironment, PortalLocaleKey>> = {
  local: 'envLocal',
  server: 'envServer',
  hybrid: 'envHybrid',
}

/** Dictionary key of each task state. */
export const DEMO_STATE_KEYS: Readonly<Record<DemoTaskState, PortalLocaleKey>> = {
  plan: 'statePlan',
  running: 'stateRunning',
  paused: 'statePaused',
  export: 'stateExport',
  review: 'stateReview',
  confirm: 'stateConfirm',
  done: 'stateDone',
  cancelled: 'stateCancelled',
  failed: 'stateFailed',
}

/** Task-centre filters, in tab order. */
export const DEMO_TASK_TABS: readonly { readonly id: 'all' | DemoTaskEnvironment; readonly labelKey: PortalLocaleKey }[] = [
  { id: 'all', labelKey: 'tabAll' },
  { id: 'local', labelKey: 'tabLocal' },
  { id: 'server', labelKey: 'tabServer' },
  { id: 'hybrid', labelKey: 'tabHybrid' },
]

/**
 * Badge tone of one task state, following the prototype's own mapping.
 * @param state - task state.
 * @returns the tone its badge renders in.
 */
export function demoToneOf(state: DemoTaskState): DemoTone {
  switch (state) {
    case 'done':
      return 'green'
    case 'running':
      return 'blue'
    case 'failed':
      return 'red'
    default:
      return 'amber'
  }
}

/** Demo content of every portal role. */
export const DEMO_ROLES: Readonly<Record<RoleId, DemoRoleData>> = {
  clerk: {
    nameKey: 'roleClerk',
    subtitleKey: 'roleClerkSub',
    stats: [
      { labelKey: 'statClerkTodo', value: '24', icon: 'grid' },
      { labelKey: 'statClerkTimeout', value: '3', icon: 'clock' },
      { labelKey: 'statClerkConfirm', value: '2', icon: 'shield' },
      { labelKey: 'statClerkDone', value: '18', icon: 'check' },
    ],
    objects: [
      { id: 'JB-001', nameKey: 'bizClerkPensionName', statusKey: 'bizClerkPensionStatus' },
      { id: 'JB-002', nameKey: 'bizClerkRegisterName', statusKey: 'bizClerkRegisterStatus' },
      { id: 'JB-003', nameKey: 'bizClerkPaymentName', statusKey: 'bizClerkPaymentStatus' },
    ],
    tasks: [
      { id: 'T-101', nameKey: 'taskClerkVerify', environment: 'server', state: 'running', related: ['JB-001'], receiptKey: 'receiptClerkVerify' },
      { id: 'T-102', nameKey: 'taskClerkSummary', environment: 'local', state: 'done', related: [], receiptKey: 'receiptClerkSummary' },
      { id: 'T-103', nameKey: 'taskClerkReport', environment: 'hybrid', state: 'plan', related: [] },
    ],
  },
  review: {
    nameKey: 'roleReview',
    subtitleKey: 'roleReviewSub',
    stats: [
      { labelKey: 'statReviewTodo', value: '32', icon: 'grid' },
      { labelKey: 'statReviewHard', value: '5', icon: 'clock' },
      { labelKey: 'statReviewPre', value: '21', icon: 'shield' },
      { labelKey: 'statReviewDone', value: '16', icon: 'check' },
    ],
    objects: [
      { id: 'SH-001', nameKey: 'bizReviewQualifyName', statusKey: 'bizReviewQualifyStatus' },
      { id: 'SH-002', nameKey: 'bizReviewSubsidyName', statusKey: 'bizReviewSubsidyStatus' },
      { id: 'SH-003', nameKey: 'bizReviewCalcName', statusKey: 'bizReviewCalcStatus' },
    ],
    tasks: [
      { id: 'T-201', nameKey: 'taskReviewPreAudit', environment: 'server', state: 'review', related: ['SH-001'], receiptKey: 'receiptReviewPreAudit' },
      { id: 'T-202', nameKey: 'taskReviewBasis', environment: 'hybrid', state: 'done', related: ['SH-002'], receiptKey: 'receiptReviewBasis' },
      { id: 'T-203', nameKey: 'taskReviewCalc', environment: 'server', state: 'plan', related: ['SH-003'] },
    ],
  },
  risk: {
    nameKey: 'roleRisk',
    subtitleKey: 'roleRiskSub',
    stats: [
      { labelKey: 'statRiskTodo', value: '28', icon: 'grid' },
      { labelKey: 'statRiskHigh', value: '7', icon: 'clock' },
      { labelKey: 'statRiskDoing', value: '12', icon: 'shield' },
      { labelKey: 'statRiskClosed', value: '46', icon: 'check' },
    ],
    objects: [
      { id: 'FX-001', nameKey: 'bizRiskDuplicateName', statusKey: 'bizRiskDuplicateStatus' },
      { id: 'FX-002', nameKey: 'bizRiskPaymentName', statusKey: 'bizRiskPaymentStatus' },
      { id: 'FX-003', nameKey: 'bizRiskUnitName', statusKey: 'bizRiskUnitStatus' },
    ],
    tasks: [
      { id: 'T-301', nameKey: 'taskRiskDuplicate', environment: 'hybrid', state: 'running', related: ['FX-001'], receiptKey: 'receiptRiskDuplicate' },
      { id: 'T-302', nameKey: 'taskRiskExport', environment: 'local', state: 'export', related: ['FX-002'] },
      { id: 'T-303', nameKey: 'taskRiskUnit', environment: 'server', state: 'confirm', related: ['FX-003'] },
    ],
  },
  leader: {
    nameKey: 'roleLeader',
    subtitleKey: 'roleLeaderSub',
    stats: [
      { labelKey: 'statLeaderVolume', value: '1,286', icon: 'grid' },
      { labelKey: 'statLeaderOnTime', value: '98.6%', icon: 'clock' },
      { labelKey: 'statLeaderRisk', value: '7', icon: 'shield' },
      { labelKey: 'statLeaderCover', value: '68%', icon: 'check' },
    ],
    objects: [
      { id: 'LD-001', nameKey: 'bizLeaderWeeklyName', statusKey: 'bizLeaderWeeklyStatus' },
      { id: 'LD-002', nameKey: 'bizLeaderRiskName', statusKey: 'bizLeaderRiskStatus' },
      { id: 'LD-003', nameKey: 'bizLeaderEffectName', statusKey: 'bizLeaderEffectStatus' },
    ],
    tasks: [
      { id: 'T-401', nameKey: 'taskLeaderWeekly', environment: 'hybrid', state: 'confirm', related: ['LD-001'], receiptKey: 'receiptLeaderWeekly' },
      { id: 'T-402', nameKey: 'taskLeaderRisk', environment: 'server', state: 'running', related: ['LD-002'] },
      { id: 'T-403', nameKey: 'taskLeaderEffect', environment: 'local', state: 'done', related: ['LD-003'], receiptKey: 'receiptLeaderEffect' },
    ],
  },
  it: {
    nameKey: 'roleIt',
    subtitleKey: 'roleItSub',
    stats: [
      { labelKey: 'statItAgents', value: '14', icon: 'grid' },
      { labelKey: 'statItApprovals', value: '3', icon: 'clock' },
      { labelKey: 'statItBroken', value: '1', icon: 'shield' },
      { labelKey: 'statItConnectors', value: '12', icon: 'check' },
    ],
    objects: [
      { id: 'IT-001', nameKey: 'bizItAgentName', statusKey: 'bizItAgentStatus' },
      { id: 'IT-002', nameKey: 'bizItHotlineName', statusKey: 'bizItHotlineStatus' },
      { id: 'IT-003', nameKey: 'bizItKnowledgeName', statusKey: 'bizItKnowledgeStatus' },
    ],
    tasks: [
      { id: 'T-501', nameKey: 'taskItAgent', environment: 'server', state: 'running', related: ['IT-001'], receiptKey: 'receiptItAgent' },
      { id: 'T-502', nameKey: 'taskItHotline', environment: 'server', state: 'failed', related: ['IT-002'], receiptKey: 'receiptItHotline' },
      { id: 'T-503', nameKey: 'taskItKnowledge', environment: 'hybrid', state: 'plan', related: ['IT-003'] },
    ],
  },
}

/**
 * Pick the role whose demo content the signed-in principal sees.
 * @param roles - roles held by the principal, most specific first.
 * @returns the first held role, or the case-handler role when it holds none.
 */
export function resolveDemoRole(roles: readonly RoleId[]): RoleId {
  return roles[0] ?? 'clerk'
}

/** Role identity the sidebar card and the topbar chip show. */
export interface DemoRoleIdentity {
  /** Role name. */
  readonly name: string
  /** Post the role works in. */
  readonly post: string
}

/**
 * Resolve the role identity of the signed-in principal.
 * @param principal - authenticated caller, or undefined while anonymous.
 * @param t - namespace-bound translate function.
 * @returns the role's name and post.
 */
export function roleIdentityOf(principal: AuthPrincipal | undefined, t: PortalTranslate): DemoRoleIdentity {
  const role = DEMO_ROLES[resolveDemoRole(principal?.roles ?? [])]
  return { name: t(role.nameKey), post: t(role.subtitleKey) }
}
