import { describe, expect, it, vi } from 'vitest'
import { createPortalNav, panelIdOf } from '../src/client/nav.ts'
import { createAuth, createLayout, page, principal } from './fakes.client.ts'

const PERSONAL = ['personal.use'] as const
const ADMIN = ['personal.use', 'admin.view'] as const

describe('portalNav registration', () => {
  it('registers pages and removes them through the returned disposer', () => {
    const layout = createLayout()
    const { auth } = createAuth(principal(PERSONAL))
    const nav = createPortalNav({ layout, auth })
    const first = page({ id: 'one', path: '/one' })
    const off = nav.register(first)

    expect(nav.pages()).toEqual([first])
    expect(nav.allPages()).toEqual([first])

    off()
    off()
    expect(nav.pages()).toEqual([])
  })

  it('drops the current snapshot when the open page is removed', () => {
    const layout = createLayout()
    const { auth } = createAuth(principal(PERSONAL))
    const nav = createPortalNav({ layout, auth })
    const off = nav.register(page({ id: 'one', path: '/one' }))
    expect(nav.open('one')).toBe(true)

    off()

    expect(nav.current()).toBeUndefined()
  })

  it('refuses duplicate page ids', () => {
    const layout = createLayout()
    const { auth } = createAuth(principal(PERSONAL))
    const nav = createPortalNav({ layout, auth })
    nav.register(page({ id: 'one', path: '/one' }))

    expect(() => nav.register(page({ id: 'one', path: '/other' }))).toThrow('already registered')
  })

  it('sorts by order and keeps registration order for ties', () => {
    const layout = createLayout()
    const { auth } = createAuth(principal(PERSONAL))
    const nav = createPortalNav({ layout, auth })
    nav.register(page({ id: 'late', path: '/late', order: 20 }))
    nav.register(page({ id: 'first', path: '/first', order: 10 }))
    nav.register(page({ id: 'second', path: '/second', order: 10 }))

    expect(nav.pages().map(entry => entry.id)).toEqual(['first', 'second', 'late'])
  })
})

describe('portalNav permission filtering', () => {
  it('filters by page permission, the admin.view gate, and page roles', () => {
    const layout = createLayout()
    const fake = createAuth(principal(PERSONAL))
    const nav = createPortalNav({ layout, auth: fake.auth })
    nav.register(page({ id: 'personal', path: '/personal', permission: 'personal.use', order: 10 }))
    nav.register(page({ id: 'agents', path: '/agents', permission: 'agent.read', order: 20 }))
    nav.register(page({ id: 'admin-agents', path: '/admin/agents', group: 'admin', order: 30 }))
    nav.register(page({ id: 'governance', path: '/governance', group: 'admin', roles: ['it'], order: 40 }))

    expect(nav.pages().map(entry => entry.id)).toEqual(['personal'])

    fake.setPrincipal(principal([...PERSONAL, 'agent.read'], ['review']))
    expect(nav.pages().map(entry => entry.id)).toEqual(['personal', 'agents'])

    fake.setPrincipal(principal([...ADMIN, 'agent.read'], ['it']))
    expect(nav.pages().map(entry => entry.id)).toEqual(['personal', 'agents', 'admin-agents', 'governance'])

    fake.setPrincipal(principal([...ADMIN, 'agent.read'], ['clerk']))
    expect(nav.pages().map(entry => entry.id)).toEqual(['personal', 'agents', 'admin-agents'])
  })

  it('hides every page while anonymous', () => {
    const layout = createLayout()
    const fake = createAuth(undefined)
    const nav = createPortalNav({ layout, auth: fake.auth })
    nav.register(page({ id: 'public', path: '/public' }))

    expect(nav.pages()).toEqual([])
    expect(nav.open('public')).toBe(false)
  })
})

describe('portalNav open/current', () => {
  it('returns false for unknown and unauthorised pages without throwing', () => {
    const layout = createLayout()
    const { auth } = createAuth(principal(PERSONAL))
    const nav = createPortalNav({ layout, auth })
    nav.register(page({ id: 'personal', path: '/personal', permission: 'personal.use' }))
    nav.register(page({ id: 'admin', path: '/admin', group: 'admin' }))

    expect(nav.open('missing')).toBe(false)
    expect(nav.open('admin')).toBe(false)
    expect(nav.current()).toBeUndefined()
    expect(layout.calls).toEqual([])
  })

  it('selects the resolved panel and records the current snapshot', () => {
    const layout = createLayout()
    const { auth } = createAuth(principal(PERSONAL))
    const nav = createPortalNav({ layout, auth })
    const assistant = page({ id: 'assistant', path: '/assistant', panelId: 'conversation' })
    nav.register(assistant)

    expect(nav.open('assistant', { tab: 'mine' })).toBe(true)
    expect(layout.calls).toEqual(['conversation'])
    expect(nav.current()).toEqual({ page: assistant, panelId: 'conversation', params: { tab: 'mine' } })

    nav.clearCurrent()
    expect(nav.current()).toBeUndefined()
  })

  it('defaults params and treats a throwing layout as a miss', () => {
    const calls: string[] = []
    const { auth } = createAuth(principal(PERSONAL))
    const nav = createPortalNav({
      layout: {
        selectPanel(panelId) {
          calls.push(panelId)
          throw new Error(`not registered: ${panelId}`)
        },
      },
      auth,
    })
    nav.register(page({ id: 'personal', path: '/personal' }))

    expect(nav.open('personal')).toBe(false)
    expect(calls).toEqual(['personal'])
    expect(nav.current()).toBeUndefined()
  })

  it('notifies subscribers on registration and navigation', () => {
    const layout = createLayout()
    const { auth } = createAuth(principal(PERSONAL))
    const nav = createPortalNav({ layout, auth })
    const listener = vi.fn()
    const unsubscribe = nav.subscribe(listener)

    const off = nav.register(page({ id: 'personal', path: '/personal' }))
    nav.open('personal')
    off()

    expect(listener).toHaveBeenCalledTimes(3)
    unsubscribe()
    nav.register(page({ id: 'second', path: '/second' }))
    expect(listener).toHaveBeenCalledTimes(3)
  })
})

describe('portalNav permission changes', () => {
  it('rebuilds through the host callback before reconciling the current page', () => {
    const layout = createLayout()
    const fake = createAuth(principal([...ADMIN, 'agent.read'], ['it']))
    const order: string[] = []
    const nav = createPortalNav({
      layout,
      auth: fake.auth,
      onPermissionsChanged: () => {
        order.push('rebuild')
      },
      onBlocked: (path) => {
        order.push(`blocked:${path}`)
      },
    })
    nav.register(page({ id: 'personal', path: '/personal', permission: 'personal.use', order: 10 }))
    nav.register(page({ id: 'admin', path: '/admin', permission: 'agent.read', group: 'admin', order: 20 }))

    expect(nav.open('admin')).toBe(true)
    fake.setPrincipal(principal(PERSONAL, ['clerk']))

    expect(order).toEqual(['rebuild'])
    expect(nav.current()?.page.id).toBe('personal')
    expect(layout.calls.at(-1)).toBe('personal')
  })

  it('keeps the current page while it stays visible', () => {
    const layout = createLayout()
    const fake = createAuth(principal(PERSONAL, ['it']))
    const nav = createPortalNav({ layout, auth: fake.auth })
    nav.register(page({ id: 'personal', path: '/personal', permission: 'personal.use' }))
    expect(nav.open('personal')).toBe(true)

    fake.setPrincipal(principal([...PERSONAL, 'agent.read'], ['review']))

    expect(nav.current()?.page.id).toBe('personal')
    expect(layout.calls).toEqual(['personal'])
  })

  it('blocks with /403 when the last visible page disappears', () => {
    const layout = createLayout()
    const fake = createAuth(principal(['admin.view'], ['it']))
    const blocked: string[] = []
    const nav = createPortalNav({
      layout,
      auth: fake.auth,
      onBlocked: (path) => {
        blocked.push(path)
      },
    })
    nav.register(page({ id: 'admin', path: '/admin', group: 'admin' }))
    expect(nav.open('admin')).toBe(true)

    fake.setPrincipal(principal([], ['clerk']))

    expect(nav.current()).toBeUndefined()
    expect(blocked).toEqual(['/403'])
  })

  it('blocks silently when the host configured no blocked hook', () => {
    const layout = createLayout()
    const fake = createAuth(principal(['admin.view'], ['it']))
    const nav = createPortalNav({ layout, auth: fake.auth })
    nav.register(page({ id: 'admin', path: '/admin', group: 'admin' }))
    expect(nav.open('admin')).toBe(true)

    fake.setPrincipal(undefined)

    expect(nav.current()).toBeUndefined()
  })

  it('blocks when the fallback page cannot be selected', () => {
    const calls: string[] = []
    const blocked: string[] = []
    const fake = createAuth(principal(['admin.view'], ['it']))
    const nav = createPortalNav({
      layout: {
        selectPanel(panelId) {
          calls.push(panelId)
          if (panelId === 'personal') throw new Error(`not registered: ${panelId}`)
        },
      },
      auth: fake.auth,
      onBlocked: (path) => {
        blocked.push(path)
      },
    })
    nav.register(page({ id: 'admin', path: '/admin', group: 'admin', order: 20 }))
    nav.register(page({ id: 'personal', path: '/personal', order: 10 }))
    expect(nav.open('admin')).toBe(true)

    fake.setPrincipal(principal(PERSONAL, ['clerk']))

    expect(calls).toEqual(['admin', 'personal'])
    expect(blocked).toEqual(['/403'])
    expect(nav.current()).toBeUndefined()
  })
})

describe('portalNav lifecycle', () => {
  it('resolves a page panel key', () => {
    expect(panelIdOf(page({ id: 'personal', path: '/personal' }))).toBe('personal')
    expect(panelIdOf(page({ id: 'assistant', path: '/assistant', panelId: 'conversation' }))).toBe('conversation')
  })

  it('drops listeners and the auth subscription on dispose', () => {
    const layout = createLayout()
    const fake = createAuth(principal(PERSONAL))
    const nav = createPortalNav({ layout, auth: fake.auth })
    const listener = vi.fn()
    nav.subscribe(listener)

    nav.dispose()
    fake.setPrincipal(principal(ADMIN, ['it']))
    nav.register(page({ id: 'personal', path: '/personal' }))

    expect(listener).not.toHaveBeenCalled()
  })
})
