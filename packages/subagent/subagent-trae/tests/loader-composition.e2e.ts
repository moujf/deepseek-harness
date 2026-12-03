import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { runLoaderSmoke } from '@deepseek-ai/dsh-loader-smoke'

const PRODUCTION_PROFILE_PROCESS_TIMEOUT_MS = 60_000
const PRODUCTION_PROFILE_TEST_TIMEOUT_MS = PRODUCTION_PROFILE_PROCESS_TIMEOUT_MS + 15_000

const fixtureDir = fileURLToPath(new URL(
  './fixtures/loader/',
  import.meta.url,
))
const driver = join(fixtureDir, 'driver.ts')
const configPath = join(fixtureDir, 'trae.patch.yml')
const repoTsconfig = fileURLToPath(new URL('../../../../tsconfig.json', import.meta.url))

describe('Trae provider public Loader composition', () => {
  it('loads the configured default, a named instance, and their tools without probing Trae', async () => {
    const { stdout, stderr } = await runLoaderSmoke({
      label: 'subagent-trae Loader composition',
      tempDirPrefix: 'dsh-subagent-trae-loader-',
      binScript: driver,
      libBinScript: driver,
      configPath,
      binArgs: [configPath],
      tsconfigPath: repoTsconfig,
      processTimeoutMs: PRODUCTION_PROFILE_PROCESS_TIMEOUT_MS,
      env: {
        // Loading the optional package must not probe the filesystem for a
        // Trae install or touch a bridge directory.
        PATH: '',
        USERPROFILE: '',
        HOME: '',
      },
    })

    expect(stderr).toBe('')
    expect(JSON.parse(stdout)).toEqual({
      providers: [
        {
          name: 'trae',
          capabilities: {
            agentOptions: false,
            agentPreset: false,
            outputSchema: false,
            depthLimit: false,
          },
          inheritsParentContext: false,
        },
        {
          name: 'trae-secondary',
          capabilities: {
            agentOptions: false,
            agentPreset: false,
            outputSchema: false,
            depthLimit: false,
          },
          inheritsParentContext: false,
        },
      ],
      tools: [
        {
          name: 'subagent_trae',
          parameterNames: ['cwd', 'description', 'name', 'prompt'],
          required: ['description', 'prompt'],
        },
        {
          name: 'subagent_trae_secondary',
          parameterNames: ['cwd', 'description', 'name', 'prompt'],
          required: ['description', 'prompt'],
        },
      ],
      jobTools: ['job_kill', 'job_list', 'job_output'],
      starts: 0,
    })
  }, PRODUCTION_PROFILE_TEST_TIMEOUT_MS)
})
