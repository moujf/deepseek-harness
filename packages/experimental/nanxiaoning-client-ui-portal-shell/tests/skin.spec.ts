/**
 * V6 skin tests: the theme-token override applied on activation and the
 * two-line sidebar brand.
 *
 * The package deliberately links no React DOM, so the brand is inspected as a
 * React element tree instead of being rendered.
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { ReactElement, ReactNode } from 'react'
import { isValidElement } from 'react'
import { describe, expect, it } from 'vitest'
import { BrandName, BRAND_SUBTITLE, apply } from '../src/client/index.ts'
import type { BrandNameProps } from '../src/client/index.ts'
import { V6_SIDEBAR_FILL, V6_TOKEN_SOURCE, V6_TOKENS, readThemeFace } from '../src/client/v6-skin.ts'
import { createAuth, createLayout, createSlots, createTheme, fakeLocale, principal } from './fakes.ts'

/**
 * Collect every text leaf of a React element tree.
 * @param node - element, array, or primitive.
 * @returns the concatenated text children.
 */
function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join(' ')
  if (isValidElement(node)) return textOf((node as ReactElement<{ children?: ReactNode }>).props.children)
  return ''
}

/**
 * Call the brand component as a plain function so its returned element tree can
 * be inspected without a DOM. The package links no React DOM by design.
 * @param props - brand props.
 * @returns the element the component returns.
 */
function callBrand(props: BrandNameProps): ReactElement<Record<string, unknown>> {
  const render = BrandName as unknown as (brandProps: BrandNameProps) => ReactElement<Record<string, unknown>>
  return render(props)
}

/**
 * Build a minimal client context around the shared fakes, with an effect runner
 * that records the disposers so cleanup can be exercised.
 * @param theme - fake theme service, or undefined for a host without one.
 * @returns the context, the theme fake, and the recorded effect disposers.
 */
function createContext(theme: ReturnType<typeof createTheme> | undefined) {
  const ledger = createSlots()
  const layout = createLayout()
  const auth = createAuth(principal(['personal.use', 'portal.enter']))
  const disposers: Array<() => void> = []
  const ctx = {
    slots: ledger.slots,
    locale: fakeLocale,
    layout,
    portalAuth: auth.auth,
    effect(fn: () => unknown) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose as () => void)
      return () => {}
    },
    reflect: { provide: () => () => {} },
    get: (name: string) => (name === 'theme' ? theme?.theme : undefined),
  }
  return { ctx: ctx as unknown as ClientContext, ledger, theme, disposers }
}

describe('v6 skin tokens', () => {
  it('carries the reference palette on both schemes', () => {
    expect(V6_TOKEN_SOURCE).toBe('nanxiaoning-v6')
    expect(V6_TOKENS['--dsw-alias-bg-base']).toEqual({ light: '#f4f7fc', dark: '#f4f7fc' })
    expect(V6_TOKENS['--dsw-specific-sidebar-fill']?.light).toBe(V6_SIDEBAR_FILL)
    expect(V6_SIDEBAR_FILL).toContain('linear-gradient')
    expect(V6_TOKENS['--dsw-alias-border-l3']?.light).toBe('#e8eef6')
    expect(V6_TOKENS['--dsw-radius-md']?.light).toBe('7px')
  })

  it('overrides the tokens on activation and removes them on disposal', () => {
    const fake = createTheme()
    const { ctx, disposers } = createContext(fake)

    apply(ctx)

    expect(fake.overrides).toHaveLength(1)
    expect(fake.overrides[0]?.source).toBe(V6_TOKEN_SOURCE)
    expect(fake.overrides[0]?.tokens).toBe(V6_TOKENS)

    for (const dispose of [...disposers].reverse()) dispose()
    expect(fake.disposals()).toBe(1)
    expect(fake.overrides).toHaveLength(0)
  })

  it('activates without a theme service', () => {
    const { ctx, ledger } = createContext(undefined)

    apply(ctx)

    // The shell still registers its slots; only the palette is skipped.
    expect(ledger.registrations.some(record => record.options.name === 'sidebar.brand.name')).toBe(true)
  })
})

describe('readThemeFace', () => {
  it('ignores malformed services', () => {
    expect(readThemeFace({})).toBeUndefined()
    expect(readThemeFace({ get: () => ({ overrideTokens: 'nope' }) })).toBeUndefined()
    expect(readThemeFace({ get: () => ({ overrideTokens: () => {} }) })).toBeDefined()
  })
})

describe('brand', () => {
  it('renders the product name over its subtitle', () => {
    const element = callBrand({ productName: '南小宁' })
    expect(element.props['data-portal-brand']).toBe('南小宁')
    const text = textOf(element)
    expect(text).toContain('南小宁')
    expect(text).toContain(BRAND_SUBTITLE)
  })
})
