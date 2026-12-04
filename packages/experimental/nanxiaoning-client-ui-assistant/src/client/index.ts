/**
 * Client half of the Nan Xiaoning assistant (F4-2).
 *
 * The package does not build a chat kernel: it registers a menu entry that
 * reuses the official `conversation` main panel, a Session-header status bar,
 * a task-detail right-Sidebar page, and the browser half of the four portal
 * action kinds.
 *
 * @module @nanxiaoning/dsh-client-ui-assistant/client
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { PortalPageDescriptor } from '@nanxiaoning/dsh-portal-contract/types'
import type {
  ActionCardView, AssistantHost, AssistantTranslate, CardBodyProps, SidebarRightTabDefinitionLike,
} from './types.ts'
import type { ComponentType } from 'react'
import { PortalExportCard, PortalReceiptCard, PortalResultCard, PortalTaskPlanCard } from './cards.tsx'
import { en, zh, PORTAL_ASSISTANT_NAMESPACE } from './locales.ts'
import {
  PORTAL_EXPORT_CONFIRM, PORTAL_RECEIPT, PORTAL_RESULT_CONFIRM, PORTAL_TASK_PLAN,
} from './model.ts'
import { StatusBar } from './StatusBar.tsx'
import { TaskTab } from './TaskTab.tsx'
import { TaskTabTitle } from './TaskTabTitle.tsx'

export type {
  ActionCardDecision,
  ActionCardFields,
  ActionCardProposal,
  ActionCardResult,
  ActionCardView,
  AssistantHost,
  AssistantTranslate,
  CardAct,
  CardBodyProps,
  FoldedComponent,
  FoldedTextProps,
  StatusBarProps,
  TaskTabProps,
  TaskTabTitleProps,
  UseProjectionLike,
} from './types.ts'
export {
  PORTAL_EXPORT_CONFIRM,
  PORTAL_RECEIPT,
  PORTAL_RESULT_CONFIRM,
  PORTAL_TASK_PLAN,
  countCards,
  decisionOf,
  parseExportDetails,
  parseReceiptDetails,
  parseResultDetails,
  parseTaskPlanDetails,
  phaseLabelKey,
  proposalsOf,
  stepStatusKey,
  type CardCounts,
  type ExportDetails,
  type PlanEnvironment,
  type PlanStep,
  type ReceiptDetails,
  type ResultArtifact,
  type ResultDetails,
  type TaskPlanDetails,
} from './model.ts'
export {
  PORTAL_ASSISTANT_NAMESPACE, en, zh,
  type AssistantLocaleKey,
} from './locales.ts'
export { PortalExportCard, PortalReceiptCard, PortalResultCard, PortalTaskPlanCard } from './cards.tsx'
export { StatusBar } from './StatusBar.tsx'
export { TaskTab } from './TaskTab.tsx'
export { TaskTabTitle } from './TaskTabTitle.tsx'

/** Services this plugin requires before activation. */
export const inject = [
  'slots', 'locale', 'portalNav', 'actionCards', 'sidebarRightTabs', 'sidebarRight',
] as const

/** Page id, also the sidebar entry id. */
export const ASSISTANT_PAGE_ID = 'assistant'
/** Hash route of the assistant page. */
export const ASSISTANT_PAGE_PATH = '/assistant'
/** Permission required to see and open the page. */
export const ASSISTANT_PAGE_PERMISSION = 'personal.use'
/** Tab-type identity used as the body and title registration key. */
export const ASSISTANT_TAB_ID = '@nanxiaoning/dsh-client-ui-assistant/task'
/** Right-Sidebar kind opened by the status bar. */
export const ASSISTANT_TAB_KIND = 'portalTask'
/** Id of the Session-header status-bar entry. */
export const ASSISTANT_STATUS_ID = 'portal-assistant-status'

/**
 * Build the `assistant` page descriptor.
 *
 * The descriptor has no `component`: the shell therefore reuses the official
 * `conversation` main panel and only contributes the menu entry.
 * @returns the descriptor handed to `ctx.portalNav.register`.
 */
export function createAssistantPageDescriptor(): PortalPageDescriptor {
  return {
    id: ASSISTANT_PAGE_ID,
    path: ASSISTANT_PAGE_PATH,
    panelId: 'conversation',
    group: 'core',
    locale: PORTAL_ASSISTANT_NAMESPACE,
    labelKey: 'nav',
    permission: ASSISTANT_PAGE_PERMISSION,
    order: 0,
  }
}

/**
 * Build the task-detail right-Sidebar tab type.
 * @param t - namespace-bound translate, read fresh on every title call.
 * @returns the definition handed to `ctx.sidebarRightTabs.register`.
 */
export function createTaskTabDefinition(t: AssistantTranslate): SidebarRightTabDefinitionLike {
  return {
    id: ASSISTANT_TAB_ID,
    kind: ASSISTANT_TAB_KIND,
    priority: 'builtin',
    title: () => t('task.tab'),
  }
}

/** Card bodies registered by action. */
const CARD_BODIES: readonly (readonly [string, ComponentType<CardBodyProps>])[] = [
  [PORTAL_TASK_PLAN, PortalTaskPlanCard],
  [PORTAL_RESULT_CONFIRM, PortalResultCard],
  [PORTAL_EXPORT_CONFIRM, PortalExportCard],
  [PORTAL_RECEIPT, PortalReceiptCard],
]

/**
 * Activate the assistant plugin: dictionaries, menu entry, status bar, task
 * pane and card bodies.
 * @param ctx - Client root context.
 */
export function apply(ctx: ClientContext): void {
  const host = ctx as unknown as AssistantHost
  const t = host.locale.bind(PORTAL_ASSISTANT_NAMESPACE)
  ctx.effect(
    () => host.locale.register(PORTAL_ASSISTANT_NAMESPACE, { zh, en }),
    'assistant: dictionaries',
  )
  ctx.effect(
    () => host.portalNav.register(createAssistantPageDescriptor()),
    'assistant: page',
  )
  ctx.effect(
    () => host.sidebarRightTabs.register(createTaskTabDefinition(t)),
    'assistant: task tab type',
  )
  host.slots.inject('conversation.session.header.utilities', () => host.slots.register({
    name: 'conversation.session.header.utilities',
    id: ASSISTANT_STATUS_ID,
    // Lies between the header's leading utilities (order -10) and the overflow menu (order 0).
    order: -5,
    locale: PORTAL_ASSISTANT_NAMESPACE,
    inject: () => ({
      onOpen: () => { host.sidebarRight.openTab(ASSISTANT_TAB_KIND) },
    }),
  }, StatusBar))
  host.slots.inject('sidebar.right.pane.tab', () => host.slots.register({
    name: 'sidebar.right.pane.tab',
    key: ASSISTANT_TAB_ID,
    locale: PORTAL_ASSISTANT_NAMESPACE,
  }, TaskTab))
  host.slots.inject('sidebar.right.pane.tab.title', () => host.slots.register({
    name: 'sidebar.right.pane.tab.title',
    key: ASSISTANT_TAB_ID,
    locale: PORTAL_ASSISTANT_NAMESPACE,
  }, TaskTabTitle))
  for (const [action, Body] of CARD_BODIES) {
    ctx.effect(
      () => host.actionCards.register({ action, locale: PORTAL_ASSISTANT_NAMESPACE, Body }),
      `assistant: ${action} card`,
    )
  }
}

/** Re-export the wire view type under its official name for consumers. */
export type { ActionCardView as PortalActionCardView }
