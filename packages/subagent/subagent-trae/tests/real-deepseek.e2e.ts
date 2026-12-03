import { startExternalActivation, externalTestParent } from '../../subagent/tests/external-activation-helpers.ts'
import { mountWorkingDirectoryFixture } from '../../subagent/tests/working-directory-fixture.ts'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it } from 'vitest'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import * as trae from '../src/index.ts'
import { resolveTraeExecutable } from '../src/trae-app.ts'

// The real e2e spends DeepSeek API quota and Trae chat quota on the local
// machine; it is opt-in through DEEPSEEK_API_KEY plus DSH_TRAE_REAL=1.
const realRun = process.env.DEEPSEEK_API_KEY !== undefined
  && process.env.DSH_TRAE_REAL === '1'
  && resolveTraeExecutable(undefined) !== undefined

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe.skipIf(!realRun)('Trae provider with a real model-composed task', () => {
  it('delegates a model-authored instruction and returns the handoff answer', async () => {
    const apiKey = process.env.DEEPSEEK_API_KEY
    if (apiKey === undefined) throw new Error('e2e ran without DEEPSEEK_API_KEY')
    const root = mkdtempSync(join(tmpdir(), 'dsh-subagent-trae-e2e-'))
    roots.push(root)
    const ctx = new Context()
    await ctx.plugin(SessionProjectionRegistry)
    await mountWorkingDirectoryFixture(ctx)
    await ctx.plugin(SubagentRuntime)
    await ctx.plugin(trae, {
      traeDataFolder: process.env.DSH_TRAE_DATA_FOLDER ?? '.trae-cn',
      runTimeoutMs: 600_000,
      launchTimeoutMs: 180_000,
    })
    const parent = await externalTestParent(ctx, root)
    const prompt: ContentBlock[] = [{
      type: 'text',
      text: [
        'Read the file README.md in the workspace root (create it with the single line',
        '"dsh-trae e2e marker" if it does not exist) and report its exact content.',
      ].join(' '),
    }]
    const activation = await startExternalActivation(ctx, 'trae', {
      prompt,
      parent,
      signal: new AbortController().signal,
    })
    try {
      const result = await activation.result
      expect(result.stopReason).toBe('completed')
      const answer = result.output
        .map(block => block.type === 'text' ? block.text : '')
        .join('')
      expect(answer).toContain('dsh-trae e2e marker')
    } finally {
      await activation.dispose().catch(() => undefined)
      await ctx.fiber.dispose()
    }
  }, 660_000)
})
