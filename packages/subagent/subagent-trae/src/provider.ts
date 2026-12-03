/**
 * The Trae one-shot subagent provider: dispatches each accepted task to the
 * locally installed Trae desktop application through the loopback bridge and
 * returns the delegated agent's final answer.
 *
 * @module @deepseek-ai/dsh-subagent-trae/provider
 */

import {
  assertUsableCwd,
  NO_START_CAPABILITIES,
  type ResolvedSubagentStartRequest,
  type SubagentCapabilities,
  type SubagentProvider,
} from '@deepseek-ai/dsh-subagent'
import { startTraeRun, type TraeRunSpec } from './run.ts'

/** Resolved deployment settings of one Trae provider instance. */
export interface TraeProviderOptions {
  readonly name: string
  readonly traeExecutable: string | undefined
  readonly traeDataFolder: string
  readonly autoInstallBridge: boolean
  readonly runTimeoutMs: number
  readonly launchTimeoutMs: number
  readonly env: Readonly<Record<string, string>>
}

/** Provider dispatching one-shot tasks to the local Trae application. */
export class TraeProvider implements SubagentProvider {
  readonly capabilities: SubagentCapabilities = NO_START_CAPABILITIES
  readonly inheritsParentContext = false

  constructor(
    readonly name: string,
    private readonly options: TraeProviderOptions,
  ) {}

  start(request: ResolvedSubagentStartRequest) {
    let cwd: string
    try {
      cwd = assertUsableCwd(`subagent-trae "${this.name}"`, 'child cwd', request.cwd)
    } catch (error: unknown) {
      if (request.signal.aborted) {
        throw new Error(`subagent-trae "${this.name}": request was aborted before bridge dispatch`)
      }
      throw error
    }
    const spec: TraeRunSpec = {
      cwd,
      traeExecutable: this.options.traeExecutable,
      traeDataFolder: this.options.traeDataFolder,
      autoInstallBridge: this.options.autoInstallBridge,
      runTimeoutMs: this.options.runTimeoutMs,
      launchTimeoutMs: this.options.launchTimeoutMs,
      env: this.options.env,
    }
    return startTraeRun(`subagent-trae "${this.name}"`, request, spec)
  }
}
