/**
 * Activation tests: `apply` against a real Cordis root context whose official
 * services are replaced by the shared fakes.
 */

import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Permission } from '@nanxiaoning/dsh-portal-contract/types'
import { apply, inject } from '../src/client/index.ts'
import { PORTAL_LOCALE_NAMESPACE } from '../src/client/locales.ts'
import { V6_TOKEN_SOURCE, V6_TOKENS } from '../src/client/v6-skin.ts'
import {
  createAuth,
  createHashWindow,
  createLayout,
  createLocale,
  createSlots,
  createTheme,
  principal,
} from './fakes.client.ts'
import type {
  FakeAuth,
  FakeLayout,
  FakeLocale,
  FakeRegistration,
  FakeSlots,
  FakeTheme,
} from './fakes.client.ts'

/** One activation's root context and the fakes provided into it. */
interface Activation {
  readonly ctx: Context
  readonly ledger: FakeSlots
  readonly layout: FakeLayout
  readonly auth: FakeAuth
  readonly locale: FakeLocale
  readonly theme: FakeTheme
}

/**
 * Build a root context carrying the services the shell activates against.
 * @param permissions - initial principal permissions.
 * @param withTheme - whether the theme service is provided.
 * @returns the context and its fakes.
 */
function createContext(permissions: readonly Permission[], withTheme = true): Activation {
  const ctx = new Context()
  const ledger = createSlots()
  const layout = createLayout()
  const auth = createAuth(principal(permissions))
  const locale = createLocale()
  const theme = createTheme()
  const provide = (name: string, value: unknown): void => {
    ctx.provide(name, value)
  }
  provide('slots', ledger.slots)
  provide('locale', locale.locale)
  provide('layout', layout)
  provide('portalAuth', auth.auth)
  if (withTheme) provide('theme', theme.theme)
  return { ctx, ledger, layout, auth, locale, theme }
}

/**
 * Read one registration option value.
 * @param registration - recorded registration.
 * @param name - option name.
 * @returns the raw value.
 */
function option(registration: FakeRegistration | undefined, name: string): unknown {
  return registration?.options[name]
}

/**
 * Call a registration's `inject` callback.
 * @param registration - recorded registration.
 * @returns the injected values.
 */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the inject callback is opaque; call sites name the type
function injected<T>(registration: FakeRegistration | undefined): T {
  const injectFace = registration?.options.inject
  if (typeof injectFace !== 'function') throw new Error('registration carries no inject function')
  return (injectFace as () => T)()
}

/**
 * Find the registrations of one slot name.
 * @param ledger - fake slot ledger.
 * @param name - slot name.
 * @returns the matching registrations.
 */
function registrationsOf(ledger: FakeSlots, name: string): readonly FakeRegistration[] {
  return ledger.registrations.filter(record => record.options.name === name)
}

describe('apply', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('declares the client services it activates against', () => {
    expect(inject).toEqual(['slots', 'locale', 'layout', 'portalAuth', 'theme'])
  })

  it('activates the shell, routes the configured default page, and applies the V6 palette', () => {
    vi.stubGlobal('window', createHashWindow(''))
    const { ctx, ledger, layout, locale, theme } = createContext(['personal.use'])

    apply(ctx, {
      productName: { get: () => '测试门户' },
      defaultPage: { get: () => 'work' },
    })

    expect(locale.dictionaries).toHaveLength(1)
    expect(locale.dictionaries[0]?.namespace).toBe(PORTAL_LOCALE_NAMESPACE)
    expect(Object.keys(locale.dictionaries[0]?.dictionaries ?? {})).toEqual(['zh', 'en'])

    const brand = registrationsOf(ledger, 'sidebar.brand.name')[0]
    expect(injected<{ productName: string; subtitle: string }>(brand)).toEqual({
      productName: '测试门户',
      subtitle: `${PORTAL_LOCALE_NAMESPACE}:brandSubtitle`,
    })

    // Official sidebar child seats are undeclared while the V6 column shadows
    // them, so their registrations wait for the declaration instead of failing.
    expect(ledger.injected).toContain('sidebar.brand.name')
    expect(ledger.injected).toContain('sidebar.footer.action')
    expect(ledger.injected).toContain('sidebar.panellist')
    expect(ledger.injected.at(-1)).toBe('sidebar')
    expect(option(registrationsOf(ledger, 'sidebar')[0], 'priority')).toBe(-1)

    // Eight pages are visible without `admin.view`: three core and five public.
    // `capabilities` and `mycaps` moved to the capability plaza package, so the
    // shell registers no placeholder for them.
    expect(registrationsOf(ledger, 'sidebar.panellist')).toHaveLength(8)
    // Every visible page owns a `main` panel, plus the two status panels.
    expect(registrationsOf(ledger, 'main')).toHaveLength(10)
    expect(registrationsOf(ledger, 'sidebar.footer.action')).toHaveLength(1)

    const nav = ctx.get('portalNav', false)
    expect(nav?.pages()).toHaveLength(8)
    expect(nav?.current()?.page.id).toBe('work')
    expect(layout.calls).toEqual(['work'])

    expect(theme.overrides).toEqual([{ source: V6_TOKEN_SOURCE, tokens: V6_TOKENS }])
  })

  it('prefers the fallback page, then the default page, then the built-in home', () => {
    vi.stubGlobal('window', createHashWindow(''))
    const fallback = createContext(['personal.use'])
    apply(fallback.ctx, {
      productName: { get: () => '测试门户' },
      defaultPage: { get: () => 'work' },
      fallbackPage: { get: () => 'tasks' },
    })
    expect(fallback.ctx.get('portalNav', false)?.current()?.page.id).toBe('tasks')

    const builtIn = createContext(['personal.use'])
    apply(builtIn.ctx)
    expect(builtIn.ctx.get('portalNav', false)?.current()?.page.id).toBe('home')
    const brand = registrationsOf(builtIn.ledger, 'sidebar.brand.name')[0]
    expect(injected<{ productName: string }>(brand).productName).toBe('南小宁')
  })

  it('activates without a theme service and without a browser window', () => {
    const { ctx, ledger, layout, theme } = createContext(['personal.use'], false)

    apply(ctx)

    expect(theme.overrides).toEqual([])
    expect(registrationsOf(ledger, 'sidebar')).toHaveLength(1)
    // Without a window the router is inert, so navigation opens nothing.
    injected<{ navigate: (path: string) => void }>(registrationsOf(ledger, 'sidebar')[0]).navigate('/work')
    expect(ctx.get('portalNav', false)?.current()).toBeUndefined()
    expect(layout.calls).toEqual([])
  })

  it('rebuilds the ledger and shows 403 when the principal loses access', () => {
    vi.stubGlobal('window', createHashWindow('#/governance'))
    const { ctx, ledger, layout, auth } = createContext(['personal.use', 'admin.view'])
    apply(ctx)
    expect(ctx.get('portalNav', false)?.current()?.page.id).toBe('governance')
    expect(registrationsOf(ledger, 'sidebar.panellist')).toHaveLength(11)

    auth.setPrincipal(undefined)

    expect(registrationsOf(ledger, 'sidebar.panellist')).toEqual([])
    expect(registrationsOf(ledger, 'sidebar.footer.action')).toEqual([])
    expect(ctx.get('portalNav', false)?.current()).toBeUndefined()
    expect(layout.calls.at(-1)).toBe('portal-403')
  })

  it('shows the status panels the hash router selects', () => {
    const browser = createHashWindow('#/missing')
    vi.stubGlobal('window', browser)
    const { ctx, layout } = createContext(['personal.use'])
    apply(ctx)

    expect(layout.calls).toEqual(['portal-404'])

    browser.setHash('#/governance')
    expect(layout.calls.at(-1)).toBe('portal-403')
  })

  it('releases every registration, dictionary, palette layer and service on teardown', async () => {
    const browser = createHashWindow('')
    vi.stubGlobal('window', browser)
    const { ctx, ledger, layout, locale, theme } = createContext(['personal.use'])
    apply(ctx)
    expect(ctx.get('portalNav', false)).toBeDefined()

    await ctx.fiber.dispose()

    expect(ledger.registrations).toEqual([])
    expect(locale.dictionaries).toEqual([])
    expect(theme.overrides).toEqual([])
    expect(theme.disposals()).toBe(1)
    expect(ctx.get('portalNav', false)).toBeUndefined()
    // The hash listener is gone: a later fragment change routes nothing.
    browser.setHash('#/work')
    expect(layout.calls).toEqual(['home'])
  })
})
