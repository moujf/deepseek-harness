import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import {
  PORTAL_EXPORT_CONFIRM,
  PORTAL_RECEIPT,
  PORTAL_RESULT_CONFIRM,
  PORTAL_TASK_PLAN,
  PortalExportCard,
  PortalReceiptCard,
  PortalResultCard,
  PortalTaskPlanCard,
  StatusBar,
  TaskTab,
  zh,
} from '../src/client/index.ts'
import type {
  ActionCardDecision,
  ActionCardFields,
  ActionCardProposal,
  ActionCardResult,
  ActionCardView,
  AssistantTranslate,
  CardBodyProps,
  FoldedComponent,
  UseProjectionLike,
} from '../src/client/index.ts'

const t: AssistantTranslate = key => zh[key]

afterEach(() => { cleanup() })

function projection(value: ActionCardView | undefined): UseProjectionLike {
  return () => value
}

function makeView(
  proposals: readonly ActionCardProposal[],
  decisions: readonly ActionCardDecision[] = [],
): ActionCardView {
  return {
    proposals: Object.fromEntries(proposals.map(proposal => [proposal.cardId, proposal])),
    decisions: Object.fromEntries(decisions.map(decision => [decision.cardId, decision])),
  }
}

function proposal(action: string, details: ActionCardFields, overrides: Partial<ActionCardProposal> = {}): ActionCardProposal {
  return {
    cardId: 'card-1', turn: 1, action, title: '巡检计划', brief: '请确认', details, ...overrides,
  }
}

const PLAN_DETAILS: ActionCardFields = {
  title: '设备巡检',
  summary: '检查三台边缘设备',
  steps: [{ id: 's1', label: '登录设备', status: 'pending' }],
  environment: { kind: 'edge', label: '边缘节点 A' },
}

const RESULT_DETAILS: ActionCardFields = {
  title: '巡检报告',
  summary: '报告已生成',
  artifacts: [{ name: 'report.docx', kind: 'document' }],
}

const EXPORT_DETAILS: ActionCardFields = {
  targets: ['edge', 'cloud'],
  summary: '导出到边缘与云端',
  metrics: { files: 2 },
}

const RECEIPT_DETAILS: ActionCardFields = {
  taskId: 'task-1',
  result: 'succeeded',
  summary: '巡检完成',
  completedAt: '2026-12-04T08:00:00Z',
}

const Folded: FoldedComponent = ({ text }) => <span>{text}</span>

function settled(cardId: string, action: string, phase: string): Promise<ActionCardResult> {
  return Promise.resolve({ status: 'settled', decision: { cardId, action, phase } })
}

function cardProps(
  card: ActionCardProposal,
  overrides: Partial<CardBodyProps> = {},
): CardBodyProps {
  return {
    proposal: card,
    decision: undefined,
    sessionId: 'session-1',
    summary: <strong>{card.title}</strong>,
    fallback: <em>无法解析卡片</em>,
    Folded,
    act: vi.fn(() => settled(card.cardId, card.action, 'accepted')),
    t,
    ...overrides,
  }
}

describe('status bar', () => {
  it('counts pending, done and failed cards from the projection', () => {
    const view = makeView(
      [
        proposal(PORTAL_TASK_PLAN, PLAN_DETAILS, { cardId: 'p1' }),
        proposal(PORTAL_TASK_PLAN, PLAN_DETAILS, { cardId: 'p2' }),
        proposal(PORTAL_TASK_PLAN, PLAN_DETAILS, { cardId: 'p3' }),
        proposal(PORTAL_TASK_PLAN, PLAN_DETAILS, { cardId: 'p4' }),
      ],
      [
        { cardId: 'p2', action: PORTAL_TASK_PLAN, phase: 'accepted' },
        { cardId: 'p3', action: PORTAL_TASK_PLAN, phase: 'rejected' },
        // approved is neither done nor failed by the agreed counting rules.
        { cardId: 'p4', action: PORTAL_TASK_PLAN, phase: 'approved' },
      ],
    )
    const onOpen = vi.fn()
    render(<StatusBar sessionId="s1" useProjection={projection(view)} t={t} onOpen={onOpen} />)
    expect(screen.getByRole('button', { name: '任务状态' }).textContent).toContain('待确认 1')
    expect(screen.getByRole('button', { name: '任务状态' }).textContent).toContain('已完成 1')
    expect(screen.getByRole('button', { name: '任务状态' }).textContent).toContain('失败 1')
    fireEvent.click(screen.getByRole('button', { name: '任务状态' }))
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('renders nothing when the projection is absent or empty', () => {
    const { container } = render(
      <StatusBar sessionId="s1" useProjection={projection(undefined)} t={t} onOpen={vi.fn()} />,
    )
    expect(container.textContent).toBe('')
  })
})

describe('task detail pane', () => {
  it('renders the plan, its step statuses and the receipt', () => {
    const view = makeView([
      proposal(PORTAL_TASK_PLAN, PLAN_DETAILS, { cardId: 'plan-1', title: '巡检任务' }),
      proposal(PORTAL_RECEIPT, RECEIPT_DETAILS, { cardId: 'receipt-1', title: '巡检回执' }),
    ])
    render(<TaskTab sessionId="session-1" useProjection={projection(view)} t={t} />)
    expect(screen.getByText('设备巡检')).toBeDefined()
    expect(screen.getByText('登录设备')).toBeDefined()
    expect(screen.getByText('待执行')).toBeDefined()
    expect(screen.getByText('巡检完成')).toBeDefined()
    expect(screen.getByText(/task-1/u)).toBeDefined()
    expect(screen.getByText('巡检回执')).toBeDefined()
  })

  it('shows the empty state without cards', () => {
    render(<TaskTab sessionId="session-1" useProjection={projection(undefined)} t={t} />)
    expect(screen.getByText('当前会话暂无任务')).toBeDefined()
  })
})

describe('card bodies', () => {
  it('renders the plan and sends approve', async () => {
    const card = proposal(PORTAL_TASK_PLAN, PLAN_DETAILS)
    const act = vi.fn(() => settled(card.cardId, card.action, 'approved'))
    render(<PortalTaskPlanCard {...cardProps(card, { act })} />)
    expect(screen.getByText('设备巡检')).toBeDefined()
    expect(screen.getByText('检查三台边缘设备')).toBeDefined()
    expect(screen.getByText('登录设备')).toBeDefined()
    expect(screen.getByText(/边缘节点 A/u)).toBeDefined()
    fireEvent.click(screen.getByText('确认执行'))
    await waitFor(() => { expect(act).toHaveBeenCalledWith('approve') })
  })

  it('replaces the plan buttons with the recorded outcome', () => {
    const card = proposal(PORTAL_TASK_PLAN, PLAN_DETAILS)
    render(<PortalTaskPlanCard {...cardProps(card, {
      decision: { cardId: card.cardId, action: card.action, phase: 'approved' },
    })} />)
    expect(screen.queryByText('确认执行')).toBeNull()
    expect(screen.queryByText('取消')).toBeNull()
    expect(screen.getByText('已确认执行')).toBeDefined()
  })

  it('renders the result and sends accept', async () => {
    const card = proposal(PORTAL_RESULT_CONFIRM, RESULT_DETAILS, { title: '成果确认' })
    const act = vi.fn(() => settled(card.cardId, card.action, 'accepted'))
    render(<PortalResultCard {...cardProps(card, { act })} />)
    expect(screen.getByText('报告已生成')).toBeDefined()
    expect(screen.getByText('document · report.docx')).toBeDefined()
    fireEvent.click(screen.getByText('接受成果'))
    await waitFor(() => { expect(act).toHaveBeenCalledWith('accept') })
  })

  it('renders the export and sends export', async () => {
    const card = proposal(PORTAL_EXPORT_CONFIRM, EXPORT_DETAILS, { title: '导出确认' })
    const act = vi.fn(() => settled(card.cardId, card.action, 'exported'))
    render(<PortalExportCard {...cardProps(card, { act })} />)
    expect(screen.getByText('导出到边缘与云端')).toBeDefined()
    expect(screen.getByText(/边缘端 \/ 云端/u)).toBeDefined()
    expect(screen.getByText(/files=2/u)).toBeDefined()
    fireEvent.click(screen.getByText('确认导出'))
    await waitFor(() => { expect(act).toHaveBeenCalledWith('export') })
  })

  it('renders the receipt and offers only dismiss', async () => {
    const card = proposal(PORTAL_RECEIPT, RECEIPT_DETAILS, { title: '任务回执' })
    const act = vi.fn(() => settled(card.cardId, card.action, 'dismissed'))
    render(<PortalReceiptCard {...cardProps(card, { act })} />)
    expect(screen.getByText('巡检完成')).toBeDefined()
    expect(screen.getByText(/task-1/u)).toBeDefined()
    expect(screen.getByText(/结果: 成功/u)).toBeDefined()
    expect(screen.queryByText('确认执行')).toBeNull()
    fireEvent.click(screen.getByText('暂不需要'))
    await waitFor(() => { expect(act).toHaveBeenCalledWith('dismiss') })
  })

  it('renders the frame fallback for malformed details and sends nothing', () => {
    const card = proposal(PORTAL_TASK_PLAN, { steps: 'nope' })
    const act = vi.fn(() => settled(card.cardId, card.action, 'approved'))
    const { container } = render(<PortalTaskPlanCard {...cardProps(card, { act })} />)
    expect(container.textContent).toContain('无法解析卡片')
    expect(screen.queryByText('确认执行')).toBeNull()
    expect(act).not.toHaveBeenCalled()
  })

  it('renders every body fallback for malformed kind details', () => {
    const cases: Array<[string, ReactNode]> = [
      [PORTAL_RESULT_CONFIRM, <PortalResultCard {...cardProps(proposal(PORTAL_RESULT_CONFIRM, {}))} />],
      [PORTAL_EXPORT_CONFIRM, <PortalExportCard {...cardProps(proposal(PORTAL_EXPORT_CONFIRM, {}))} />],
      [PORTAL_RECEIPT, <PortalReceiptCard {...cardProps(proposal(PORTAL_RECEIPT, {}))} />],
    ]
    for (const [, element] of cases) {
      const { unmount, container } = render(element)
      expect(container.textContent).toContain('无法解析卡片')
      unmount()
    }
  })
})
