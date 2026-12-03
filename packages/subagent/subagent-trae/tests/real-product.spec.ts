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

// The real-product run launches the local Trae desktop application and spends
// its chat quota; it is opt-in through DSH_TRAE_REAL=1 on a machine with Trae.
const realTrae = process.env.DSH_TRAE_REAL === '1' && resolveTraeExecutable(undefined) !== undefined

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe.skipIf(!realTrae)('Trae provider against the real product', () => {
  it('completes a trivial delegated task through the installed bridge', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-subagent-trae-real-'))
    roots.push(root)
    const ctx = new Context()
    await ctx.plugin(SessionProjectionRegistry)
    await mountWorkingDirectoryFixture(ctx)
    await ctx.plugin(SubagentRuntime)
    await ctx.plugin(trae, {
      traeDataFolder: process.env.DSH_TRAE_DATA_FOLDER ?? '.trae-cn',
      runTimeoutMs: 300_000,
      launchTimeoutMs: 180_000,
    })
    const parent = await externalTestParent(ctx, root)
    const prompt: ContentBlock[] = [{
      type: 'text',
      text: 'Reply with the single word OK and nothing else. Do not read or modify any files.',
    }]
    const activation = await startExternalActivation(ctx, 'trae', {
      prompt,
      parent,
      signal: new AbortController().signal,
    })
    try {
      const result = await activation.result
      expect(result.stopReason).toBe('completed')
      const text = result.output
        .map(block => block.type === 'text' ? block.text : '')
        .join('')
      expect(text.trim().toUpperCase()).toContain('OK')
    } finally {
      await activation.dispose().catch(() => undefined)
      await ctx.fiber.dispose()
    }
  }, 360_000)
})
