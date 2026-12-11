import { describe, expect, it } from 'vitest'
import { PORTAL_PAGE_ICONS, V6_ICON_PATHS, pageIconOf } from '../src/client/icons.ts'

describe('pageIconOf', () => {
  it('resolves a known page icon', () => {
    expect(pageIconOf('home')).toBe('grid')
    expect(pageIconOf('tasks')).toBe('flow')
    expect(pageIconOf('personal-settings')).toBe('settings')
  })

  it('falls back to the prototype default for an unknown page', () => {
    expect(pageIconOf('missing')).toBe('grid')
  })
})

describe('icon data', () => {
  it('names only icons the set draws', () => {
    for (const name of Object.values(PORTAL_PAGE_ICONS)) {
      expect(V6_ICON_PATHS[name]).toBeTypeOf('string')
    }
  })
})
