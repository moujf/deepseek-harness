import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { JsonlSessionPersistence } from '@deepseek-ai/dsh-session-persistence-jsonl'
import { infcodeSessionId, importInfcodeDatabase } from '../src/importer.ts'

const nodeRequire = createRequire(import.meta.url)
const { DatabaseSync } = nodeRequire('node:sqlite') as { DatabaseSync: new (path: string) => { exec(sql: string): void; prepare(sql: string): { run(...params: unknown[]): void } } }

const warnings: string[] = []
const leftovers: string[] = []
afterEach(() => {
  warnings.length = 0
  for (const dir of leftovers.splice(0)) { try { rmSync(dir, { recursive: true, force: true }) } catch { /* best effort cleanup */ } }
})

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'sample-session.json'), 'utf8')) as {
  session: { id: string; title: string | null; directory: string | null; time_created: number; time_updated: number; project_id: string }
  messages: Array<{ id: string; turn_id: string; time_created: number; data: unknown }>
  parts: Array<{ id: string; message_id: string; time_created: number; data: unknown }>
}

/** Build a one-session infcode database from the captured fixture. */
function fixtureDatabase(): string {
  const dir = mkdtempSync(join(tmpdir(), 'infcode-'))
  leftovers.push(dir)
  const path = join(dir, 'infcode-vscode.db')
  const db = new DatabaseSync(path)
  db.exec(`
    CREATE TABLE session (id TEXT, project_id TEXT, title TEXT, directory TEXT, time_created INTEGER, time_updated INTEGER);
    CREATE TABLE message (id TEXT, session_id TEXT, turn_id TEXT, time_created INTEGER, data TEXT);
    CREATE TABLE part (id TEXT, message_id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
  `)
  db.prepare('INSERT INTO session VALUES (?, ?, ?, ?, ?, ?)').run(
    FIXTURE.session.id, FIXTURE.session.project_id, FIXTURE.session.title, FIXTURE.session.directory,
    FIXTURE.session.time_created, FIXTURE.session.time_updated,
  )
  for (const message of FIXTURE.messages) {
    db.prepare('INSERT INTO message VALUES (?, ?, ?, ?, ?)').run(message.id, FIXTURE.session.id, message.turn_id, message.time_created, JSON.stringify(message.data))
  }
  for (const part of FIXTURE.parts) {
    db.prepare('INSERT INTO part VALUES (?, ?, ?, ?, ?)').run(part.id, part.message_id, FIXTURE.session.id, part.time_created, JSON.stringify(part.data))
  }
  return path
}

/** A real jsonl persistence over a throwaway root. */
async function makePersistence() {
  const ctx = new Context()
  const root = mkdtempSync(join(tmpdir(), 'dsh-sessions-'))
  leftovers.push(root)
  await ctx.plugin(JsonlSessionPersistence, { root })
  return { ctx, persistence: ctx.sessionPersistence, root }
}

/** Every stored session log under the root, by recursive directory walk. */
function storedLogs(root: string): string[] {
  const found: string[] = []
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry)
      if (statSync(path).isDirectory()) walk(path)
      else if (entry.endsWith('.jsonl') || entry.endsWith('.jsonl.zstd')) found.push(path)
    }
  }
  walk(root)
  return found
}

describe('importInfcodeDatabase', () => {
  it('stores the fixture session as one log and re-imports as skipped', async () => {
    const { ctx, persistence, root } = await makePersistence()
    try {
      const first = await importInfcodeDatabase({ persistence, warn: warnings.push.bind(warnings) }, { dbPath: fixtureDatabase() })
      expect(first).toMatchObject({ total: 1, imported: 1, skipped: 0, failed: 0 })
      const expected = infcodeSessionId(FIXTURE.session.id)
      expect(expected).toBe(`infcode-${createHash('sha256').update(`infcode-import:${FIXTURE.session.id}`).digest('hex')}`)
      expect(first.outcomes[0]).toMatchObject({ kind: 'imported', sessionId: expected })
      const logs = storedLogs(root)
      expect(logs).toHaveLength(1)
      expect(logs[0]!.endsWith('.jsonl.zstd')).toBe(true)
      expect(logs[0]!.includes(expected)).toBe(true)

      const second = await importInfcodeDatabase({ persistence, warn: warnings.push.bind(warnings) }, { dbPath: fixtureDatabase() })
      expect(second).toMatchObject({ total: 1, imported: 0, skipped: 1, failed: 0 })
      expect(storedLogs(root)).toHaveLength(1)
      expect(warnings.some(warning => warning.includes('already imported'))).toBe(true)
    } finally {
      await ctx.fiber.dispose()
    }
  }, 30_000)

  it('validates without writing on a dry run', async () => {
    const { ctx, persistence, root } = await makePersistence()
    try {
      const result = await importInfcodeDatabase({ persistence, warn: warnings.push.bind(warnings) }, { dbPath: fixtureDatabase(), dryRun: true })
      expect(result).toMatchObject({ total: 1, imported: 1, failed: 0 })
      expect(storedLogs(root)).toHaveLength(0)
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('refreshes the projection cache after storing, and never on a dry run', async () => {
    const { ctx, persistence, root } = await makePersistence()
    const coldSnapshot = vi.fn()
    try {
      const result = await importInfcodeDatabase(
        { persistence, projectionCache: { coldSnapshot }, warn: warnings.push.bind(warnings) },
        { dbPath: fixtureDatabase() },
      )
      expect(result).toMatchObject({ imported: 1 })
      expect(coldSnapshot).toHaveBeenCalledTimes(1)
      const [header, offset, events] = coldSnapshot.mock.calls[0]!
      expect(header.id).toBe(infcodeSessionId(FIXTURE.session.id))
      expect(offset).toBe(0)
      expect(Array.isArray(events)).toBe(true)
      expect((events as unknown[]).length).toBeGreaterThan(0)

      coldSnapshot.mockClear()
      await importInfcodeDatabase(
        { persistence, projectionCache: { coldSnapshot }, warn: warnings.push.bind(warnings) },
        { dbPath: fixtureDatabase(), dryRun: true },
      )
      expect(coldSnapshot).not.toHaveBeenCalled()
      expect(storedLogs(root)).toHaveLength(1)
    } finally {
      await ctx.fiber.dispose()
    }
  }, 30_000)

  it('skips an empty session that carries no messages', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'infcode-'))
    leftovers.push(dir)
    const path = join(dir, 'infcode-vscode.db')
    const db = new DatabaseSync(path)
    db.exec(`
      CREATE TABLE session (id TEXT, project_id TEXT, title TEXT, directory TEXT, time_created INTEGER, time_updated INTEGER);
      CREATE TABLE message (id TEXT, session_id TEXT, turn_id TEXT, time_created INTEGER, data TEXT);
      CREATE TABLE part (id TEXT, message_id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
    `)
    db.prepare('INSERT INTO session VALUES (?, ?, ?, ?, ?, ?)').run('ses_empty', 'global', 'Empty', 'C:\\work', 100, 100)

    const { ctx, persistence, root } = await makePersistence()
    try {
      const result = await importInfcodeDatabase({ persistence, warn: warnings.push.bind(warnings) }, { dbPath: path })
      expect(result).toMatchObject({ total: 1, imported: 0, skipped: 1, failed: 0 })
      expect(result.outcomes[0]).toMatchObject({ kind: 'skipped', reason: 'empty' })
      expect(storedLogs(root)).toHaveLength(0)
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('reports a session without a working directory as failed', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'infcode-'))
    leftovers.push(dir)
    const path = join(dir, 'infcode-vscode.db')
    const db = new DatabaseSync(path)
    db.exec(`
      CREATE TABLE session (id TEXT, project_id TEXT, title TEXT, directory TEXT, time_created INTEGER, time_updated INTEGER);
      CREATE TABLE message (id TEXT, session_id TEXT, turn_id TEXT, time_created INTEGER, data TEXT);
      CREATE TABLE part (id TEXT, message_id TEXT, session_id TEXT, time_created INTEGER, data TEXT);
    `)
    db.prepare('INSERT INTO session VALUES (?, ?, ?, ?, ?, ?)').run('ses_x', 'global', 'No cwd', null, 100, 100)
    db.prepare('INSERT INTO message VALUES (?, ?, ?, ?, ?)').run('msg_u', 'ses_x', 'msg_u', 100, JSON.stringify({ role: 'user' }))
    db.prepare('INSERT INTO part VALUES (?, ?, ?, ?, ?)').run('prt_u', 'msg_u', 'ses_x', 100, JSON.stringify({ type: 'text', text: 'go' }))

    const { ctx, persistence, root } = await makePersistence()
    try {
      const result = await importInfcodeDatabase({ persistence, warn: warnings.push.bind(warnings) }, { dbPath: path })
      expect(result).toMatchObject({ total: 1, imported: 0, failed: 1 })
      expect(storedLogs(root)).toHaveLength(0)
    } finally {
      await ctx.fiber.dispose()
    }
  })
})
