/**
 * Host-entry tests: the volatile configuration references and the inert activation.
 */

import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import { Config, apply } from '../src/index.ts'

describe('portal shell host entry', () => {
  it('resolves every shell field as a volatile reference with its default', () => {
    const config = Config({})

    expect(config.productName?.get()).toBe('南小宁')
    expect(config.defaultPage?.get()).toBe('assistant')
    expect(config.fallbackPage?.get()).toBeUndefined()
  })

  it('keeps the configured shell fields', () => {
    const config = Config({ productName: '测试门户', defaultPage: 'home', fallbackPage: 'work' })

    expect(config.productName?.get()).toBe('测试门户')
    expect(config.defaultPage?.get()).toBe('home')
    expect(config.fallbackPage?.get()).toBe('work')
  })

  it('activates as an inert host plugin', () => {
    const ctx = new Context()
    expect(() => {
      apply(ctx, Config({}))
    }).not.toThrow()
  })
})
