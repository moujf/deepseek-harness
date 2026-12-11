/** The `dsh import` subcommand prints one line per session and reports its counts. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { importInfcodeDatabase } from '@deepseek-ai/dsh-infcode-import'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { runImport } from '../src/import.ts'

vi.mock('@deepseek-ai/dsh-infcode-import', () => ({ importInfcodeDatabase: vi.fn() }))

const sid = (value: string): SessionId => brandString<SessionId>(value)

function fixture() {
  const home = mkdtempSync(join(tmpdir(), 'cli-import-'))
  vi.stubEnv('DSH_HOME', home)
  const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
  const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
  onTestFinished(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.mocked(importInfcodeDatabase).mockReset()
    rmSync(home, { recursive: true, force: true })
  })
  return { stdout, stderr }
}

const text = (spy: { mock: { calls: unknown[][] } }): string => spy.mock.calls.map(call => String(call[0])).join('')

it('imports the default database and reports each session', async () => {
  const { stdout, stderr } = fixture()
  vi.mocked(importInfcodeDatabase).mockResolvedValue({
    total: 2, imported: 1, skipped: 1, failed: 0,
    outcomes: [
      { kind: 'imported', sessionId: sid('infcode-aaa'), infcodeId: 'ses_1', title: 'First' },
      { kind: 'skipped', sessionId: sid('infcode-bbb'), infcodeId: 'ses_2', title: 'Second', reason: 'already-imported' },
    ],
  })
  expect(await runImport({ source: 'infcode' })).toBe(0)
  expect(vi.mocked(importInfcodeDatabase).mock.calls[0]![1].dbPath.endsWith(join('.infcode', 'infcode-vscode.db'))).toBe(true)
  expect(text(stdout)).toContain('imported infcode-aaa  <-  First')
  expect(text(stdout)).toContain('skipped infcode-bbb  <-  Second (already-imported)')
  expect(text(stdout)).toContain('2 sessions, 1 imported, 1 skipped, 0 failed')
  expect(text(stderr)).toBe('')
})

it('passes an explicit path and dry-run through, and reports a database failure as exit 1', async () => {
  const { stdout, stderr } = fixture()
  vi.mocked(importInfcodeDatabase).mockResolvedValue({
    total: 1, imported: 1, skipped: 0, failed: 0,
    outcomes: [{ kind: 'imported', sessionId: sid('infcode-ccc'), infcodeId: 'ses_3', title: null }],
  })
  expect(await runImport({ source: 'infcode', db: 'D:\\custom.db', dryRun: true })).toBe(0)
  expect(vi.mocked(importInfcodeDatabase).mock.calls[0]![1]).toMatchObject({ dbPath: 'D:\\custom.db', dryRun: true })
  expect(text(stdout)).toContain('imported infcode-ccc  <-  untitled')
  expect(text(stdout)).toContain('1 sessions, 1 validated, 0 skipped, 0 failed')

  vi.mocked(importInfcodeDatabase).mockRejectedValue(new Error('cannot open infcode database'))
  expect(await runImport({ source: 'infcode' })).toBe(1)
  expect(text(stderr)).toContain('dsh: import infcode failed: cannot open infcode database')
})
