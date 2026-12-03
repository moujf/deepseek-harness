/**
 * Profile-named Trae one-shot subagent provider. Every accepted run ensures
 * the loopback bridge extension is installed in the local Trae application,
 * dispatches the task through that bridge, and returns the delegated agent's
 * final answer. Trae itself is never started headless: the desktop window is
 * shared state that the run reuses and never tears down.
 *
 * @module @deepseek-ai/dsh-subagent-trae
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { MAX_TIMER_DELAY_MS } from '@deepseek-ai/dsh-timeout'
import { assertPositiveFinite } from '@deepseek-ai/dsh-subagent'
import { TraeProvider } from './provider.ts'
import { resolveTraeExecutable } from './trae-app.ts'

export const name = 'subagent-trae'
export const inject = ['subagents']

const DEFAULT_PROVIDER_NAME = 'trae'
const DEFAULT_TRAE_DATA_FOLDER = '.trae-cn'
const DEFAULT_RUN_TIMEOUT_MS = 900_000
const DEFAULT_LAUNCH_TIMEOUT_MS = 120_000

/** Deployment-owned application, bridge, and timing settings. */
export interface Config {
  /** Provider name on `ctx.subagents` (default `trae`). */
  providerName?: string
  /** Full path of the Trae desktop executable; omitted to auto-discover. */
  traeExecutable?: string
  /**
   * Trae data folder name under the user home directory holding the
   * extensions and bridge directories (`.trae-cn` for Trae CN, `.trae` for
   * international Trae).
   */
  traeDataFolder?: string
  /** Whether a missing or outdated bridge is installed automatically. */
  autoInstallBridge?: boolean
  /** Total wall bound of one dispatched run in milliseconds. */
  runTimeoutMs?: number
  /** Wait budget for Trae to start serving the bridge after a launch. */
  launchTimeoutMs?: number
  /** Explicit environment entries layered onto the launched Trae application. */
  env?: Record<string, string>
}

export const Config: z<Config> = z.object({
  providerName: z.string().min(1).default(DEFAULT_PROVIDER_NAME),
  traeExecutable: z.string().min(1),
  traeDataFolder: z.string().min(1).default(DEFAULT_TRAE_DATA_FOLDER),
  autoInstallBridge: z.boolean().default(true),
  runTimeoutMs: z.number().default(DEFAULT_RUN_TIMEOUT_MS),
  launchTimeoutMs: z.number().default(DEFAULT_LAUNCH_TIMEOUT_MS),
  env: z.dict(z.string()).default({}),
})

type ResolvedConfig = Omit<Required<Config>, 'traeExecutable' | 'env'>
  & Pick<Config, 'traeExecutable'>
  & { env: Record<string, string> }

/**
 * Register one Profile-named Trae provider.
 * @param ctx - context carrying the shared subagent service.
 * @param config - registry name, executable, data folder, bridge install
 *   policy, timing bounds, and child environment.
 */
export function apply(ctx: Context, config: Config): void {
  const resolved: ResolvedConfig = {
    providerName: config.providerName ?? DEFAULT_PROVIDER_NAME,
    ...config.traeExecutable === undefined ? {} : { traeExecutable: config.traeExecutable },
    traeDataFolder: config.traeDataFolder ?? DEFAULT_TRAE_DATA_FOLDER,
    autoInstallBridge: config.autoInstallBridge ?? true,
    runTimeoutMs: config.runTimeoutMs ?? DEFAULT_RUN_TIMEOUT_MS,
    launchTimeoutMs: config.launchTimeoutMs ?? DEFAULT_LAUNCH_TIMEOUT_MS,
    env: config.env as Record<string, string>,
  }
  assertPositiveFinite('subagent-trae', 'runTimeoutMs', resolved.runTimeoutMs)
  assertPositiveFinite('subagent-trae', 'launchTimeoutMs', resolved.launchTimeoutMs)
  for (const bound of [resolved.runTimeoutMs, resolved.launchTimeoutMs]) {
    if (bound > MAX_TIMER_DELAY_MS) {
      throw new Error(
        `subagent-trae: run and launch timeouts must be no greater than ${MAX_TIMER_DELAY_MS}`,
      )
    }
  }
  // An explicitly configured executable that does not exist is a
  // self-contained misconfiguration: it fails loud at load.
  if (resolved.traeExecutable !== undefined) {
    resolveTraeExecutable(resolved.traeExecutable)
  }
  ctx.subagents.registerProvider(new TraeProvider(resolved.providerName, {
    name: resolved.providerName,
    traeExecutable: resolved.traeExecutable,
    traeDataFolder: resolved.traeDataFolder,
    autoInstallBridge: resolved.autoInstallBridge,
    runTimeoutMs: resolved.runTimeoutMs,
    launchTimeoutMs: resolved.launchTimeoutMs,
    env: resolved.env,
  }))
}
