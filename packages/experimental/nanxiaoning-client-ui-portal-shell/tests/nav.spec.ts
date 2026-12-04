import { describe, expect, it, vi } from 'vitest'
import { createPortalNav } from '../src/client/nav.ts'
import { createAuth, createLayout, page, principal } from './fakes.ts'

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
  it('filters by page permission and the admin.view gate', () => {
    const layout = createLayout()
    const fake = createAuth(principal(PERSONAL))
    const nav = createPortalNav({ layout, auth: fake.auth })
    nav.register(page({ id: 'personal', path: '/personal', permission: 'personal.use', order: 10 }))
    nav.register(page({ id: 'agents', path: '/agents', permission: 'agent.read', order: 20 }))
    nav.register(page({ id: 'admin-agents', path: '/admin/agents', group: 'admin', order: 30 }))

    expect(nav.pages().map(entry => entry.id)).toEqual(['personal'])

    fake.setPrincipal(principal([...PERSONAL, 'agent.read'], ['review']))
    expect(nav.pages().map(entry => entry.id)).toEqual(['personal', 'agents'])

    fake.setPrincipal(principal([...ADMIN, 'agent.read'], ['it']))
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
    nav.subscribe(listener)

    const off = nav.register(page({ id: 'personal', path: '/personal' }))
    nav.open('personal')
    off()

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
})
