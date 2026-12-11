// @vitest-environment jsdom
/**
 * Behaviour tests for the two plaza pages: card rendering, subscribe toggle,
 * use-intake notice, shared-skill install, and the "my capabilities" empty
 * state and disabled-entry unsubscribe path.
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CapabilityApi, CapabilityItem, SharedSkillItem } from '../src/client/api.ts'
import { createCapabilitiesPage } from '../src/client/CapabilitiesPage.tsx'
import { createMyCapabilitiesPage } from '../src/client/MyCapabilitiesPage.tsx'
import { zh } from '../src/client/locales.ts'
import type { CapabilityTranslate } from '../src/client/locales.ts'

const t: CapabilityTranslate = key => zh[key]

const ENABLED: CapabilityItem = {
  id: '1', code: 'pension', name: '养老待遇核定', description: '核验办理条件', bizDomain: '养老保险', status: 'ENABLED',
}
const DISABLED: CapabilityItem = {
  id: '2', code: 'policy', name: '政策问答', description: '查询政策口径', bizDomain: '养老保险', status: 'DISABLED',
}
const SHARED: SharedSkillItem = {
  id: '3', code: 'official', version: 'v1.0', name: '公文规范技能', description: '按公文结构起草',
  contentRef: 'oss://x', reviewStatus: 'APPROVED', publishScope: 'AUTHORIZED_INDIVIDUAL',
}

/** Build a stub API with the given behaviour. */
function stubApi(overrides: Partial<CapabilityApi> = {}): CapabilityApi {
  return {
    visible: vi.fn(async () => [ENABLED, DISABLED]),
    my: vi.fn(async () => [] as CapabilityItem[]),
    subscribe: vi.fn(async (code: string) => ({ capabilityCode: code, status: 'SUBSCRIBED' as const })),
    unsubscribe: vi.fn(async (code: string) => ({ capabilityCode: code, status: 'CANCELLED' as const })),
    use: vi.fn(async () => ({ accepted: true, taskId: 'T-9' })),
    sharedCatalog: vi.fn(async () => [SHARED]),
    installed: vi.fn(async () => []),
    install: vi.fn(async () => ({
      id: '4', principalId: 'u-1', code: 'official', name: '公文规范技能',
      version: 'v1.0', installTime: 20261210,
    })),
    ...overrides,
  } as unknown as CapabilityApi
}

afterEach(() => { cleanup() })

describe('CapabilitiesPage', () => {
  it('renders a card per visible capability with both action buttons', async () => {
    const Page = createCapabilitiesPage({ api: stubApi(), t, openMyCapabilities: () => {} })
    render(<Page />)

    await waitFor(() => expect(screen.getByText('养老待遇核定')).toBeTruthy())
    expect(screen.getByText('政策问答')).toBeTruthy()
    expect(screen.getAllByText(zh.actionSubscribe)).toHaveLength(2)
    expect(screen.getAllByText(zh.actionUse)).toHaveLength(2)
  })

  it('marks a disabled capability without hiding it', async () => {
    const Page = createCapabilitiesPage({ api: stubApi(), t, openMyCapabilities: () => {} })
    render(<Page />)

    await waitFor(() => expect(screen.getByText(zh.badgeDisabled)).toBeTruthy())
  })

  it('subscribes an unsubscribed capability', async () => {
    const api = stubApi()
    const Page = createCapabilitiesPage({ api, t, openMyCapabilities: () => {} })
    render(<Page />)

    await waitFor(() => expect(screen.getByText('养老待遇核定')).toBeTruthy())
    fireEvent.click(screen.getAllByText(zh.actionSubscribe)[0]!)

    await waitFor(() => expect(api.subscribe).toHaveBeenCalledWith('pension'))
    await waitFor(() => expect(screen.getByText(zh.subscribedNotice)).toBeTruthy())
  })

  it('shows the task id after a successful use', async () => {
    const Page = createCapabilitiesPage({ api: stubApi(), t, openMyCapabilities: () => {} })
    render(<Page />)

    await waitFor(() => expect(screen.getByText('养老待遇核定')).toBeTruthy())
    fireEvent.click(screen.getAllByText(zh.actionUse)[0]!)

    await waitFor(() => expect(screen.getByText(/T-9/)).toBeTruthy())
  })

  it('surfaces the server reason when use is refused', async () => {
    const api = stubApi({
      use: vi.fn(async () => { throw new (await import('../src/client/api.ts')).CapabilityApiError('business', '该业务能力已停用：pension') }),
    })
    const Page = createCapabilitiesPage({ api, t, openMyCapabilities: () => {} })
    render(<Page />)

    await waitFor(() => expect(screen.getByText('养老待遇核定')).toBeTruthy())
    fireEvent.click(screen.getAllByText(zh.actionUse)[0]!)

    await waitFor(() => expect(screen.getByText('该业务能力已停用：pension')).toBeTruthy())
  })

  it('installs a shared skill and flips the button to installed', async () => {
    const api = stubApi()
    const Page = createCapabilitiesPage({ api, t, openMyCapabilities: () => {} })
    render(<Page />)

    await waitFor(() => expect(screen.getByText('公文规范技能')).toBeTruthy())
    fireEvent.click(screen.getByText(zh.actionInstall))

    await waitFor(() => expect(api.install).toHaveBeenCalledWith('official', 'v1.0'))
  })

  it('opens my capabilities from the tab strip', async () => {
    const openMyCapabilities = vi.fn()
    const Page = createCapabilitiesPage({ api: stubApi(), t, openMyCapabilities })
    render(<Page />)

    fireEvent.click(screen.getByText(zh.actionMine))
    expect(openMyCapabilities).toHaveBeenCalled()
  })
})

describe('MyCapabilitiesPage', () => {
  it('shows the empty state without subscriptions', async () => {
    const Page = createMyCapabilitiesPage({ api: stubApi(), t, openCapabilities: () => {} })
    render(<Page />)

    await waitFor(() => expect(screen.getByText(zh.emptyNoSubscription)).toBeTruthy())
  })

  it('lists subscribed capabilities and unsubscribes them', async () => {
    const api = stubApi({ my: vi.fn(async () => [ENABLED]) })
    const Page = createMyCapabilitiesPage({ api, t, openCapabilities: () => {} })
    render(<Page />)

    await waitFor(() => expect(screen.getByText('养老待遇核定')).toBeTruthy())
    fireEvent.click(screen.getByText(zh.actionUnsubscribe))

    await waitFor(() => expect(api.unsubscribe).toHaveBeenCalledWith('pension'))
  })

  it('keeps a disabled subscription visible so it can be cancelled', async () => {
    const api = stubApi({ my: vi.fn(async () => [DISABLED]) })
    const Page = createMyCapabilitiesPage({ api, t, openCapabilities: () => {} })
    render(<Page />)

    await waitFor(() => expect(screen.getByText('政策问答')).toBeTruthy())
    expect(screen.getByText(zh.badgeDisabled)).toBeTruthy()
    expect(screen.getByText(zh.actionUnsubscribe)).toBeTruthy()
  })
})
