/**
 * Create or repair the reproducible `nanxiaoning` dsh profile.
 *
 * A profile is a runtime directory under `$DSH_HOME/profiles/<name>`, not a
 * workspace package. Its `package.json` carries the ordered
 * `dsh.profile.bundles` list and its `cordis.patch.yml` is the user layer
 * applied after every bundle layer. This script reuses app-boot's profile
 * format instead of inventing one: `initProfile` creates the manifest, the
 * empty user patch layer, and the pnpm settings out-of-tree plugins need;
 * this script only enforces the fixed layer order
 * `dsh-base → dsh-web-app → dsh-bundle-portal` on later runs.
 *
 * Bundles resolve from the dsh installation first and the profile directory
 * second, so a repository checkout resolves them once pnpm has linked this
 * workspace. The profile keeps `dependencies` empty, as every shipped template
 * does; install a published portal bundle with
 * `dsh plugin --profile nanxiaoning add @nanxiaoning/dsh-bundle-portal`.
 *
 * Usage: `npx tsx scripts/init-nanxiaoning-profile.ts [--home <dir>]`
 * @module scripts/init-nanxiaoning-profile
 */

import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  initProfile,
  readProfileManifest,
  resolveProfileDir,
  writeProfileManifest,
  type ProfileManifest,
} from '../packages/boot/app-boot/src/profile.ts'
import { resolveDshHome } from '../packages/util/home-paths/src/index.ts'

/**
 * The enterprise profile's bundle layers, in application order.
 * The first two are installation-owned official bundles; the last is the
 * enterprise patch layer. This list is the single source of truth for the
 * profile initializer and for the layering test.
 */
export const NANXIAONING_BUNDLES = [
  '@deepseek-ai/dsh-base',
  '@deepseek-ai/dsh-web-app',
  '@nanxiaoning/dsh-bundle-portal',
] as const

/** Outcome of {@link initNanxiaoningProfile}. */
export interface InitNanxiaoningProfileResult {
  /** Absolute profile directory. */
  readonly dir: string
  /** Bundle layers written into the manifest, in application order. */
  readonly bundles: readonly string[]
  /** Whether a pre-existing manifest had a different bundle list and was rewritten. */
  readonly bundlesUpdated: boolean
}

/** Return whether two bundle lists hold the same names in the same order. */
function sameBundles(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((name, index) => name === right[index])
}

/** Return `manifest` with `dsh.profile.bundles` replaced, preserving every other field. */
function withBundles(manifest: ProfileManifest, bundles: readonly string[]): ProfileManifest {
  return {
    ...manifest,
    dsh: {
      ...manifest.dsh,
      profile: {
        ...manifest.dsh?.profile,
        bundles: [...bundles],
      },
    },
  }
}

/**
 * Initialize (or repair) the `nanxiaoning` profile under one Harness home.
 * Existing files are otherwise left untouched, so re-running keeps a user's
 * own patch layer. A manifest whose bundle list differs is rewritten to the
 * fixed order.
 * @param home - Harness home holding `profiles/`; defaults to `resolveDshHome()`.
 * @returns the profile directory and the bundle list now in force.
 */
export function initNanxiaoningProfile(home: string = resolveDshHome()): InitNanxiaoningProfileResult {
  const dir = resolveProfileDir('nanxiaoning', resolve(home))
  initProfile(dir, NANXIAONING_BUNDLES)
  const manifest = readProfileManifest('init-nanxiaoning-profile', dir)
  const current = manifest.dsh?.profile?.bundles ?? []
  const bundlesUpdated = !sameBundles(current, NANXIAONING_BUNDLES)
  if (bundlesUpdated) writeProfileManifest(dir, withBundles(manifest, NANXIAONING_BUNDLES))
  return { dir, bundles: NANXIAONING_BUNDLES, bundlesUpdated }
}

/** Command-line usage text. */
function usage(): string {
  return [
    'Usage: npx tsx scripts/init-nanxiaoning-profile.ts [--home <dir>]',
    '',
    'Creates $DSH_HOME/profiles/nanxiaoning with the fixed bundle order',
    'dsh-base -> dsh-web-app -> dsh-bundle-portal and an empty user patch layer.',
    '',
  ].join('\n')
}

/**
 * Parse arguments and initialize the profile.
 * @param argv - arguments after the script path.
 * @returns the process exit code.
 */
export function main(argv: readonly string[] = process.argv.slice(2)): number {
  let home: string | undefined
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--help' || arg === '-h') {
      process.stdout.write(usage())
      return 0
    }
    if (arg === '--home') {
      const value = argv[index + 1]
      if (value === undefined) throw new Error(`--home requires a directory\n${usage()}`)
      home = value
      index += 1
      continue
    }
    if (arg?.startsWith('--home=')) {
      home = arg.slice('--home='.length)
      continue
    }
    throw new Error(`unknown argument ${JSON.stringify(arg)}\n${usage()}`)
  }
  const result = initNanxiaoningProfile(home)
  process.stdout.write([
    `profile: ${result.dir}`,
    `bundles: ${result.bundles.join(' -> ')}`,
    result.bundlesUpdated ? 'manifest: bundle list rewritten to the fixed order' : 'manifest: bundle list already current',
    'patch layer: cordis.patch.yml (created empty on first run, never overwritten)',
    '',
    'next: dsh --profile nanxiaoning web (the bundle must be linked by pnpm first)',
    '',
  ].join('\n'))
  return 0
}

// Run only when executed as a script; importing this module is side-effect free.
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main()
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  }
}
