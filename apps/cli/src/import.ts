/**
 * The `dsh import` subcommand: convert external-tool conversations into
 * stored Sessions. The source database is opened read-only; the import is
 * idempotent, so re-running skips what an earlier run already wrote.
 * @module @deepseek-ai/dsh/import
 */

import { homedir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { importInfcodeDatabase } from '@deepseek-ai/dsh-infcode-import'
import type { InfcodeImportSummary } from '@deepseek-ai/dsh-infcode-import'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import SessionStore from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SessionProjectionCache from '@deepseek-ai/dsh-session-projection-cache'
import { titleProjectionDefinition } from '@deepseek-ai/dsh-session-title'
import { JsonlSessionPersistence } from '@deepseek-ai/dsh-session-persistence-jsonl'
import Storage from '@deepseek-ai/dsh-storage'
import {
  apply as storageJsonApply, Config as storageJsonConfig, inject as storageJsonInject, name as storageJsonName,
} from '@deepseek-ai/dsh-storage-json'
import {
  apply as storageDomainApply, Config as storageDomainConfig, inject as storageDomainInject, name as storageDomainName,
} from '@deepseek-ai/dsh-storage-domain'

/** The infcode extension keeps its conversations here when the user sets no path. */
const DEFAULT_INFCODE_DB = join(homedir(), '.infcode', 'infcode-vscode.db')

/**
 * Mount the log store plus the Session-list projection stack the web host reads.
 * The cache is the only source of a cold Session's title, so without it every
 * imported Session shows untitled in the browser.
 * @param ctx - the import Context.
 */
async function mountSessionStack(ctx: Context): Promise<void> {
  await ctx.plugin(JsonlSessionPersistence, { root: dshHomePath('sessions') })
  await ctx.plugin(Storage)
  await ctx.plugin(
    { name: storageJsonName, inject: storageJsonInject, apply: storageJsonApply, Config: storageJsonConfig },
    { root: dshHomePath('storages') },
  )
  await ctx.plugin(
    { name: storageDomainName, inject: storageDomainInject, apply: storageDomainApply, Config: storageDomainConfig },
    { backend: 'json' },
  )
  await ctx.plugin(SessionStore)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.sessionProjections.register(titleProjectionDefinition)
  await ctx.plugin(SessionProjectionCache, { writeEveryEvents: 100, writeIntervalMs: 60_000 })
}

/**
 * Run one `dsh import` invocation.
 * @param invocation - the parsed `import` subcommand.
 * @returns the process exit code: 0 when every session was handled, 1 when the
 * database could not be read.
 */
export async function runImport(invocation: { source: string; db?: string | undefined; dryRun?: boolean | undefined }): Promise<number> {
  const dbPath = invocation.db ?? DEFAULT_INFCODE_DB
  let summary: InfcodeImportSummary
  const ctx = new Context()
  try {
    await mountSessionStack(ctx)
    summary = await importInfcodeDatabase(
      {
        persistence: ctx.sessionPersistence,
        projectionCache: ctx.sessionProjectionCache,
        warn: message => process.stderr.write(`dsh: ${message}\n`),
      },
      { dbPath, dryRun: invocation.dryRun },
    )
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error)
    process.stderr.write(`dsh: import ${invocation.source} failed: ${text}\n`)
    await ctx.fiber.dispose()
    return 1
  }
  await ctx.fiber.dispose()

  for (const outcome of summary.outcomes) {
    if (outcome.kind === 'imported') {
      process.stdout.write(`imported ${outcome.sessionId}  <-  ${outcome.title ?? 'untitled'}\n`)
    } else if (outcome.kind === 'skipped') {
      process.stdout.write(`skipped ${outcome.sessionId ?? outcome.infcodeId}  <-  ${outcome.title ?? 'untitled'} (${outcome.reason})\n`)
    } else {
      process.stderr.write(`dsh: failed ${outcome.infcodeId} (${outcome.title ?? 'untitled'}): ${outcome.reason}\n`)
    }
  }
  const mode = invocation.dryRun === true ? 'validated' : 'imported'
  process.stdout.write(`${summary.total} sessions, ${summary.imported} ${mode}, ${summary.skipped} skipped, ${summary.failed} failed\n`)
  return 0
}
