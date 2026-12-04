import { describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import {
  PORTAL_CARD_SKILL_CONTENT,
  PORTAL_CARD_SKILL_DESCRIPTION,
  PORTAL_EXPORT_CONFIRM,
  PORTAL_RECEIPT,
  PORTAL_RESULT_CONFIRM,
  PORTAL_TASK_PLAN,
  apply,
  createPortalCardKinds,
  inject,
  portalCardSkillCandidate,
} from '../src/index.ts'
import type {
  ActionCardDecision, ActionCardFields, ActionCardProposal, ActionCardResult, PortalCardKind,
  PortalSkillCandidate, PortalSkillControl, PortalSkillDefinition, PortalSkillLookupOptions,
  PortalSkillProvider,
} from '../src/index.ts'

/** Minimal in-memory stand-in for the official action-card kind registry. */
class FakeCards {
  readonly kinds = new Map<string, PortalCardKind>()
  readonly decisions: ActionCardDecision[] = []

  register(kind: PortalCardKind): () => void {
    if (this.kinds.has(kind.action)) throw new Error(`action-cards: action "${kind.action}" is already registered`)
    this.kinds.set(kind.action, kind)
    return () => { this.kinds.delete(kind.action) }
  }

  record(_agent: unknown, decision: ActionCardDecision): void {
    this.decisions.push(decision)
  }
}

/** Build one proposal object for direct kind calls. */
function card(kind: PortalCardKind, details: ActionCardFields, cardId = 'card-1'): ActionCardProposal {
  return { cardId, turn: 1, action: kind.action, title: 'title', brief: 'brief', details }
}

const PLAN_DETAILS: ActionCardFields = {
  title: '设备巡检',
  summary: '检查三台边缘设备',
  steps: [
    { id: 's1', label: '登录设备', status: 'pending' },
    { id: 's2', label: '读取指标', detail: '采集 CPU 与内存', status: 'running' },
  ],
  environment: { kind: 'edge', label: '边缘节点 A' },
}

const RESULT_DETAILS: ActionCardFields = {
  title: '巡检报告',
  summary: '报告已生成',
  taskId: 'task-1',
  artifacts: [{ name: 'report.docx', kind: 'document', ref: 'file://report.docx' }],
}

const EXPORT_DETAILS: ActionCardFields = {
  targets: ['edge', 'cloud'],
  summary: '导出到边缘与云端',
  metrics: { files: 2, bytes: 4096 },
}

const RECEIPT_DETAILS: ActionCardFields = {
  taskId: 'task-1',
  result: 'succeeded',
  summary: '巡检完成',
  completedAt: '2026-12-04T08:00:00Z',
}

/** The official service checks details and verbs before delegating to the kind. */
async function officialAct(
  registry: FakeCards,
  proposal: ActionCardProposal,
  verb: string,
  payload?: ActionCardFields,
): Promise<ActionCardResult> {
  const kind = registry.kinds.get(proposal.action)
  if (kind === undefined) return { status: 'refused', reason: 'unknown' }
  // The official service records dismissal even when the kind's details do not validate.
  if (verb === 'dismiss') {
    const decision: ActionCardDecision = { cardId: proposal.cardId, action: proposal.action, phase: 'dismissed' }
    registry.record(undefined, decision)
    return { status: 'settled', decision }
  }
  if (!kind.details.safeParse(proposal.details).success) return { status: 'refused', reason: 'unavailable' }
  if (!Object.hasOwn(kind.verbs, verb)) return { status: 'refused', reason: 'unavailable' }
  return kind.act(undefined, proposal, verb, payload)
}

/** Fake Cordis context with only the services `apply` touches. */
function fakeContext(): {
  ctx: Context
  cards: FakeCards
  providers: Array<(control: PortalSkillControl) => PortalSkillProvider>
  disposers: Array<() => void>
} {
  const cards = new FakeCards()
  const providers: Array<(control: PortalSkillControl) => PortalSkillProvider> = []
  const disposers: Array<() => void> = []
  const ctx = {
    effect(factory: () => unknown): unknown {
      const dispose = factory()
      if (typeof dispose === 'function') disposers.push(dispose as () => void)
      return dispose
    },
    actionCards: {
      register: (kind: PortalCardKind) => cards.register(kind),
      record: (agent: unknown, decision: ActionCardDecision) => { cards.record(agent, decision) },
      skillProvider(
        candidate: PortalSkillCandidate,
        get: (
          next: PortalSkillCandidate,
          options: PortalSkillLookupOptions,
        ) => Promise<PortalSkillDefinition | undefined>,
      ): (control: PortalSkillControl) => PortalSkillProvider {
        return (_control: PortalSkillControl): PortalSkillProvider => ({
          name: candidate.provider,
          list: () => Promise.resolve([candidate]),
          get: (next, options) => get(next, options),
        })
      },
    },
    skills: {
      registerProvider(create: (control: PortalSkillControl) => PortalSkillProvider): () => void {
        providers.push(create)
        return () => {}
      },
    },
  } as unknown as Context
  return { ctx, cards, providers, disposers }
}

describe('portal card kinds', () => {
  it('registers exactly the four P0 actions and refuses a duplicate', () => {
    expect(inject).toEqual(['actionCards', 'skills'])
    const { cards } = fakeContext()
    const kinds = createPortalCardKinds(cards)
    expect(kinds.map(kind => kind.action)).toEqual([
      PORTAL_TASK_PLAN, PORTAL_RESULT_CONFIRM, PORTAL_EXPORT_CONFIRM, PORTAL_RECEIPT,
    ])
    for (const kind of kinds) cards.register(kind)
    expect(() => { cards.register(kinds[0] as PortalCardKind) }).toThrow(/already registered/)
  })

  it('settles task-plan approve and cancel with their recorded phases', async () => {
    const { cards } = fakeContext()
    for (const kind of createPortalCardKinds(cards)) cards.register(kind)
    const plan = cards.kinds.get(PORTAL_TASK_PLAN) as PortalCardKind
    const approved = await officialAct(cards, card(plan, PLAN_DETAILS), 'approve')
    expect(approved).toEqual({
      status: 'settled',
      decision: { cardId: 'card-1', action: PORTAL_TASK_PLAN, phase: 'approved' },
    })
    const cancelled = await officialAct(cards, card(plan, PLAN_DETAILS, 'card-2'), 'cancel')
    expect(cancelled).toEqual({
      status: 'settled',
      decision: { cardId: 'card-2', action: PORTAL_TASK_PLAN, phase: 'cancelled' },
    })
    expect(cards.decisions).toHaveLength(2)
  })

  it('settles result accept and reject', async () => {
    const { cards } = fakeContext()
    for (const kind of createPortalCardKinds(cards)) cards.register(kind)
    const result = cards.kinds.get(PORTAL_RESULT_CONFIRM) as PortalCardKind
    const accepted = await officialAct(cards, card(result, RESULT_DETAILS), 'accept')
    expect(accepted.status === 'settled' && accepted.decision.phase).toBe('accepted')
    const rejected = await officialAct(cards, card(result, RESULT_DETAILS, 'card-2'), 'reject')
    expect(rejected.status === 'settled' && rejected.decision.phase).toBe('rejected')
  })

  it('marks export global and records only intent', async () => {
    const { cards } = fakeContext()
    for (const kind of createPortalCardKinds(cards)) cards.register(kind)
    const exported = cards.kinds.get(PORTAL_EXPORT_CONFIRM) as PortalCardKind
    expect(exported.verbs.export).toEqual({ writes: true, global: true })
    const settled = await officialAct(cards, card(exported, EXPORT_DETAILS), 'export')
    expect(settled.status === 'settled' && settled.decision.phase).toBe('exported')
    const cancelled = await officialAct(cards, card(exported, EXPORT_DETAILS, 'card-2'), 'cancel')
    expect(cancelled.status === 'settled' && cancelled.decision.phase).toBe('cancelled')
  })

  it('offers no receipt verb and refuses anything but dismiss', async () => {
    const { cards } = fakeContext()
    for (const kind of createPortalCardKinds(cards)) cards.register(kind)
    const receipt = cards.kinds.get(PORTAL_RECEIPT) as PortalCardKind
    expect(receipt.verbs).toEqual({})
    for (const verb of ['approve', 'accept', 'export', 'cancel']) {
      await expect(officialAct(cards, card(receipt, RECEIPT_DETAILS), verb)).resolves.toEqual({
        status: 'refused', reason: 'unavailable',
      })
    }
    await expect(officialAct(cards, card(receipt, RECEIPT_DETAILS), 'dismiss')).resolves.toMatchObject({
      status: 'settled',
      decision: { phase: 'dismissed' },
    })
    expect(cards.decisions).toHaveLength(1)
  })

  it('rejects malformed details before the kind runs, leaving only dismiss', async () => {
    const { cards } = fakeContext()
    for (const kind of createPortalCardKinds(cards)) cards.register(kind)
    const plan = cards.kinds.get(PORTAL_TASK_PLAN) as PortalCardKind
    expect(plan.details.safeParse({ title: '', steps: [] }).success).toBe(false)
    await expect(officialAct(cards, card(plan, { title: '', steps: [] }), 'approve')).resolves.toEqual({
      status: 'refused', reason: 'unavailable',
    })
    expect(cards.decisions).toHaveLength(0)
    await expect(officialAct(cards, card(plan, { title: '', steps: [] }), 'dismiss')).resolves.toMatchObject({
      status: 'settled',
      decision: { phase: 'dismissed' },
    })
  })

  it('refuses a payload the browser invented and records nothing', async () => {
    const { cards } = fakeContext()
    for (const kind of createPortalCardKinds(cards)) cards.register(kind)
    const plan = cards.kinds.get(PORTAL_TASK_PLAN) as PortalCardKind
    await expect(plan.act(undefined, card(plan, PLAN_DETAILS), 'approve', { extra: true })).resolves.toEqual({
      status: 'refused', reason: 'invalid-payload',
    })
    expect(cards.decisions).toHaveLength(0)
    await expect(plan.act(undefined, card(plan, PLAN_DETAILS), 'approve', undefined)).resolves.toMatchObject({
      status: 'settled',
    })
  })
})

describe('portal card apply', () => {
  it('registers every kind and the skill provider inside effects', async () => {
    const { ctx, cards, providers, disposers } = fakeContext()
    apply(ctx)
    expect([...cards.kinds.keys()]).toEqual([
      PORTAL_TASK_PLAN, PORTAL_RESULT_CONFIRM, PORTAL_EXPORT_CONFIRM, PORTAL_RECEIPT,
    ])
    expect(providers).toHaveLength(1)
    const factory = providers[0]
    if (factory === undefined) throw new Error('skill provider was not registered')
    const provider = factory({
      signal: new AbortController().signal,
      invalidate: () => {},
    })
    expect(provider.name).toBe('portal-task-cards')
    await expect(provider.list({})).resolves.toEqual([portalCardSkillCandidate])
    const loaded = await provider.get(portalCardSkillCandidate, {})
    if (loaded === undefined) throw new Error('skill definition was not loaded')
    expect(loaded.name).toBe('portal-task-cards')
    expect(loaded.invocation).toEqual({ modelInvocable: true, userInvocable: false })
    expect(PORTAL_CARD_SKILL_DESCRIPTION).toContain('action card')
    for (const action of [PORTAL_TASK_PLAN, PORTAL_RESULT_CONFIRM, PORTAL_EXPORT_CONFIRM, PORTAL_RECEIPT]) {
      expect(PORTAL_CARD_SKILL_CONTENT).toContain(action)
    }
    expect(disposers).toHaveLength(5)
  })

  it('removes every registration when the owning fiber disposes', () => {
    const { ctx, cards, disposers } = fakeContext()
    apply(ctx)
    for (const dispose of disposers) dispose()
    expect(cards.kinds.size).toBe(0)
  })
})
