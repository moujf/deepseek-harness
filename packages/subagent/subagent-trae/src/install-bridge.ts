/**
 * Installing the bridge extension into Trae. Trae (a VS Code fork) loads user
 * extensions through its extensions index, so the supported path packages the
 * shipped extension as a `.vsix` and hands it to Trae's own CLI
 * (`--install-extension`); a plain folder copy is the fallback for
 * environments without the CLI and still needs one Trae window reload.
 *
 * @module @deepseek-ai/dsh-subagent-trae/install-bridge
 */

import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Facts about the bridge extension shipped inside this package. */
export interface BridgeExtensionManifest {
  readonly publisher: string
  readonly name: string
  readonly version: string
}

/** Directory of the shipped bridge extension source (package-local asset). */
export const BRIDGE_SOURCE_DIR = fileURLToPath(new URL('../bridge/extension/', import.meta.url))

/** Inputs for one installation attempt. */
export interface BridgeInstallOptions {
  /** Trae's user extensions directory. */
  readonly extensionsDir: string
  /**
   * One CLI invocation that installs a `.vsix` (command plus leading
   * arguments); `undefined` skips the CLI path.
   */
  readonly cli?: { readonly command: string; readonly args: readonly string[] } | undefined
}

/**
 * Read the shipped bridge manifest.
 * @returns Publisher, name, and version of the bundled extension.
 * @throws When the shipped manifest is missing (a broken package).
 */
export function readBridgeManifest(): BridgeExtensionManifest {
  const manifest = JSON.parse(
    readFileSync(join(BRIDGE_SOURCE_DIR, 'package.json'), 'utf8'),
  ) as Partial<BridgeExtensionManifest>
  if (
    typeof manifest.publisher !== 'string'
    || typeof manifest.name !== 'string'
    || typeof manifest.version !== 'string'
  ) {
    throw new Error('subagent-trae: the shipped bridge extension manifest is incomplete')
  }
  return {
    publisher: manifest.publisher,
    name: manifest.name,
    version: manifest.version,
  }
}

/** Fully qualified installed directory name for one manifest. */
function installedDirName(manifest: BridgeExtensionManifest): string {
  return `${manifest.publisher}.${manifest.name}-${manifest.version}`
}

/** Whether an installed bridge directory holds a loadable extension. */
function isLoadable(target: string): boolean {
  return existsSync(join(target, 'package.json')) && existsSync(join(target, 'main.js'))
}

/**
 * Package the shipped extension as a `.vsix` (a zip with the standard
 * content types, an extension manifest, and the extension payload).
 * @returns The path of the built package.
 * @throws When the zip step fails.
 */
function buildVsix(): string {
  const manifest = readBridgeManifest()
  const staging = mkdtempSync(join(tmpdir(), 'dsh-trae-bridge-vsix-'))
  cpSync(BRIDGE_SOURCE_DIR, join(staging, 'extension'), { recursive: true })
  writeFileSync(join(staging, '[Content_Types].xml'), [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="json" ContentType="application/json"/>',
    '<Default Extension="js" ContentType="application/javascript"/>',
    '<Default Extension="vsixmanifest" ContentType="text/xml"/>',
    '</Types>',
  ].join('\n'))
  writeFileSync(join(staging, 'extension.vsixmanifest'), [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">',
    '<Metadata>',
    `<Identity Language="en-US" Id="${manifest.name}" Version="${manifest.version}" Publisher="${manifest.publisher}"/>`,
    '<DisplayName>DeepSeek Harness Trae Bridge</DisplayName>',
    '</Metadata>',
    '</PackageManifest>',
  ].join('\n'))
  const vsix = join(staging, `${manifest.publisher}.${manifest.name}-${manifest.version}.vsix`)
  const script = 'Add-Type -AssemblyName System.IO.Compression.FileSystem; '
    + `[System.IO.Compression.ZipFile]::CreateFromDirectory('${staging.replace(/'/g, "''")}', '${vsix.replace(/'/g, "''")}')`
  const zip = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide: true,
    encoding: 'utf8',
  })
  if (zip.status !== 0 || !existsSync(vsix)) {
    throw new Error(`subagent-trae: building the bridge vsix failed: ${zip.stderr.trim() || 'unknown zip error'}`)
  }
  return vsix
}

/**
 * Ensure the shipped bridge version is installed. Older copies of the same
 * extension are removed after a successful copy so exactly one version
 * remains; directories of other extensions are never touched.
 * @param options - Extensions directory and the optional CLI invocation.
 * @returns `'already'` when the same version was present, `'installed'` otherwise.
 */
export function installBridge(options: BridgeInstallOptions): 'already' | 'installed' {
  const manifest = readBridgeManifest()
  const target = join(options.extensionsDir, installedDirName(manifest))
  if (isLoadable(target)) return 'already'
  if (options.cli !== undefined) {
    const vsix = buildVsix()
    const install = spawnSync(options.cli.command, [...options.cli.args, '--install-extension', vsix], {
      windowsHide: true,
      encoding: 'utf8',
      timeout: 120_000,
    })
    if (install.status === 0 && isLoadable(target)) return 'installed'
    rmSync(vsix, { force: true })
    // Fall through to the folder copy: a CLI that cannot install (broken
    // layout, concurrent update) still leaves a loadable copy for the next
    // window reload.
  }
  cpSync(BRIDGE_SOURCE_DIR, target, { recursive: true })
  if (!isLoadable(target)) {
    throw new Error(`subagent-trae: bridge copy into ${target} is not a loadable extension`)
  }
  const prefix = `${manifest.publisher}.${manifest.name}-`
  for (const entry of readdirSync(options.extensionsDir)) {
    if (entry.startsWith(prefix) && entry !== installedDirName(manifest)) {
      rmSync(join(options.extensionsDir, entry), { recursive: true, force: true })
    }
  }
  return 'installed'
}

/**
 * Resolve the Trae CLI invocation that installs extensions, derived from the
 * desktop executable: every VS Code fork runs `resources/app/out/cli.js`
 * under its own binary through `ELECTRON_RUN_AS_NODE`.
 * @param executable - The resolved Trae desktop executable.
 * @returns The CLI command and leading arguments, or `undefined` when the
 *   CLI entry point does not exist for this layout.
 */
export function traeCliInvocation(executable: string): { command: string; args: readonly string[] } | undefined {
  const base = process.platform === 'darwin'
    ? join(dirname(executable), '..', 'Resources', 'app')
    : join(dirname(executable), 'resources', 'app')
  const cliJs = join(base, 'out', 'cli.js')
  if (!existsSync(cliJs)) return undefined
  return {
    command: executable,
    args: [cliJs],
  }
}
