import { describe, expect, it } from 'vitest'
import type { Permission } from '@nanxiaoning/dsh-portal-contract/types'
import { createPortalNav } from '../src/client/nav.ts'
import { bindPortalShell, installHashRouter } from '../src/client/shell.ts'
import type { PortalShellHost } from '../src/client/shell.ts'
import { createAuth, createLayout, createSlots, fakeLocale, page, principal } from './fakes.ts'

/** A component placeholder: the shell never renders it in these tests. */
const DummyPage = (): null => null

/**
 * Build a shell host around the shared fakes.
 * @param permissions - initial principal permissions.
 * @returns host, fakes, and the registration ledger.
 */
function createHost(permissions: readonly Permission[]) {
  const fakeAuth = createAuth(principal(permissions))
  const ledger = createSlots()
  const layout = createLayout()
  const host: PortalShellHost = {
    slots: ledger.slots,
    locale: fakeLocale,
    layout,
    auth: fakeAuth.auth,
  }
  return { host, ledger, layout, fakeAuth }
}

/**
 * Read one registration option value.
 * @param options - registration options.
 * @param name - option name.
 * @returns the raw value.
 */
function option(options: Record<string, unknown>, name: string): unknown {
  return options[name]
}

describe('bindPortalShell', () => {
  it('registers brand, footer, menus, and mains from page descriptors', () => {
    const { host, ledger } = createHost(['personal.use', 'portal.enter'])
    const nav = createPortalNav({ layout: host.layout, auth: host.auth })
    const declared = { 'portal.page.footer': { kind: 'list' as const, scope: 'root' as const } }
    const personal = page({
      id: 'personal',
      path: '/personal',
      order: 10,
      locale: 'portal.personal',
      labelKey: 'nav',
      component: DummyPage,
      slots: declared,
    })
    const assistant = page({
      id: 'assistant',
      path: '/assistant',
      panelId: 'conversation',
      order: 0,
    })
    nav.register(personal)
    nav.register(assistant)

    const binding = bindPortalShell(host, nav, {
      productName: () => '南小宁',
      navigate: () => {},
    })

    const brand = ledger.registrations.find(record => record.options.name ==='sidebar.brand.name')
    expect(brand).toBeDefined()
    if (brand !== undefined) {
      const inject = brand.options.inject as () => { productName: string }
      expect(inject()).toEqual({ productName: '南小宁' })
    }

    const footer = ledger.registrations.find(record => record.options.name ==='sidebar.footer.action')
    expect(footer?.options.id).toBe('portal-auth')
    if (footer !== undefined) {
      const inject = footer.options.inject as () => { displayName: string; roles: readonly string[] }
      expect(inject().displayName).toBe('测试用户')
    }

    const menus = ledger.registrations.filter(record => record.options.name ==='sidebar.panellist')
    expect(menus.map(record => record.options.id)).toEqual(['conversation', 'personal'])
    const personalMenu = menus.find(record => record.options.id === 'personal')
    expect(option(personalMenu?.options ?? {}, 'order')).toBe(10)
    expect(option(personalMenu?.options ?? {}, 'locale')).toBe('portal.personal')
    const label = option(personalMenu?.options ?? {}, 'label') as () => string
    expect(label()).toBe('portal.personal:nav')

    const mains = ledger.registrations.filter(record => record.options.name ==='main')
    expect(mains).toHaveLength(1)
    expect(mains[0]?.options.key).toBe('personal')
    expect(mains[0]?.options.children).toEqual(declared)

    binding.dispose()
    expect(ledger.registrations).toEqual([])
  })

  it('reuses an official panel when the descriptor has no component', () => {
    const { host, ledger } = createHost(['personal.use'])
    const nav = createPortalNav({ layout: host.layout, auth: host.auth })
    nav.register(page({ id: 'assistant', path: '/assistant', panelId: 'conversation' }))

    bindPortalShell(host, nav, { productName: () => '南小宁', navigate: () => {} })

    expect(ledger.registrations.filter(record => record.options.name ==='main')).toEqual([])
    expect(ledger.registrations.filter(record => record.options.name ==='sidebar.panellist')).toHaveLength(1)
  })

  it('registers pages that arrive after the initial bind', () => {
    const { host, ledger } = createHost(['personal.use'])
    const nav = createPortalNav({ layout: host.layout, auth: host.auth })
    const binding = bindPortalShell(host, nav, { productName: () => '南小宁', navigate: () => {} })
    expect(ledger.registrations.filter(record => record.options.name === 'sidebar.panellist')).toHaveLength(0)

    // No permission change follows: the page itself must wake the binding.
    nav.register(page({ id: 'personal', path: '/personal', order: 10, component: DummyPage }))

    const menus = ledger.registrations.filter(record => record.options.name === 'sidebar.panellist')
    expect(menus.map(record => record.options.id)).toEqual(['personal'])
    expect(ledger.registrations.filter(record => record.options.name === 'main')).toHaveLength(1)

    binding.dispose()
    expect(ledger.registrations).toEqual([])
  })

  it('rebuilds registrations after a permission change', () => {
    const { host, ledger, fakeAuth } = createHost(['personal.use', 'agent.read', 'admin.view'])
    let rebuild = (): void => {}
    const nav = createPortalNav({
      layout: host.layout,
      auth: host.auth,
      onPermissionsChanged: () => {
        rebuild()
      },
    })
    nav.register(page({ id: 'personal', path: '/personal', order: 10, component: DummyPage }))
    nav.register(page({ id: 'admin', path: '/admin', group: 'admin', order: 20, component: DummyPage }))

    const binding = bindPortalShell(host, nav, { productName: () => '南小宁', navigate: () => {} })
    rebuild = () => {
      binding.rebuild()
    }
    expect(ledger.registrations.filter(record => record.options.name ==='sidebar.panellist')).toHaveLength(2)

    fakeAuth.setPrincipal(principal(['personal.use'], ['clerk']))

    const menus = ledger.registrations.filter(record => record.options.name ==='sidebar.panellist')
    expect(menus.map(record => record.options.id)).toEqual(['personal'])
    expect(ledger.registrations.filter(record => record.options.name ==='main')).toHaveLength(1)
  })
})

/** Minimal window double driving `location.hash` and `hashchange`. */
interface FakeWindow {
  readonly window: Window
  setHash(hash: string): void
}

/**
 * Create a fake browser window for the hash router.
 * @param initialHash - starting `location.hash`.
 * @returns the window double.
 */
function createWindow(initialHash: string): FakeWindow {
  let hash = initialHash
  const listeners = new Set<() => void>()
  const location = {
    get hash() {
      return hash
    },
    set hash(next: string) {
      hash = next
      for (const listener of [...listeners]) listener()
    },
  }
  const window = {
    location,
    addEventListener(type: string, listener: () => void) {
      if (type === 'hashchange') listeners.add(listener)
    },
    removeEventListener(type: string, listener: () => void) {
      if (type === 'hashchange') listeners.delete(listener)
    },
  }
  return {
    window: window as unknown as Window,
    setHash(next) {
      hash = next
      for (const listener of [...listeners]) listener()
    },
  }
}

describe('installHashRouter', () => {
  it('routes deep links, 404s unknown paths, and 403s unauthorised pages', () => {
    const { host, layout } = createHost(['personal.use'])
    const nav = createPortalNav({ layout: host.layout, auth: host.auth })
    const home = page({ id: 'home', path: '/home', order: 0 })
    const secret = page({ id: 'secret', path: '/secret', permission: 'agent.read', order: 10 })
    nav.register(home)
    nav.register(secret)

    const statuses: string[] = []
    const browser = createWindow('')
    const router = installHashRouter({
      window: browser.window,
      nav,
      defaultPage: () => 'home',
      showStatus: (kind) => {
        statuses.push(kind)
      },
    })

    expect(layout.calls).toEqual(['home'])

    browser.setHash('#/secret')
    expect(nav.current()).toBeUndefined()
    expect(statuses.at(-1)).toBe('forbidden')

    browser.setHash('#/missing')
    expect(statuses.at(-1)).toBe('not-found')

    router.navigate('/home')
    expect(nav.current()?.page.id).toBe('home')
    router.dispose()
  })

  it('retries a deep link once its page registers', () => {
    const { host, layout } = createHost(['personal.use'])
    const nav = createPortalNav({ layout: host.layout, auth: host.auth })
    const browser = createWindow('#/personal')
    const router = installHashRouter({
      window: browser.window,
      nav,
      defaultPage: () => '',
      showStatus: () => {},
    })

    expect(layout.calls).toEqual([])
    nav.register(page({ id: 'personal', path: '/personal' }))
    expect(layout.calls).toEqual(['personal'])
    expect(nav.current()?.page.id).toBe('personal')
    router.dispose()
  })
})
