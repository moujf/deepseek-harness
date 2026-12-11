import { describe, expect, it, vi } from 'vitest'
import { createPortalNav } from '../src/client/nav.ts'
import { createPortalNavSource, groupPages } from '../src/client/nav-source.ts'
import { createAuth, createLayout, page, principal } from './fakes.client.ts'

describe('createPortalNavSource', () => {
  it('keeps one snapshot reference until the ledger notifies', () => {
    const layout = createLayout()
    const fake = createAuth(principal(['personal.use'], ['it']))
    const nav = createPortalNav({ layout, auth: fake.auth })
    nav.register(page({ id: 'personal', path: '/personal' }))
    const source = createPortalNavSource(nav, fake.auth)

    const first = source.getSnapshot()
    expect(source.getSnapshot()).toBe(first)
    expect(first.pages.map(entry => entry.id)).toEqual(['personal'])
    expect(first.principal?.displayName).toBe('测试用户')

    nav.open('personal')
    const second = source.getSnapshot()
    expect(second).not.toBe(first)
    expect(second.current?.page.id).toBe('personal')
  })

  it('recomputes the principal when permissions change', () => {
    const layout = createLayout()
    const fake = createAuth(principal(['personal.use'], ['it']))
    const nav = createPortalNav({ layout, auth: fake.auth })
    const source = createPortalNavSource(nav, fake.auth)

    fake.setPrincipal(undefined)

    expect(source.getSnapshot().principal).toBeUndefined()
    expect(source.getSnapshot().pages).toEqual([])
  })

  it('notifies and stops notifying subscribers', () => {
    const layout = createLayout()
    const fake = createAuth(principal(['personal.use'], ['it']))
    const nav = createPortalNav({ layout, auth: fake.auth })
    const source = createPortalNavSource(nav, fake.auth)
    const listener = vi.fn()
    const unsubscribe = source.subscribe(listener)

    nav.register(page({ id: 'personal', path: '/personal' }))
    expect(listener).toHaveBeenCalledTimes(1)

    unsubscribe()
    nav.register(page({ id: 'second', path: '/second' }))
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('drops the ledger subscription and every listener on dispose', () => {
    const layout = createLayout()
    const fake = createAuth(principal(['personal.use'], ['it']))
    const nav = createPortalNav({ layout, auth: fake.auth })
    const source = createPortalNavSource(nav, fake.auth)
    const listener = vi.fn()
    source.subscribe(listener)

    source.dispose()
    nav.register(page({ id: 'personal', path: '/personal' }))

    expect(listener).not.toHaveBeenCalled()
    expect(source.getSnapshot().pages).toEqual([])
  })
})

describe('groupPages', () => {
  it('buckets pages into the prototype order and drops empty groups', () => {
    const pages = [
      page({ id: 'home', path: '/home', group: 'core', order: 1 }),
      page({ id: 'personal', path: '/personal', group: 'personal', order: 10 }),
      page({ id: 'quick', path: '/quick', group: 'public', order: 20 }),
      page({ id: 'governance', path: '/governance', group: 'admin', order: 30 }),
      page({ id: 'work', path: '/work', group: 'core', order: 2 }),
    ]

    expect(groupPages(pages).map(entry => entry.group)).toEqual(['core', 'personal', 'public', 'admin'])
    expect(groupPages(pages)[0]?.pages.map(entry => entry.id)).toEqual(['home', 'work'])
  })

  it('returns no group for an empty ledger', () => {
    expect(groupPages([])).toEqual([])
  })
})
