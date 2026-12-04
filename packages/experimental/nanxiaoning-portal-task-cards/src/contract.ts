/**
 * Structural Host faces consumed by the portal task-card plugin.
 *
 * These mirror the official `actionCards` and `skills` contracts without
 * importing their packages, so this experimental package's compiler face stays
 * narrow. `apply` narrows the live Cordis context once; every member below is
 * already satisfied by the official implementation.
 *
 * @module @nanxiaoning/dsh-portal-task-cards
 */

/** Kind-defined JSON fields of a proposal, decision or payload. */
export type ActionCardFields = Readonly<Record<string, unknown>>

/** Shared checks one user action of a kind requires before it runs. */
export interface ActionCardVerb {
  /** The connection must hold global Remote access. */
  readonly global?: true
  /** Refused while the Session sandbox mode is read-only. */
  readonly writes?: true
}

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
  /** Kind-defined fields the kind validates. */
  readonly details: ActionCardFields
}

/** Latest recorded decision of one card. */
export interface ActionCardDecision {
  readonly cardId: string
  readonly action: string
  readonly phase: string
  readonly data?: ActionCardFields | undefined
}

/** Result of one user action, with the official four-way outcome. */
export type ActionCardResult =
  | { readonly status: 'accepted' }
  | { readonly status: 'settled'; readonly decision: ActionCardDecision }
  | { readonly status: 'refused'; readonly reason: string }
  | { readonly status: 'unconfirmed'; readonly reason: string }

/** Detail validation shared by the kind and the official frame. */
export interface DetailsValidator {
  /**
   * Validate one card's details.
   * @param value - model-written fields.
   * @returns the parsed details or a failure marker.
   */
  safeParse(value: unknown): { readonly success: true; readonly data: unknown } | { readonly success: false }
}

/** Host half of one portal action kind. */
export interface PortalCardKind {
  /** Value of the card's `action` field. */
  readonly action: string
  /** Validates `details` before each user action. */
  readonly details: DetailsValidator
  /** User actions besides `dismiss`. */
  readonly verbs: Readonly<Record<string, ActionCardVerb>>
  /** Recorded phases that still offer the action. */
  readonly openPhases?: readonly string[]
  /**
   * Handle one user action after the shared checks passed.
   * @param agent - live root of the card's Session.
   * @param proposal - the admitted card.
   * @param verb - one of {@link verbs}.
   * @param payload - fields the user's client sent; the kind validates them.
   * @returns the action's result.
   */
  act(
    agent: unknown,
    proposal: ActionCardProposal,
    verb: string,
    payload: ActionCardFields | undefined,
  ): Promise<ActionCardResult>
}

/** Append one card decision to the owning Session. */
export interface PortalCardRecorder {
  record(agent: unknown, decision: ActionCardDecision): void
}

/** Invocation controls of one skill candidate. */
export interface PortalSkillInvocation {
  readonly modelInvocable: boolean
  readonly userInvocable: boolean
}

/** Catalog entry used by the skills registry to list and later load a skill. */
export interface PortalSkillCandidate {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly invocation: PortalSkillInvocation
  readonly source: string
  readonly provider: string
  readonly rank: number
  readonly locator: unknown
}

/** Complete parsed skill definition, including the instruction body. */
export interface PortalSkillDefinition extends Omit<PortalSkillCandidate, 'rank' | 'locator'> {
  readonly content: string
}

/** Caller context for provider work. */
export interface PortalSkillLookupOptions {
  readonly cwd?: string | undefined
  readonly signal?: AbortSignal | undefined
}

/** One registered source of skills. */
export interface PortalSkillProvider {
  readonly name: string
  list(options: PortalSkillLookupOptions): Promise<readonly PortalSkillCandidate[]>
  get(
    candidate: PortalSkillCandidate,
    options: PortalSkillLookupOptions,
  ): Promise<PortalSkillDefinition | undefined>
}

/** Lifecycle and invalidation capability borrowed by one provider. */
export interface PortalSkillControl {
  readonly signal: AbortSignal
  invalidate(): void
}

/** The official services this plugin consumes, narrowed structurally. */
export interface PortalCardHost {
  readonly actionCards: PortalCardRecorder & {
    /**
     * Register one action kind for the caller's lifetime.
     * @param kind - the kind's schema, verbs and handler.
     * @returns disposer removing the kind.
     * @throws when another kind already registered the same action.
     */
    register(kind: PortalCardKind): () => void
    /**
     * Build a kind's skill provider.
     * @param candidate - the skill's catalog entry.
     * @param get - loads the skill's definition.
     * @returns the factory the kind passes to `ctx.skills.registerProvider`.
     */
    skillProvider(
      candidate: PortalSkillCandidate,
      get: (
        candidate: PortalSkillCandidate,
        options: PortalSkillLookupOptions,
      ) => Promise<PortalSkillDefinition | undefined>,
    ): (control: PortalSkillControl) => PortalSkillProvider
  }
  readonly skills: {
    /**
     * Register one skill provider for the caller's lifetime.
     * @param create - provider factory receiving this registration's lifecycle.
     * @returns the registration disposer.
     */
    registerProvider(create: (control: PortalSkillControl) => PortalSkillProvider): () => void
  }
}
