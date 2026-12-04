import { describe, expect, it } from 'vitest'
import { inject } from '../src/index.ts'

describe('portal task cards Host face', () => {
  it('requires the official action-card and skill registries', () => {
    expect(inject).toEqual(['actionCards', 'skills'])
  })
})
