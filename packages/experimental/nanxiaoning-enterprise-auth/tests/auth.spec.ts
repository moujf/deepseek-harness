import { describe, expect, it } from 'vitest'
import EnterpriseAuth from '../src/index.ts'

describe('enterprise-auth skeleton', () => {
  it('exports a Typert Remote service class as its default export', () => {
    expect(typeof EnterpriseAuth).toBe('function')
  })
})
