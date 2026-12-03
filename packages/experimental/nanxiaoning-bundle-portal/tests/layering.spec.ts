/**
 * T0-4 layering proof: compose the real profile layers with app-boot's own
 * functions, without booting a Cordis tree or opening a socket.
 *
 * The fixture builds a throwaway installation anchor whose `node_modules`
 * links the three bundle packages exactly as pnpm links a workspace, then
 * asks `loadProfileDirectory` to resolve the profile and `composeEntries` to
 * apply the layers in order (base → web-app → portal → profile).
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { EntryOptions } from '@deepseek-ai/cordis-plugin-loader'
import {
  composeEntries,
  createRuntimeResolution,
  initProfile,
  loadProfileDirectory,
  type Profile,
} from '../../../boot/app-boot/src/profile.ts'
import { NANXIAONING_BUNDLES } from '../../../../scripts/init-nanxiaoning-profile.ts'

/** Repository root, derived from this test file's location. */
const REPO = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../..')

/** The five enterprise domains the portal bundle routes to the json backend. */
const PORTAL_ROUTES = {
  'enterprise-auth': 'json',
  'agent-registry': 'json',
  'tool-catalog': 'json',
  'mcp-governance': 'json',
  'personal-store': 'json',
} as const

/** Absolute directories whose created links are removed before the root. */
interface Fixture {
  readonly root: string
  readonly profileDir: string
  readonly installAnchor: string
  readonly links: readonly string[]
}

const fixtures: Fixture[] = []

afterEach(() => {
  for (const fixture of fixtures.splice(0)) {
    // Unlink junctions/symlinks first so a recursive removal never follows one.
    for (const link of fixture.links) {
      try { unlinkSync(link) } catch { /* the fixture's own link is gone */ }
    }
    rmSync(fixture.root, { recursive: true, force: true })
  }
})

/** Link one directory the way a workspace install exposes it. */
function link(target: string, path: string): void {
  symlinkSync(target, path, process.platform === 'win32' ? 'junction' : 'dir')
}

/**
 * Build an installation anchor plus an initialized profile.
 * @param profilePatch - the profile's own `cordis.patch.yml` contents.
 * @returns the fixture paths, registered for cleanup.
 */
function makeFixture(profilePatch: string): Fixture {
  const root = mkdtempSync(join(tmpdir(), 'nanxiaoning-t0-4-'))
  const installDir = join(root, 'install')
  const modules = join(installDir, 'node_modules')
  mkdirSync(join(modules, '@deepseek-ai'), { recursive: true })
  mkdirSync(join(modules, '@nanxiaoning'), { recursive: true })
  writeFileSync(join(installDir, 'package.json'), `${JSON.stringify({
    name: '@nanxiaoning/t0-4-fixture-install',
    version: '0.0.0',
    private: true,
  }, undefined, 2)}\n`)

  const links = [
    { target: join(REPO, 'packages/bundle/base'), path: join(modules, '@deepseek-ai', 'dsh-base') },
    { target: join(REPO, 'packages/bundle/web-app'), path: join(modules, '@deepseek-ai', 'dsh-web-app') },
    {
      target: join(REPO, 'packages/experimental/nanxiaoning-bundle-portal'),
      path: join(modules, '@nanxiaoning', 'dsh-bundle-portal'),
    },
  ]
  for (const { target, path } of links) link(target, path)

  const profileDir = join(root, 'profiles', 'nanxiaoning')
  initProfile(profileDir, NANXIAONING_BUNDLES)
  writeFileSync(join(profileDir, 'cordis.patch.yml'), profilePatch)

  const fixture: Fixture = {
    root,
    profileDir,
    installAnchor: join(installDir, 'package.json'),
    links: links.map(({ path }) => path),
  }
  fixtures.push(fixture)
  return fixture
}

/** Load the fixture's profile through app-boot. */
function load(fixture: Fixture): Profile {
  return loadProfileDirectory('t0-4', fixture.profileDir, fixture.installAnchor)
}

/** Apply every bundle layer followed by the profile's own patch layer. */
function compose(fixture: Fixture, profile: Profile = load(fixture)): EntryOptions[] {
  return composeEntries([...profile.layers.map(layer => layer.patches), profile.patches])
}

/** Return one composed row or fail the test with the missing id. */
function row(entries: readonly EntryOptions[], id: string): EntryOptions {
  const found = entries.find(entry => entry.id === id)
  if (found === undefined) throw new Error(`composed entries are missing row ${JSON.stringify(id)}`)
  return found
}

/** Read a row's `personaPrefix`, which web-app overrides and the profile layer re-overrides. */
function personaPrefix(entries: readonly EntryOptions[]): string {
  const config = row(entries, 'system-prompt').config as { personaPrefix?: string } | undefined
  return config?.personaPrefix ?? ''
}

describe('nanxiaoning profile layering', () => {
  it('applies base → web-app → portal → profile own patch in order', () => {
    const fixture = makeFixture([
      '- id: system-prompt',
      '  config:',
      '    personaPrefix: PROFILE-LAYER',
      '',
    ].join('\n'))
    const profile = load(fixture)

    expect(profile.skippedBundles).toEqual([])
    expect(profile.layers.map(layer => layer.packageName)).toEqual([...NANXIAONING_BUNDLES])

    // Layer 1 (base) sets the empty persona.
    const baseOnly = composeEntries([profile.layers[0]!.patches])
    expect(personaPrefix(baseOnly)).toBe('')

    // Layer 2 (web-app) replaces the base row's whole config.
    const withWebApp = composeEntries([profile.layers[0]!.patches, profile.layers[1]!.patches])
    expect(personaPrefix(withWebApp)).toContain('coding agent')

    // Layer 3 (portal) appends its enterprise rows and routes storage domains.
    const throughPortal = composeEntries(profile.layers.map(layer => layer.patches))
    expect(personaPrefix(throughPortal)).toContain('coding agent')
    expect(row(throughPortal, 'portal-scaffold').name).toBe('@nanxiaoning/dsh-portal-scaffold')
    expect(row(throughPortal, 'client-portal-scaffold').name).toBe('@nanxiaoning/dsh-client-ui-portal-scaffold')
    expect(throughPortal.slice(-2).map(entry => entry.id)).toEqual(['portal-scaffold', 'client-portal-scaffold'])
    expect(row(throughPortal, 'storage-domain').config).toEqual({ backend: 'json', routes: PORTAL_ROUTES })

    // Layer 4 (profile) wins over web-app for the same id.
    const layered = compose(fixture, profile)
    expect(profile.patches).toHaveLength(1)
    expect(personaPrefix(layered)).toBe('PROFILE-LAYER')
  })

  it('disables one portal row without touching base or web-app rows', () => {
    const fixture = makeFixture([
      '- id: portal-scaffold',
      '  disabled: true',
      '',
    ].join('\n'))
    const entries = compose(fixture)

    expect(row(entries, 'portal-scaffold').disabled).toBe(true)
    expect(row(entries, 'client-portal-scaffold').disabled).not.toBe(true)

    // Rows from the official layers stay present and enabled.
    for (const id of [
      'storage-domain',
      'agent-loop',
      'tools',
      'tool-registry-native',
      'webserver',
      'web-runtime',
      'ui-conversation',
      'api-remotes',
    ]) {
      expect(row(entries, id).disabled).not.toBe(true)
    }
    expect(personaPrefix(entries)).toContain('coding agent')
    expect(row(entries, 'storage-domain').config).toEqual({ backend: 'json', routes: PORTAL_ROUTES })
  })

  it('binds both scaffold rows to the portal bundle through its dependency declarations', async () => {
    const fixture = makeFixture('[]\n')
    const profile = load(fixture)
    const portalDir = profile.layers.find(layer => layer.packageName === '@nanxiaoning/dsh-bundle-portal')?.packageDir
    expect(portalDir).toBeDefined()

    const resolution = await createRuntimeResolution({
      installAnchor: fixture.installAnchor,
      profile,
      home: join(fixture.root, 'home'),
    })
    const bound = new Map(resolution.bundlePlugins.map(plugin => [plugin.name, plugin.bundleDir]))
    expect(bound.get('@nanxiaoning/dsh-portal-scaffold')).toBe(portalDir)
    expect(bound.get('@nanxiaoning/dsh-client-ui-portal-scaffold')).toBe(portalDir)
  }, 30_000)
})
