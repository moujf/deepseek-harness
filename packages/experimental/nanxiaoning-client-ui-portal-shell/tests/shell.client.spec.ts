import { describe, expect, it } from 'vitest'
import type { Permission } from '@nanxiaoning/dsh-portal-contract/types'
import { createPortalNav } from '../src/client/nav.ts'
import { createPortalNavSource } from '../src/client/nav-source.ts'
import type { PortalNavSource } from '../src/client/nav-source.ts'
import {
  bindPortalShell,
  bindPortalSidebar,
  bindStatusPages,
  createPageLabelResolver,
  installHashRouter,
} from '../src/client/shell.ts'
import type {
  PortalPageInjection,
  PortalShellHost,
  PortalShellLayoutLike,
  PortalStatusBinding,
} from '../src/client/shell.ts'
import type { StatusPageProps } from '../src/client/components.tsx'
import type { PortalSidebarProps } from '../src/client/PortalSidebar.tsx'
import { createAuth, createHashWindow, createLayout, createLocale, createSlots, page, principal } from './fakes.client.ts'
import type { FakeRegistration } from './fakes.client.ts'

/** A component placeholder: the shell never renders it in these tests. */
const DummyPage = (): null => null

const t = (key: string): string => `portal.v6:${key}`

/**
 * Build a shell host around the shared fakes.
 * @param permissions - initial principal permissions, or undefined while anonymous.
 * @returns host, fakes, and the registration ledger.
 */
function createHost(permissions: readonly Permission[] | undefined) {
  const fakeAuth = createAuth(permissions === undefined ? undefined : principal(permissions))
  const ledger = createSlots()
  const fakeLocale = createLocale()
  const layout = createLayout()
  const host: PortalShellHost = {
    slots: ledger.slots,
    locale: fakeLocale.locale,
    layout,
    auth: fakeAuth.auth,
  }
  return { host, ledger, layout, fakeAuth, fakeLocale }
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

/**
 * Call a registration's `inject` callback.
 * @param registration - recorded registration.
 * @returns the injected values.
 */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the inject callback is opaque; call sites name the type
function injected<T>(registration: FakeRegistration | undefined): T {
  const inject = registration?.options.inject
  if (typeof inject !== 'function') throw new Error('registration carries no inject function')
  return (inject as () => T)()
}

/**
 * Find the registrations of one slot name.
 * @param ledger - fake slot ledger.
 * @param name - slot name.
 * @returns the matching registrations.
 */
function registrationsOf(ledger: ReturnType<typeof createSlots>, name: string): readonly FakeRegistration[] {
  return ledger.registrations.filter(record => record.options.name === name)
}

describe('createPageLabelResolver', () => {
  it('resolves a label in the page own namespace', () => {
    const { host } = createHost(['personal.use'])
    const labelOf = createPageLabelResolver(host)

    expect(labelOf(page({ id: 'personal', path: '/personal', locale: 'portal.personal', labelKey: 'nav' })))
      .toBe('portal.personal:nav')
  })
})

describe('bindPortalShell', () => {
  it('registers brand, footer, menus, and framed mains from page descriptors', () => {
    const { host, ledger, layout, fakeAuth } = createHost(['personal.use', 'portal.enter'])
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
    const assistant = page({ id: 'assistant', path: '/assistant', panelId: 'conversation', order: 0 })
    const plain = page({ id: 'plain', path: '/plain', order: 20, component: DummyPage })
    nav.register(personal)
    nav.register(assistant)
    nav.register(plain)
    const navigated: string[] = []

    const binding = bindPortalShell(host, nav, {
      productName: () => '南小宁',
      navigate: (path) => {
        navigated.push(path)
      },
      t,
      labelOf: createPageLabelResolver(host),
    })

    const brand = registrationsOf(ledger, 'sidebar.brand.name')[0]
    expect(brand).toBeDefined()
    expect(injected<{ productName: string; subtitle: string }>(brand)).toEqual({
      productName: '南小宁',
      subtitle: 'portal.v6:brandSubtitle',
    })

    const footer = registrationsOf(ledger, 'sidebar.footer.action')[0]
    expect(footer?.options.id).toBe('portal-auth')
    const identity = injected<{ displayName: string; roles: readonly string[]; onLogout: () => void }>(footer)
    expect(identity.displayName).toBe('测试用户')
    identity.onLogout()
    expect(fakeAuth.logoutCalls()).toBe(1)

    const menus = registrationsOf(ledger, 'sidebar.panellist')
    expect(menus.map(record => record.options.id)).toEqual(['conversation', 'personal', 'plain'])
    const personalMenu = menus.find(record => record.options.id === 'personal')
    expect(option(personalMenu?.options ?? {}, 'order')).toBe(10)
    expect(option(personalMenu?.options ?? {}, 'locale')).toBe('portal.personal')
    const label = option(personalMenu?.options ?? {}, 'label') as () => string
    expect(label()).toBe('portal.personal:nav')
    const menuValues = injected<{ page: { id: string }; onOpen: () => void }>(personalMenu)
    expect(menuValues.page.id).toBe('personal')
    menuValues.onOpen()
    expect(layout.calls).toEqual(['personal'])

    const mains = registrationsOf(ledger, 'main')
    expect(mains.map(record => record.options.key)).toEqual(['personal', 'plain'])
    expect(mains[0]?.options.children).toBe(declared)
    expect(mains[1]?.options.children).toBeUndefined()
    expect((mains[0]?.component as { name: string }).name).toBe('PortalFrame')

    const pageValues = injected<PortalPageInjection>(mains[0])
    expect(pageValues.page.id).toBe('personal')
    expect(pageValues.principal?.displayName).toBe('测试用户')
    expect(pageValues.params).toEqual({})
    pageValues.navigate('/plain')
    expect(navigated).toEqual(['/plain'])
    expect(injected<PortalPageInjection>(mains[1]).params).toEqual({})

    binding.dispose()
    expect(ledger.registrations).toEqual([])
  })

  it('injects the route parameters of the open page only', () => {
    const { host, ledger } = createHost(['personal.use'])
    const nav = createPortalNav({ layout: host.layout, auth: host.auth })
    nav.register(page({ id: 'personal', path: '/personal', order: 10, component: DummyPage }))
    nav.register(page({ id: 'plain', path: '/plain', order: 20, component: DummyPage }))
    bindPortalShell(host, nav, {
      productName: () => '南小宁',
      navigate: () => {},
      t,
      labelOf: createPageLabelResolver(host),
    })

    const mains = registrationsOf(ledger, 'main')
    expect(injected<PortalPageInjection>(mains[0]).params).toEqual({})
    nav.open('personal', { tab: 'mine' })
    expect(injected<PortalPageInjection>(mains[0]).params).toEqual({ tab: 'mine' })
    expect(injected<PortalPageInjection>(mains[1]).params).toEqual({})
  })

  it('reuses an official panel when the descriptor has no component', () => {
    const { host, ledger } = createHost(['personal.use'])
    const nav = createPortalNav({ layout: host.layout, auth: host.auth })
    nav.register(page({ id: 'assistant', path: '/assistant', panelId: 'conversation' }))

    bindPortalShell(host, nav, { productName: () => '南小宁', navigate: () => {}, t, labelOf: createPageLabelResolver(host) })

    expect(registrationsOf(ledger, 'main')).toEqual([])
    expect(registrationsOf(ledger, 'sidebar.panellist')).toHaveLength(1)
  })

  it('registers no identity action while anonymous', () => {
    const { host, ledger } = createHost(undefined)
    const nav = createPortalNav({ layout: host.layout, auth: host.auth })
    nav.register(page({ id: 'personal', path: '/personal', component: DummyPage }))

    bindPortalShell(host, nav, { productName: () => '南小宁', navigate: () => {}, t, labelOf: createPageLabelResolver(host) })

    expect(registrationsOf(ledger, 'sidebar.footer.action')).toEqual([])
    expect(registrationsOf(ledger, 'sidebar.panellist')).toEqual([])
  })

  it('registers pages that arrive after the initial bind', () => {
    const { host, ledger } = createHost(['personal.use'])
    const nav = createPortalNav({ layout: host.layout, auth: host.auth })
    const binding = bindPortalShell(host, nav, {
      productName: () => '南小宁',
      navigate: () => {},
      t,
      labelOf: createPageLabelResolver(host),
    })
    expect(registrationsOf(ledger, 'sidebar.panellist')).toHaveLength(0)

    // No permission change follows: the page itself must wake the binding.
    nav.register(page({ id: 'personal', path: '/personal', order: 10, component: DummyPage }))

    const menus = registrationsOf(ledger, 'sidebar.panellist')
    expect(menus.map(record => record.options.id)).toEqual(['personal'])
    expect(registrationsOf(ledger, 'main')).toHaveLength(1)

    binding.dispose()
    expect(ledger.registrations).toEqual([])
  })

  it('keeps its registrations when a navigation leaves the ledger unchanged', () => {
    const { host, ledger } = createHost(['personal.use'])
    const nav = createPortalNav({ layout: host.layout, auth: host.auth })
    nav.register(page({ id: 'personal', path: '/personal', order: 10, component: DummyPage }))
    bindPortalShell(host, nav, { productName: () => '南小宁', navigate: () => {}, t, labelOf: createPageLabelResolver(host) })
    const before = [...ledger.registrations]

    nav.open('personal')

    expect(ledger.registrations).toHaveLength(before.length)
    expect(ledger.registrations[0]).toBe(before[0])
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

    const binding = bindPortalShell(host, nav, {
      productName: () => '南小宁',
      navigate: () => {},
      t,
      labelOf: createPageLabelResolver(host),
    })
    rebuild = () => {
      binding.rebuild()
    }
    expect(registrationsOf(ledger, 'sidebar.panellist')).toHaveLength(2)

    fakeAuth.setPrincipal(principal(['personal.use'], ['clerk']))

    const menus = registrationsOf(ledger, 'sidebar.panellist')
    expect(menus.map(record => record.options.id)).toEqual(['personal'])
    expect(registrationsOf(ledger, 'main')).toHaveLength(1)
  })
})

describe('bindPortalSidebar', () => {
  it('shadows the official column at a lower priority and restores it on dispose', () => {
    const { host, ledger, layout, fakeAuth } = createHost(['personal.use'])
    const nav = createPortalNav({ layout: host.layout, auth: host.auth })
    nav.register(page({ id: 'personal', path: '/personal' }))
    const source: PortalNavSource = createPortalNavSource(nav, host.auth)
    const labelOf = createPageLabelResolver(host)
    const navigated: string[] = []

    const dispose = bindPortalSidebar(host, {
      source,
      t,
      labelOf,
      productName: () => '南小宁',
      navigate: (path) => {
        navigated.push(path)
      },
    })

    expect(ledger.injected).toEqual(['sidebar'])
    const sidebar = registrationsOf(ledger, 'sidebar')[0]
    expect(sidebar?.options.priority).toBe(-1)
    expect(sidebar?.options.children).toBeUndefined()

    const values = injected<PortalSidebarProps>(sidebar)
    expect(values.source).toBe(source)
    expect(values.t).toBe(t)
    expect(values.labelOf).toBe(labelOf)
    expect(values.productName).toBe('南小宁')
    values.navigate('/personal')
    values.onToggle()
    values.onLogout()

    expect(navigated).toEqual(['/personal'])
    expect(layout.toggles()).toBe(1)
    expect(fakeAuth.logoutCalls()).toBe(1)

    dispose()
    expect(ledger.registrations).toEqual([])
  })
})

describe('bindStatusPages', () => {
  it('registers both status panels and selects them on demand', () => {
    const { host, ledger, layout } = createHost(['personal.use'])

    const status: PortalStatusBinding = bindStatusPages(host, t)

    const panels = registrationsOf(ledger, 'main')
    expect(panels.map(record => record.options.key)).toEqual(['portal-403', 'portal-404'])
    expect(injected<StatusPageProps>(panels[0]).t).toBe(t)
    expect(injected<StatusPageProps>(panels[1]).t).toBe(t)

    status.show('forbidden')
    status.show('not-found')
    expect(layout.calls).toEqual(['portal-403', 'portal-404'])

    status.dispose()
    expect(ledger.registrations).toEqual([])
  })
})

describe('installHashRouter', () => {
  it('routes deep links, 404s unknown paths, and 403s unauthorised pages', () => {
    const { host, layout } = createHost(['personal.use'])
    const nav = createPortalNav({ layout: host.layout, auth: host.auth })
    const home = page({ id: 'home', path: '/home', order: 0 })
    const secret = page({ id: 'secret', path: '/secret', permission: 'agent.read', order: 10 })
    nav.register(home)
    nav.register(secret)

    const statuses: string[] = []
    const browser = createHashWindow('')
    const router = installHashRouter({
      window: browser,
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
    const browser = createHashWindow('#/personal')
    const router = installHashRouter({
      window: browser,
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

  it('normalises a path without its leading slash and routes an unchanged hash at once', () => {
    const { host, layout } = createHost(['personal.use'])
    const nav = createPortalNav({ layout: host.layout, auth: host.auth })
    nav.register(page({ id: 'home', path: '/home', order: 0 }))
    nav.register(page({ id: 'secret', path: '/secret', permission: 'agent.read', order: 10 }))
    const statuses: string[] = []
    const browser = createHashWindow('')
    const router = installHashRouter({
      window: browser,
      nav,
      defaultPage: () => 'home',
      showStatus: (kind) => {
        statuses.push(kind)
      },
    })

    router.navigate('/secret')
    expect(browser.location.hash).toBe('#/secret')
    expect(statuses.at(-1)).toBe('forbidden')

    router.navigate('home')
    expect(browser.location.hash).toBe('#/home')
    expect(nav.current()?.page.id).toBe('home')

    // The hash already names the open page: the router re-routes it directly.
    router.navigate('/home')
    expect(layout.calls).toEqual(['home', 'home', 'home'])
    router.dispose()
  })

  it('re-routes a 404 when the ledger changes and stops once a page is open', () => {
    const { host, layout } = createHost(['personal.use'])
    const nav = createPortalNav({ layout: host.layout, auth: host.auth })
    nav.register(page({ id: 'home', path: '/home', order: 0 }))
    const browser = createHashWindow('#/missing')
    const router = installHashRouter({
      window: browser,
      nav,
      defaultPage: () => 'home',
      showStatus: () => {},
    })

    nav.register(page({ id: 'missing', path: '/missing', order: 10 }))
    expect(nav.current()?.page.id).toBe('missing')

    browser.setHash('#/later')
    expect(nav.current()).toBeUndefined()
    nav.open('home')
    nav.register(page({ id: 'later', path: '/later', order: 20 }))
    expect(nav.current()?.page.id).toBe('home')
    expect(layout.calls).toEqual(['missing', 'home'])
    router.dispose()
  })

  it('retries a page whose panel was not selectable yet', () => {
    const { host, layout } = createHost(['personal.use'])
    let ready = false
    const flaky: PortalShellLayoutLike = {
      selectPanel(panelId) {
        if (!ready) throw new Error('panel is not registered yet')
        layout.selectPanel(panelId)
      },
      toggleSidebar() {
        layout.toggleSidebar()
      },
    }
    const nav = createPortalNav({ layout: flaky, auth: host.auth })
    nav.register(page({ id: 'personal', path: '/personal' }))
    const router = installHashRouter({
      window: createHashWindow('#/personal'),
      nav,
      defaultPage: () => 'home',
      showStatus: () => {},
    })

    expect(nav.current()).toBeUndefined()

    ready = true
    nav.register(page({ id: 'other', path: '/other', order: 10 }))

    expect(nav.current()?.page.id).toBe('personal')
    expect(layout.calls).toEqual(['personal'])
    router.dispose()
  })

  it('routes nothing without a path and without a default page', () => {
    const { host, layout } = createHost(['personal.use'])
    const nav = createPortalNav({ layout: host.layout, auth: host.auth })
    nav.register(page({ id: 'home', path: '/home' }))
    const statuses: string[] = []
    const router = installHashRouter({
      window: createHashWindow(''),
      nav,
      defaultPage: () => '',
      showStatus: (kind) => {
        statuses.push(kind)
      },
    })

    expect(layout.calls).toEqual([])
    expect(statuses).toEqual([])
    router.dispose()
  })

  it('stops routing after dispose', () => {
    const { host, layout } = createHost(['personal.use'])
    const nav = createPortalNav({ layout: host.layout, auth: host.auth })
    nav.register(page({ id: 'home', path: '/home', order: 0 }))
    nav.register(page({ id: 'other', path: '/other', order: 10 }))
    const browser = createHashWindow('')
    const router = installHashRouter({
      window: browser,
      nav,
      defaultPage: () => 'home',
      showStatus: () => {},
    })

    router.dispose()
    browser.setHash('#/other')

    expect(nav.current()?.page.id).toBe('home')
    expect(layout.calls).toEqual(['home'])
  })
})
