/**
 * Locating and launching the Trae desktop application. The provider only
 * needs Trae running with the delegating workspace open; once launched the
 * application is reused across runs and outlives any single one.
 *
 * @module @deepseek-ai/dsh-subagent-trae/trae-app
 */

import { spawn } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { delimiter, join } from 'node:path'

/** One candidate executable with its platform origin, for diagnostics. */
export interface TraeExecutableCandidate {
  readonly source: 'configured' | 'default-path'
  readonly path: string
}

/** Expand a `${VAR}` environment reference against the current process. */
function expandEnvReference(candidate: string): string {
  return candidate.replace(/\$\{(\w+)\}/g, (whole, name: string) => {
    const value = process.env[name]
    return value === undefined ? whole : value
  })
}

/**
 * Whether `path` is an existing executable file the current user can run.
 * @param path - Candidate file path.
 * @returns Existence and executability.
 */
function isExecutableFile(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/**
 * Resolve a bare command name against `PATH` (no shell, no `which`).
 * @param name - Bare command name (e.g. `trae-cn`).
 * @returns The first existing `PATH` match, or `undefined`.
 */
function resolveOnPath(name: string): string | undefined {
  const pathValue = process.env.PATH
  if (pathValue === undefined) return undefined
  for (const dir of pathValue.split(delimiter)) {
    if (dir.length === 0) continue
    const candidate = join(dir, name)
    if (isExecutableFile(candidate)) return candidate
  }
  return undefined
}

/**
 * Platform-specific default candidate paths, tried in order.
 * @returns Ordered candidates referencing the known Trae install layouts.
 */
function defaultCandidates(): readonly TraeExecutableCandidate[] {
  switch (process.platform) {
    case 'win32':
      return [
        '${LOCALAPPDATA}/Programs/Trae CN/Trae CN.exe',
        '${LOCALAPPDATA}/Programs/Trae/Trae.exe',
        '${ProgramFiles}/Trae CN/Trae CN.exe',
        '${ProgramFiles}/Trae/Trae.exe',
      ].map(path => ({
        source: 'default-path' as const,
        path: expandEnvReference(path),
      }))
    case 'darwin':
      return [
        '/Applications/Trae CN.app/Contents/MacOS/Trae CN',
        '/Applications/Trae.app/Contents/MacOS/Trae',
      ].map(path => ({ source: 'default-path' as const, path }))
    case 'linux':
      return ['trae-cn', 'trae'].flatMap((name) => {
        const resolved = resolveOnPath(name)
        return resolved === undefined ? [] : [{ source: 'default-path' as const, path: resolved }]
      })
    default:
      return []
  }
}

/**
 * Resolve the Trae desktop executable. An explicit configuration is required
 * to exist (misconfiguration fails loud); default discovery merely yields no
 * match so the caller can report an actionable setup message at start time.
 * @param configured - Explicit executable path from configuration, if any.
 * @returns The first existing candidate.
 * @throws When an explicitly configured path does not exist or is not runnable.
 */
export function resolveTraeExecutable(configured: string | undefined): TraeExecutableCandidate | undefined {
  if (configured !== undefined) {
    if (!isExecutableFile(configured)) {
      throw new Error(
        `subagent-trae: configured traeExecutable does not exist or is not runnable: ${configured}`,
      )
    }
    return { source: 'configured', path: configured }
  }
  return defaultCandidates().find(candidate => isExecutableFile(candidate.path))
}

/** The actionable message when no Trae installation was found. */
export const TRAE_NOT_FOUND_MESSAGE = [
  'subagent-trae: could not locate the Trae desktop application.',
  'Install Trae CN (or international Trae), or set the subagent-trae `traeExecutable`',
  'configuration to the full path of the installed executable.',
].join(' ')

/**
 * Launch Trae detached on the given workspace directory. Deliberately not
 * routed through the `dsh-subprocess` seam: that seam owns its children's
 * teardown, while a desktop IDE must keep running — and keep serving the
 * bridge — after the dispatching run's disposal.
 * @param executable - Resolved Trae executable path.
 * @param cwd - Workspace directory Trae opens.
 * @param env - Extra environment entries layered over the parent environment.
 * @returns The detached child's pid, for diagnostics.
 */
export function launchTraeDetached(
  executable: string,
  cwd: string,
  env: Readonly<Record<string, string>>,
): number {
  const child = spawn(executable, [cwd], {
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, ...env },
  })
  child.unref()
  return child.pid ?? -1
}
