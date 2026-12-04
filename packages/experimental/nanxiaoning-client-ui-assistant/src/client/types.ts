/**
 * Structural Client faces consumed by the assistant plugin.
 *
 * These mirror the official slot, action-card, locale, navigation and
 * right-Sidebar contracts without importing their packages, so this
 * experimental package's compiler face stays narrow. `apply` narrows the live
 * Cordis context once; every member below is already satisfied by the official
 * implementation.
 *
 * @module @nanxiaoning/dsh-client-ui-assistant/client
 */

import type { ComponentType, ReactNode } from 'react'
import type { PortalPageDescriptor } from '@nanxiaoning/dsh-portal-contract/types'
import type { AssistantLocaleKey } from './locales.ts'

/** Translate function bound to `portal.assistant`. */
export type AssistantTranslate = (key: AssistantLocaleKey, params?: Record<string, unknown>) => string

/** Kind-defined JSON fields of a proposal, decision or payload. */
export type ActionCardFields = Readonly<Record<string, unknown>>

/** The card as admitted by the official frame. */
export interface ActionCardProposal {
  /** Id of the assistant message whose answer holds the card. */
  readonly cardId: string
  /** Turn whose answer the card follows. */
  readonly turn: number
  /** Registered action kind the card names. */
  readonly action: string
  readonly title: string
  /** What the action does, in the user's language. */
  readonly brief: string
  /** Kind-defined fields the body validates. */
  readonly details: ActionCardFields
}

/** Latest recorded decision of one card. */
export interface ActionCardDecision {
  readonly cardId: string
  readonly action: string
  readonly phase: string
  readonly data?: ActionCardFields | undefined
}

/** Client wire value of the `actionCards` projection. */
export interface ActionCardView {
  readonly proposals: Readonly<Record<string, ActionCardProposal>>
  readonly decisions: Readonly<Record<string, ActionCardDecision>>
}

/** Result of one user action. */
export type ActionCardResult =
  | { readonly status: 'accepted' }
  | { readonly status: 'settled'; readonly decision: ActionCardDecision }
  | { readonly status: 'refused'; readonly reason: string }
  | { readonly status: 'unconfirmed'; readonly reason: string }

/** Send one user action for a card. */
export type CardAct = (verb: string, payload?: ActionCardFields) => Promise<ActionCardResult | undefined>

/** Props of the frame's folded text. */
export interface FoldedTextProps {
  readonly text: string
  readonly expandLabel: string
  readonly collapseLabel: string
}

/** The frame's width-weighted text fold. */
export type FoldedComponent = ComponentType<FoldedTextProps>

/** Everything a kind's body receives from the shared card frame. */
export interface CardBodyProps {
  /** The card as admitted; the body validates `details` with its own guard. */
  readonly proposal: ActionCardProposal
  /** Latest recorded card decision; undefined while the card is unstarted. */
  readonly decision: ActionCardDecision | undefined
  readonly sessionId: string
  /** Title and folded brief rendered by the frame; the body places them in its layout. */
  readonly summary: ReactNode
  /** The frame's title, folded brief and Not now, shown when the body rejects `details`. */
  readonly fallback: ReactNode
  /** The frame's width-weighted text fold. */
  readonly Folded: FoldedComponent
  /** Send one user action for this card. */
  readonly act: CardAct
  /** Translate the body's own locale namespace. */
  readonly t: AssistantTranslate
}

/**
 * Session projection reader supplied by the session scope.
 *
 * This package only consumes the `actionCards` projection, so the reader is
 * narrowed to it: the generic official hook is still assignable, while the
 * bodies and their tests need no type argument or assertion.
 */
export interface UseProjectionLike {
  /**
   * Read the `actionCards` projection.
   * @param key - projection key.
   * @returns the current value, or undefined while the capability is absent.
   */
  (key: string): ActionCardView | undefined
}

/** Props of the Session-header status bar. */
export interface StatusBarProps {
  readonly sessionId: string
  readonly useProjection: UseProjectionLike
  readonly t: AssistantTranslate
  /** Open the task-detail right-Sidebar tab. */
  readonly onOpen: () => void
}

/** Props of the task-detail right-Sidebar body. */
export interface TaskTabProps {
  readonly sessionId: string
  readonly useProjection: UseProjectionLike
  readonly t: AssistantTranslate
}

/** Props of the task-detail right-Sidebar chip title. */
export interface TaskTabTitleProps {
  readonly t: AssistantTranslate
}

/** Slot registry face used by `apply`. */
export interface SlotsFace {
  inject(name: string, create: () => () => void): unknown
  register(options: Readonly<Record<string, unknown>>, component: unknown): () => void
}

/** Locale face used by `apply`. */
export interface LocaleFace {
  register(
    namespace: string,
    dictionaries: Readonly<Record<'zh' | 'en', Readonly<Record<string, string>>>>,
  ): () => void
  bind(namespace: string): AssistantTranslate
}

/** Page registry face used by `apply`. */
export interface PortalNavFace {
  register(page: PortalPageDescriptor): () => void
}

/** One registered right-Sidebar tab type. */
export interface SidebarRightTabDefinitionLike {
  readonly id: string
  readonly kind: string
  readonly priority?: 'extension' | 'builtin' | 'fallback'
  title(): string
}

/** Right-Sidebar tab-type registry face used by `apply`. */
export interface SidebarRightTabsFace {
  register(definition: SidebarRightTabDefinitionLike): () => void
}

/** Right-Sidebar navigation face used by `apply`. */
export interface SidebarRightFace {
  openTab(kind: string): void
}

/** Card-body registry face used by `apply`. */
export interface ActionCardsFace {
  register(descriptor: {
    readonly action: string
    readonly locale: string
    readonly Body: ComponentType<CardBodyProps>
  }): () => void
}

/** The live Client context narrowed to the services this package consumes. */
export interface AssistantHost {
  readonly slots: SlotsFace
  readonly locale: LocaleFace
  readonly portalNav: PortalNavFace
  readonly sidebarRightTabs: SidebarRightTabsFace
  readonly sidebarRight: SidebarRightFace
  readonly actionCards: ActionCardsFace
}
