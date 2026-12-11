// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AuthFooter,
  BrandName,
  ForbiddenPage,
  NotFoundPage,
  PlaceholderPage,
  PortalMenuIcon,
  PortalStatusPage,
} from '../src/client/components.tsx'
import { zh } from '../src/client/locales.ts'
import type { PortalTranslate } from '../src/client/locales.ts'
import { page, principal } from './fakes.client.ts'

afterEach(cleanup)

const t: PortalTranslate = key => zh[key]

describe('BrandName', () => {
  it('renders the product name over its subtitle', () => {
    const view = render(<BrandName productName="南小宁" subtitle={t('brandSubtitle')} />)

    const brand = view.container.querySelector('[data-portal-brand="南小宁"]')
    expect(brand).not.toBeNull()
    expect(brand?.textContent).toContain('南小宁')
    expect(brand?.textContent).toContain(zh.brandSubtitle)
  })
})

describe('PortalMenuIcon', () => {
  it('renders the descriptor icon component and routes clicks through onOpen', () => {
    const onOpen = vi.fn()
    const view = render(<PortalMenuIcon page={page({ id: 'personal', path: '/personal', icon: () => null })} onOpen={onOpen} />)

    const glyph = view.container.querySelector('[data-portal-menu="personal"]')
    expect(glyph?.getAttribute('data-active')).toBeNull()
    fireEvent.click(glyph as Element)

    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('falls back to the label initial and marks the active row', () => {
    const view = render(<PortalMenuIcon page={page({ id: 'personal', path: '/personal', labelKey: 'nav' })} onOpen={() => {}} active />)

    const glyph = view.container.querySelector('[data-portal-menu="personal"]')
    expect(glyph?.getAttribute('data-active')).toBe('true')
    expect(glyph?.textContent).toBe('N')
  })
})

describe('AuthFooter', () => {
  it('shows the identity with its roles and signs out on click', () => {
    const onLogout = vi.fn()
    const view = render(<AuthFooter displayName="测试用户" roles={['it', 'clerk']} onLogout={onLogout} />)

    const button = view.getByRole('button')
    expect(button.textContent).toBe('测试用户 (it, clerk)')
    fireEvent.click(button)

    expect(onLogout).toHaveBeenCalledTimes(1)
  })

  it('shows the bare identity without roles', () => {
    const view = render(<AuthFooter displayName="测试用户" roles={[]} onLogout={() => {}} />)

    expect(view.getByRole('button').textContent).toBe('测试用户')
  })
})

describe('status pages', () => {
  it('renders a status panel', () => {
    const view = render(<PortalStatusPage title="403" detail="无权访问此页面" />)

    expect(view.container.querySelector('[data-portal-status="403"]')).not.toBeNull()
    expect(view.getByRole('heading', { level: 1 }).textContent).toBe('403')
  })

  it('renders the forbidden and not-found panels from the dictionary', () => {
    const forbidden = render(<ForbiddenPage t={t} />)
    expect(forbidden.getByText(zh.statusForbiddenDetail)).toBeTruthy()
    forbidden.unmount()

    const missing = render(<NotFoundPage t={t} />)
    expect(missing.getByText(zh.statusNotFoundDetail)).toBeTruthy()
  })
})

describe('PlaceholderPage', () => {
  it('renders the page label as its heading', () => {
    const view = render(<PlaceholderPage
      page={page({ id: 'personal', path: '/personal', labelKey: 'nav' })}
      principal={principal([], ['it'])}
      params={{}}
      navigate={() => {}}
    />)

    expect(view.container.querySelector('[data-portal-page="personal"]')).not.toBeNull()
    expect(view.getByRole('heading', { level: 1 }).textContent).toBe('nav')
  })
})
