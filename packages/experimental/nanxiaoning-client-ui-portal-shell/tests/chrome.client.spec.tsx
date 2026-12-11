// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuthPrincipal, PortalPageDescriptor } from '@nanxiaoning/dsh-portal-contract/types'
import { createHomePage, createPendingPage, createTasksPage, createWorkPage } from '../src/client/demo-pages.tsx'
import { createPortalNav } from '../src/client/nav.ts'
import { createPortalNavSource } from '../src/client/nav-source.ts'
import { createPortalFrame } from '../src/client/PortalFrame.tsx'
import type { PortalFrameProps } from '../src/client/PortalFrame.tsx'
import { PortalSidebar } from '../src/client/PortalSidebar.tsx'
import type { PortalPageInjection } from '../src/client/shell.ts'
import { WorkTable } from '../src/client/tables.tsx'
import { zh } from '../src/client/locales.ts'
import type { PortalTranslate } from '../src/client/locales.ts'
import { createAuth, createLayout, page, principal } from './fakes.client.ts'

afterEach(cleanup)

const t: PortalTranslate = (key, params) =>
  Object.entries(params ?? {}).reduce(
    (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
    zh[key],
  )

const labelOf = (descriptor: PortalPageDescriptor): string => descriptor.labelKey

/**
 * Build the props the shell injects into a page component.
 * @param pageId - page id.
 * @param caller - signed-in principal, or undefined while anonymous.
 * @param navigate - navigation spy.
 * @returns the page injection.
 */
function injection(
  pageId: string,
  caller: AuthPrincipal | undefined,
  navigate: (path: string) => void = vi.fn(),
): PortalPageInjection {
  return { page: page({ id: pageId, path: `/${pageId}` }), principal: caller, params: {}, navigate }
}

describe('work table', () => {
  it('renders the empty state without business objects', () => {
    const view = render(<WorkTable
      objects={[]}
      tasks={[]}
      selected={new Set()}
      t={t}
      onToggle={() => {}}
      onAssist={() => {}}
    />)

    expect(view.getByText(zh.emptyRecords)).toBeTruthy()
    expect(view.getByText(zh.selectedCount.replace('{count}', '0'))).toBeTruthy()
  })
})

describe('home page', () => {
  it('renders the role overview and routes every entry', () => {
    const navigate = vi.fn<(path: string) => void>()
    const Home = createHomePage({ t })
    const view = render(<Home {...injection('home', principal([], ['clerk']), navigate)} />)

    expect(view.getByRole('heading', { level: 1 }).textContent).toContain('经办人员工作总览')
    expect(view.getByText('24')).toBeTruthy()
    expect(view.getByText(zh.pageFooter)).toBeTruthy()
    expect(view.getByText('养老待遇核定')).toBeTruthy()
    expect(view.getAllByText(zh.notCreated)).toHaveLength(2)

    fireEvent.click(view.getByRole('button', { name: zh.linkWorkbench }))
    fireEvent.click(view.getByRole('button', { name: zh.linkAllTasks }))
    fireEvent.click(view.getByRole('button', { name: zh.startSession }))
    fireEvent.click(view.getByRole('button', { name: zh.tileKnowledge }))

    expect(navigate.mock.calls.map(call => call[0])).toEqual(['/work', '/tasks', '/assistant', '/personal/knowledge'])
  })

  it('selects rows, creates assistance tasks, and skips objects that already have one', () => {
    const Home = createHomePage({ t })
    const view = render(<Home {...injection('home', principal([], ['clerk']))} />)
    const assists = view.getAllByRole('button', { name: zh.actionAssist })
    const checkbox = view.getByRole('checkbox', { name: zh.selectRow.replace('{name}', '城乡居民参保登记') })

    fireEvent.click(checkbox)
    expect(view.getByText(zh.selectedCount.replace('{count}', '1'))).toBeTruthy()
    fireEvent.click(checkbox)
    expect(view.getByText(zh.selectedCount.replace('{count}', '0'))).toBeTruthy()

    fireEvent.click(assists[1] as Element)
    expect(view.getByText('AI-JB-002')).toBeTruthy()
    expect(view.getAllByText(zh.notCreated)).toHaveLength(1)

    // The object now has a task, so assisting it again adds nothing.
    fireEvent.click(view.getAllByRole('button', { name: zh.actionAssist })[1] as Element)
    expect(view.getAllByText('AI-JB-002')).toHaveLength(1)

    // A batch over the selected rows adds nothing while nothing is selected.
    fireEvent.click(view.getByRole('button', { name: zh.batchAssist }))
    expect(view.getAllByText('AI-JB-002')).toHaveLength(1)
  })

  it('leaves the role untouched when every object already has a task', () => {
    const Home = createHomePage({ t })
    const view = render(<Home {...injection('home', principal([], ['review']))} />)

    fireEvent.click(view.getAllByRole('button', { name: zh.actionAssist })[0] as Element)

    expect(view.queryByText('AI-SH-001')).toBeNull()
  })
})

describe('work page', () => {
  it('renders the workbench and creates an assistance task', () => {
    const Work = createWorkPage({ t })
    const view = render(<Work {...injection('work', principal([], ['clerk']))} />)

    expect(view.getByRole('heading', { level: 1 }).textContent).toContain(zh.workTitle)
    expect(view.getByText('24')).toBeTruthy()
    expect(view.getAllByText(zh.notCreated)).toHaveLength(2)

    fireEvent.click(view.getAllByRole('button', { name: zh.actionAssist })[1] as Element)
    expect(view.getAllByText(zh.notCreated)).toHaveLength(1)

    // The first object already has a task, so assisting it adds nothing.
    fireEvent.click(view.getAllByRole('button', { name: zh.actionAssist })[0] as Element)
    expect(view.getAllByText(zh.notCreated)).toHaveLength(1)

    const checkbox = view.getAllByRole('checkbox')[0] as Element
    fireEvent.click(checkbox)
    expect(view.getByText(zh.selectedCount.replace('{count}', '1'))).toBeTruthy()
    fireEvent.click(checkbox)
    expect(view.getByText(zh.selectedCount.replace('{count}', '0'))).toBeTruthy()
  })

  it('renders the case-handler workbench while anonymous', () => {
    const Work = createWorkPage({ t })
    const view = render(<Work {...injection('work', undefined)} />)

    expect(view.getByRole('heading', { level: 1 }).textContent).toContain(zh.workTitle)
  })
})

describe('tasks page', () => {
  it('filters the task list by execution environment', () => {
    const Tasks = createTasksPage({ t })
    const view = render(<Tasks {...injection('tasks', principal([], ['clerk']))} />)

    expect(view.getByText('T-101')).toBeTruthy()
    expect(view.getByText('T-102')).toBeTruthy()
    // T-102 and T-103 serve no business object, so both rows show personal work.
    expect(view.getAllByText(zh.relatedPersonal)).toHaveLength(2)

    fireEvent.click(view.getByRole('button', { name: zh.tabLocal }))
    expect(view.queryByText('T-101')).toBeNull()
    expect(view.getByText('T-102')).toBeTruthy()

    fireEvent.click(view.getByRole('button', { name: zh.tabHybrid }))
    expect(view.getByText('T-103')).toBeTruthy()

    fireEvent.click(view.getByRole('button', { name: zh.tabAll }))
    expect(view.getByText('T-101')).toBeTruthy()
  })

  it('shows the empty state for an environment without tasks', () => {
    const Tasks = createTasksPage({ t })
    const view = render(<Tasks {...injection('tasks', principal([], ['review']))} />)

    fireEvent.click(view.getByRole('button', { name: zh.tabLocal }))

    expect(view.getByText(zh.emptyRecords)).toBeTruthy()
  })
})

describe('pending page', () => {
  it('renders the label and the unbuilt note without a body', () => {
    const Pending = createPendingPage({ t, labelOf })
    const view = render(<Pending {...injection('quick', principal([], ['it']))} />)

    expect(view.getByRole('heading', { level: 1 }).textContent).toContain('quick')
    expect(view.getByText(zh.pendingNote)).toBeTruthy()
  })
})

describe('portal frame', () => {
  const Body = (props: PortalFrameProps): ReactNode => <p data-portal-body>{props.page.id}</p>

  it('renders the topbar around the page component', () => {
    const Frame = createPortalFrame({ component: Body, t, labelOf })
    const view = render(<Frame {...injection('home', principal([], ['leader']))} />)

    expect(view.container.querySelector('[data-portal-frame="home"]')).not.toBeNull()
    expect(view.container.querySelector('[data-portal-body]')?.textContent).toBe('home')
    expect(view.getByText(zh.breadcrumbRoot)).toBeTruthy()
    expect(view.getByText(zh.localPill)).toBeTruthy()
    expect(view.getByText(zh.serverTag)).toBeTruthy()
    expect(view.getByText(zh.roleLeader)).toBeTruthy()
  })

  it('falls back to the case-handler role while anonymous', () => {
    const Frame = createPortalFrame({ component: Body, t, labelOf })
    const view = render(<Frame {...injection('home', undefined)} />)

    expect(view.getByText(zh.roleClerk)).toBeTruthy()
  })
})

describe('portal sidebar', () => {
  /**
   * Build a sidebar over a live navigation service.
   * @param caller - initial principal.
   * @returns the rendered view, the nav service, and the auth fake.
   */
  function renderSidebar(caller: AuthPrincipal | undefined) {
    const layout = createLayout()
    const fakeAuth = createAuth(caller)
    const nav = createPortalNav({ layout, auth: fakeAuth.auth })
    nav.register(page({ id: 'home', path: '/home', group: 'core', order: 1 }))
    nav.register(page({ id: 'personal', path: '/personal', group: 'personal', order: 10 }))
    nav.register(page({ id: 'quick', path: '/quick', group: 'public', order: 20 }))
    nav.register(page({ id: 'governance', path: '/governance', group: 'admin', order: 30 }))
    const source = createPortalNavSource(nav, fakeAuth.auth)
    const navigate = vi.fn()
    const onToggle = vi.fn()
    const onLogout = vi.fn()
    const view = render(<PortalSidebar
      collapsed={false}
      source={source}
      t={t}
      labelOf={labelOf}
      productName="南小宁"
      navigate={navigate}
      onToggle={onToggle}
      onLogout={onLogout}
    />)
    return { view, nav, fakeAuth, navigate, onToggle, onLogout }
  }

  it('renders the brand, role card, grouped navigation, and account card', () => {
    const { view, navigate, onToggle, onLogout } = renderSidebar(principal(['admin.view'], ['it']))

    expect(view.getByText('南小宁')).toBeTruthy()
    expect(view.getByText(zh.brandSubtitle)).toBeTruthy()
    expect(view.getByText(zh.roleIt)).toBeTruthy()
    expect(view.getByText(zh.groupCore)).toBeTruthy()
    expect(view.getByText(zh.groupPersonal)).toBeTruthy()
    expect(view.getByText(zh.groupPublic)).toBeTruthy()
    expect(view.getByText(zh.groupAdmin)).toBeTruthy()
    expect(view.container.querySelector('svg path')).not.toBeNull()
    expect(view.container.querySelector('[data-portal-account="测试用户"]')).not.toBeNull()

    fireEvent.click(view.container.querySelector('[data-portal-nav="quick"]') as Element)
    fireEvent.click(view.getByRole('button', { name: zh.fold }))
    fireEvent.click(view.container.querySelector('[data-portal-account]') as Element)

    expect(navigate).toHaveBeenCalledWith('/quick')
    expect(onToggle).toHaveBeenCalledTimes(1)
    expect(onLogout).toHaveBeenCalledTimes(1)
  })

  it('marks the open page and follows navigation and permission changes', () => {
    const { view, nav, fakeAuth } = renderSidebar(principal(['admin.view'], ['it']))

    act(() => {
      nav.open('home')
    })
    expect(view.container.querySelector('[data-portal-nav="home"]')?.getAttribute('aria-current')).toBe('page')
    expect(view.container.querySelector('[data-portal-nav="quick"]')?.getAttribute('aria-current')).toBeNull()

    act(() => {
      fakeAuth.setPrincipal(undefined)
    })
    expect(view.container.querySelector('[data-portal-nav="home"]')).toBeNull()
    expect(view.container.querySelector('[data-portal-account]')?.getAttribute('data-portal-account')).toBe(zh.anonymous)
  })

  it('offers the expand label while folded', () => {
    const layout = createLayout()
    const fakeAuth = createAuth(principal([], ['it']))
    const nav = createPortalNav({ layout, auth: fakeAuth.auth })
    nav.register(page({ id: 'home', path: '/home' }))
    const source = createPortalNavSource(nav, fakeAuth.auth)
    const view = render(<PortalSidebar
      collapsed
      source={source}
      t={t}
      labelOf={labelOf}
      productName="南小宁"
      navigate={() => {}}
      onToggle={() => {}}
      onLogout={() => {}}
    />)

    expect(view.container.querySelector('[data-folded="true"]')).not.toBeNull()
    expect(view.getByRole('button', { name: zh.expand })).toBeTruthy()
  })
})
