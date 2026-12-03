import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import PortalScaffold from '../src/index.ts'

describe('portal scaffold host package', () => {
  it('exports a Typert Remote service class as its default export', () => {
    expect(typeof PortalScaffold).toBe('function')
  })

  it('declares the generated Typert faces the build publishes', () => {
    const manifest = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as { exports: Record<string, { default?: string }> }
    expect(manifest.exports['./typert']?.default).toBe('./lib/typert.host.js')
    expect(manifest.exports['./remote']?.default).toBe('./lib/typert.remote-client.js')
  })
})
