import { describe, expect, it } from 'vitest'
import Service from '../src/index.ts'

describe('mcp-governance skeleton', () => {
  it('exports a Typert Remote service class as its default export', () => {
    expect(typeof Service).toBe('function')
  })
})
