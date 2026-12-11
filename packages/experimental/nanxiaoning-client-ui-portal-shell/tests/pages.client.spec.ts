import { describe, expect, it } from 'vitest'
import { PORTAL_LOCALE_NAMESPACE, zh } from '../src/client/locales.ts'
import type { PortalTranslate } from '../src/client/locales.ts'
import { createSkeletonPages } from '../src/client/pages.ts'
import { page } from './fakes.client.ts'

const t: PortalTranslate = key => zh[key]
const labelOf = (descriptor: ReturnType<typeof page>): string => `${descriptor.locale}:${descriptor.labelKey}`

describe('createSkeletonPages', () => {
  const pages = createSkeletonPages({ t, labelOf })

  it('registers the three core demo pages first', () => {
    expect(pages.slice(0, 3).map(descriptor => descriptor.id)).toEqual(['home', 'work', 'tasks'])
    expect(pages.slice(0, 3).map(descriptor => descriptor.path)).toEqual(['/home', '/work', '/tasks'])
    expect(pages.slice(0, 3).map(descriptor => descriptor.order)).toEqual([1, 2, 4])
    expect(pages.slice(0, 3).every(descriptor => descriptor.group === 'core')).toBe(true)
  })

  it('leaves the assistant page to its own package', () => {
    expect(pages.some(descriptor => descriptor.id === 'assistant')).toBe(false)
  })

  it('fills the public group with pending pages', () => {
    const publicPages = pages.filter(descriptor => descriptor.group === 'public')
    expect(publicPages.map(descriptor => descriptor.id)).toEqual([
      'quick', 'knowledge', 'data', 'employees', 'personal-settings',
    ])
    expect(publicPages.map(descriptor => descriptor.order)).toEqual([20, 23, 24, 25, 26])
    expect(publicPages.at(-1)?.path).toBe('/personal/settings')
  })

  it('leaves the capability plaza pages to their own package', () => {
    // The plaza package registers `capabilities` and `mycaps`; a placeholder
    // here would collide on page id at registration time.
    expect(pages.some(descriptor => descriptor.id === 'capabilities')).toBe(false)
    expect(pages.some(descriptor => descriptor.id === 'mycaps')).toBe(false)
  })

  it('restricts the governance pages to the IT role', () => {
    const adminPages = pages.filter(descriptor => descriptor.group === 'admin')
    expect(adminPages.map(descriptor => descriptor.id)).toEqual(['governance', 'edgegov', 'manage'])
    expect(adminPages.every(descriptor => descriptor.roles?.join() === 'it')).toBe(true)
    expect(pages.filter(descriptor => descriptor.group !== 'admin').every(descriptor => descriptor.roles === undefined)).toBe(true)
  })

  it('gives every page the portal namespace, a label key, and a component', () => {
    for (const descriptor of pages) {
      expect(descriptor.locale).toBe(PORTAL_LOCALE_NAMESPACE)
      expect(descriptor.labelKey).toBeTypeOf('string')
      expect(descriptor.component).toBeTypeOf('function')
    }
  })

  it('shares one pending component across the unbuilt pages', () => {
    const pending = pages.find(descriptor => descriptor.id === 'quick')?.component
    expect(pages.filter(descriptor => descriptor.group !== 'core').every(descriptor => descriptor.component === pending)).toBe(true)
    expect(pages.find(descriptor => descriptor.id === 'home')?.component).not.toBe(pending)
  })
})
