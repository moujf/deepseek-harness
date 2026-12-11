import { describe, expect, it } from 'vitest'
import type { PortalPageDescriptor } from '@nanxiaoning/dsh-portal-contract/types'
import {
  FORBIDDEN_PATH,
  NOT_FOUND_PATH,
  parseHashRoute,
  resolveRoute,
} from '../src/client/routing.ts'
import { page } from './fakes.client.ts'

const pages: readonly PortalPageDescriptor[] = [
  page({ id: 'personal', path: '/personal', permission: 'personal.use' }),
  page({ id: 'admin-agents', path: '/admin/agents', group: 'admin' }),
]

const allowAll = (): boolean => true
const allowPersonalOnly = (candidate: PortalPageDescriptor): boolean => candidate.id === 'personal'

describe('parseHashRoute', () => {
  it('parses paths with and without the leading hash', () => {
    expect(parseHashRoute('#/agents')).toEqual({ path: '/agents', params: {} })
    expect(parseHashRoute('/agents')).toEqual({ path: '/agents', params: {} })
  })

  it('decodes query parameters, valueless flags, and empty pairs', () => {
    expect(parseHashRoute('#/agents?tab=mine&q=a%20b')).toEqual({
      path: '/agents',
      params: { tab: 'mine', q: 'a b' },
    })
    expect(parseHashRoute('#/agents?flag&&tab=mine')).toEqual({
      path: '/agents',
      params: { flag: '', tab: 'mine' },
    })
  })

  it('returns undefined for empty or relative locations', () => {
    expect(parseHashRoute('')).toBeUndefined()
    expect(parseHashRoute('#')).toBeUndefined()
    expect(parseHashRoute('agents')).toBeUndefined()
  })

  it('keeps malformed escapes verbatim', () => {
    expect(parseHashRoute('#/x?q=%E0%A4%A')).toEqual({ path: '/x', params: { q: '%E0%A4%A' } })
  })
})

describe('resolveRoute', () => {
  it('maps a known and visible path to its page', () => {
    const result = resolveRoute('/personal', pages, allowAll)
    expect(result.kind).toBe('page')
    if (result.kind === 'page') expect(result.page.id).toBe('personal')
  })

  it('maps an unknown path to 404', () => {
    expect(resolveRoute('/missing', pages, allowAll)).toEqual({ kind: 'not-found' })
  })

  it('maps an invisible page to 403', () => {
    expect(resolveRoute('/admin/agents', pages, allowPersonalOnly)).toEqual({ kind: 'forbidden' })
  })

  it('treats the status paths as terminal routes', () => {
    expect(resolveRoute(FORBIDDEN_PATH, pages, allowAll)).toEqual({ kind: 'forbidden' })
    expect(resolveRoute(NOT_FOUND_PATH, pages, allowAll)).toEqual({ kind: 'not-found' })
  })
})
