/**
 * Read access to one infcode SQLite conversation database.
 *
 * The database of the infcode VSCode extension (`~/.infcode/infcode-vscode.db`)
 * holds one `session` row per conversation with its `message` and `part` rows.
 * This reader opens the file read-only and streams one session at a time; the
 * original database is never written.
 */

import { createRequire } from 'node:module'
import type { InfcodeMessageRow, InfcodePartRow, InfcodeSessionRow } from './types.ts'

/** The database could not be opened or read; the message names the defect. */
export class InfcodeDatabaseError extends Error {
  override readonly name = 'InfcodeDatabaseError'
}

/** Sessions, messages, and parts read from one infcode database, newest first. */
export interface InfcodeDatabase extends Disposable {
  /** Every `session` row, most recently updated first. */
  readonly sessions: readonly InfcodeSessionRow[]
  /** The `message` rows of one session, oldest first; empty when the session has none. */
  messagesOf(sessionId: string): readonly InfcodeMessageRow[]
  /** The `part` rows of one session, oldest first; empty when the session has none. */
  partsOf(sessionId: string): readonly InfcodePartRow[]
}

/**
 * Open one infcode conversation database for reading.
 * @param path - the database file, typically `~/.infcode/infcode-vscode.db`.
 * @returns the reader; close it with `[Symbol.dispose]` when done.
 * @throws {InfcodeDatabaseError} when the file is missing, unreadable, or not an infcode database.
 */
export function openInfcodeDatabase(path: string): InfcodeDatabase {
  // A synchronous require of the built-in module; `await import` would force the
  // whole reader asynchronous for one load that never blocks.
  const nodeRequire = createRequire(import.meta.url)
  const { DatabaseSync } = nodeRequire('node:sqlite') as { DatabaseSync: DatabaseSyncConstructor }
  let db
  try {
    db = new DatabaseSync(path, { readOnly: true })
  } catch (error) {
    throw new InfcodeDatabaseError(`cannot open infcode database ${JSON.stringify(path)}: ${errorText(error)}`, { cause: error })
  }
  let sessions: InfcodeSessionRow[]
  try {
    sessions = readSessions(db)
  } catch (error) {
    db.close()
    throw new InfcodeDatabaseError(`infcode database ${JSON.stringify(path)} has no readable session table: ${errorText(error)}`, { cause: error })
  }
  return {
    sessions,
    messagesOf(sessionId: string): InfcodeMessageRow[] {
      return rows(db, `SELECT id, turn_id, time_created, data FROM message WHERE session_id = ? ORDER BY time_created, id`, [sessionId])
        .map(row => ({
          id: asText(row.id), turn_id: asText(row.turn_id), time_created: asNumber(row.time_created),
          data: asJson(row.data) as InfcodeMessageRow['data'],
        }))
    },
    partsOf(sessionId: string): InfcodePartRow[] {
      return rows(db, `SELECT id, message_id, time_created, data FROM part WHERE session_id = ? ORDER BY time_created, id`, [sessionId])
        .map(row => ({
          id: asText(row.id), message_id: asText(row.message_id), time_created: asNumber(row.time_created),
          data: asJson(row.data) as InfcodePartRow['data'],
        }))
    },
    [Symbol.dispose](): void {
      db.close()
    },
  }
}

type Row = Record<string, unknown>

type DatabaseSyncConstructor = new (path: string, options?: { readOnly?: boolean }) => {
  prepare(sql: string): { all(...params: unknown[]): Row[]; close(): void }
  close(): void
  exec(sql: string): void
}

function readSessions(db: InstanceType<DatabaseSyncConstructor>): InfcodeSessionRow[] {
  const found = rows(db, 'SELECT id, project_id, title, directory, time_created, time_updated FROM session ORDER BY time_updated DESC, id')
  if (found.length === 0) throw new Error('the session table is empty')
  return found.map(row => ({
    id: asText(row.id), project_id: asText(row.project_id), title: nullableText(row.title), directory: nullableText(row.directory),
    time_created: asNumber(row.time_created), time_updated: asNumber(row.time_updated),
  }))
}

function rows(db: InstanceType<DatabaseSyncConstructor>, sql: string, params: readonly unknown[] = []): Row[] {
  return db.prepare(sql).all(...params)
}

function asText(value: unknown): string {
  if (typeof value !== 'string') throw new Error(`expected text, got ${typeof value}`)
  return value
}

function nullableText(value: unknown): string | null {
  return value === null ? null : asText(value)
}

function asNumber(value: unknown): number {
  if (typeof value !== 'number') throw new Error(`expected a number, got ${typeof value}`)
  return value
}

function asJson(value: unknown): Record<string, unknown> {
  if (typeof value !== 'string') throw new Error('expected a JSON text column')
  let decoded: unknown
  try {
    decoded = JSON.parse(value)
  } catch (error) {
    throw new Error(`invalid JSON: ${errorText(error)}`)
  }
  if (typeof decoded !== 'object' || decoded === null) throw new Error('expected a JSON object column')
  return decoded as Record<string, unknown>
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
