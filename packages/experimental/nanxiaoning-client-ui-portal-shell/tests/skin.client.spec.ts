/**
 * V6 skin tests: the palette the shell applies through the official theme-token
 * interface, and the structural lookup that tolerates a missing theme service.
 */

import { describe, expect, it } from 'vitest'
import { V6_SIDEBAR_FILL, V6_TOKEN_SOURCE, V6_TOKENS, readThemeFace } from '../src/client/v6-skin.ts'
import { createTheme } from './fakes.client.ts'

describe('v6 skin tokens', () => {
  it('carries the reference palette on both schemes', () => {
    expect(V6_TOKEN_SOURCE).toBe('nanxiaoning-v6')
    expect(V6_TOKENS['--dsw-alias-bg-base']).toEqual({ light: '#f4f7fc', dark: '#f4f7fc' })
    expect(V6_TOKENS['--dsw-specific-sidebar-fill']?.light).toBe(V6_SIDEBAR_FILL)
    expect(V6_SIDEBAR_FILL).toContain('linear-gradient')
    expect(V6_TOKENS['--dsw-alias-border-l3']?.light).toBe('#e8eef6')
    expect(V6_TOKENS['--dsw-radius-md']?.light).toBe('7px')
  })

  it('defines every token for the light and the dark scheme alike', () => {
    const entries = Object.entries(V6_TOKENS)

    expect(entries).toHaveLength(8)
    expect(entries.every(([, modes]) => modes.light === modes.dark)).toBe(true)
  })
})

describe('readThemeFace', () => {
  it('ignores a context without a service lookup', () => {
    expect(readThemeFace({})).toBeUndefined()
  })

  it('ignores an absent, a primitive and a null service', () => {
    expect(readThemeFace({ get: () => undefined })).toBeUndefined()
    expect(readThemeFace({ get: () => 'nope' })).toBeUndefined()
    expect(readThemeFace({ get: () => null })).toBeUndefined()
  })

  it('ignores a service without an overrideTokens function', () => {
    expect(readThemeFace({ get: () => ({ overrideTokens: 'nope' }) })).toBeUndefined()
  })

  it('returns the theme service itself when it can override tokens', () => {
    const theme = createTheme().theme

    expect(readThemeFace({ get: () => theme })).toBe(theme)
  })
})
