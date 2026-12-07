/**
 * Browser-local state for the personal workspace group: imported files,
 * personal knowledge flags, memory notes, material assets, and runtime
 * preferences.
 *
 * The reference portal (V6) keeps this state in `localStorage`; the same shape
 * is used here so the pages behave identically without a Host service. Every
 * parser tolerates corrupt input, duplicate ids, and oversized lists.
 *
 * @module @nanxiaoning/dsh-client-ui-personal-workspace/client
 */

import type { StorageLike } from './personal-store.ts'

/** `localStorage` key holding the whole personal workspace state. */
export const WORKSPACE_STORAGE_KEY = 'nx.personal.workspace.v1'

/** Cap on locally imported files or assets. */
export const MAX_LOCAL_ENTRIES = 50

/** Largest file whose text is kept in the browser (100 KiB). */
export const MAX_LOCAL_TEXT_BYTES = 100 * 1024

/** Text extensions whose content the reference prototype keeps. */
const TEXT_FILE = /\.(txt|md|markdown|csv|json|log|ya?ml|xml|ts|tsx|js|jsx|css|html?)$/i

/** Saved shape of one imported file. */
export interface LocalFileEntry {
  readonly id: string
  readonly name: string
  /** MIME type or extension, shown as the file's type. */
  readonly type: string
  readonly size: number
  /** Text content when the file was small and textual. */
  readonly text?: string
  /** Local import time, as a display string. */
  readonly time: string
  /** Whether the file also appears in the personal knowledge page. */
  readonly knowledge: boolean
}

/** One personal memory note. */
export interface MemoryNote {
  readonly id: string
  readonly name: string
  readonly body: string
}

/** One local runtime event. */
export interface RuntimeLogEntry {
  readonly time: string
  readonly task: string
  readonly event: string
}

/** Runtime preferences edited on the local-run configuration page. */
export interface RuntimePreferences {
  readonly folder: string
  readonly model: 'local' | 'server'
  readonly allowLocalTasks: boolean
}

/** Whole persisted workspace state. */
export interface WorkspaceState {
  readonly files: readonly LocalFileEntry[]
  readonly assets: readonly LocalFileEntry[]
  readonly notes: readonly MemoryNote[]
  readonly preferences: RuntimePreferences
  readonly logs: readonly RuntimeLogEntry[]
}

/** Default state: an empty workspace with the reference defaults. */
export const DEFAULT_WORKSPACE_STATE: WorkspaceState = {
  files: [],
  assets: [],
  notes: [],
  preferences: {
    folder: '个人工作区（虚拟）',
    model: 'local',
    allowLocalTasks: true,
  },
  logs: [],
}

/** Whether a file name carries a text extension the prototype may read. */
export function isTextFileName(name: string): boolean {
  return TEXT_FILE.test(name)
}

/**
 * Whether an imported file's text should be kept.
 * @param name - file name.
 * @param size - byte size.
 * @returns true for small textual files.
 */
export function keepsText(name: string, size: number): boolean {
  return size <= MAX_LOCAL_TEXT_BYTES && isTextFileName(name)
}

/** Generate a local identifier for a new entry. */
export function nextLocalId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

/** Current local time in the reference's display format. */
export function localTime(): string {
  return new Date().toLocaleString('zh-CN')
}

/** Coarse type label of a file name. */
export function typeOfName(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot <= 0 || dot === name.length - 1 ? 'file' : name.slice(dot + 1).toLowerCase()
}

/**
 * Build one imported entry.
 * @param name - file name.
 * @param type - MIME type or extension.
 * @param size - byte size.
 * @param text - kept text content, when any.
 * @param knowledge - whether the file belongs to the personal knowledge page.
 * @returns the entry.
 */
export function createLocalEntry(
  name: string,
  type: string,
  size: number,
  text: string | undefined,
  knowledge: boolean,
): LocalFileEntry {
  return {
    id: nextLocalId(),
    name,
    type: type === '' ? typeOfName(name) : type,
    size,
    time: localTime(),
    knowledge,
    ...(text === undefined ? {} : { text }),
  }
}

/** Whether a value is one stored file entry. */
function isLocalFileEntry(value: unknown): value is LocalFileEntry {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return typeof record.id === 'string' && record.id !== ''
    && typeof record.name === 'string' && record.name !== ''
    && typeof record.type === 'string'
    && typeof record.size === 'number' && Number.isFinite(record.size) && record.size >= 0
    && typeof record.time === 'string'
    && typeof record.knowledge === 'boolean'
    && (record.text === undefined || typeof record.text === 'string')
}

/** Rebuild one entry without explicit `undefined` fields. */
function detachFile(value: LocalFileEntry): LocalFileEntry {
  return {
    id: value.id,
    name: value.name,
    type: value.type,
    size: value.size,
    time: value.time,
    knowledge: value.knowledge,
    ...(value.text === undefined ? {} : { text: value.text }),
  }
}

/** Whether a value is one stored note. */
function isMemoryNote(value: unknown): value is MemoryNote {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return typeof record.id === 'string' && record.id !== ''
    && typeof record.name === 'string'
    && typeof record.body === 'string'
}

/** Whether a value is one stored runtime log. */
function isRuntimeLog(value: unknown): value is RuntimeLogEntry {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return typeof record.time === 'string'
    && typeof record.task === 'string'
    && typeof record.event === 'string'
}

/**
 * Keep the newest entries and drop duplicate ids.
 * @param values - candidate entries.
 * @param predicate - entry validator.
 * @param cap - maximum entries kept.
 * @returns valid, de-duplicated, capped entries.
 */
function collect<Value extends { readonly id: string }>(
  values: unknown[],
  predicate: (value: unknown) => value is Value,
  cap: number,
): Value[] {
  const seen = new Set<string>()
  const kept: Value[] = []
  for (const value of values) {
    if (!predicate(value) || seen.has(value.id)) continue
    seen.add(value.id)
    if (kept.length >= cap) kept.shift()
    kept.push(value)
  }
  return kept
}

/**
 * Parse persisted state, falling back field by field to defaults.
 * @param raw - raw storage string.
 * @returns valid state.
 */
export function parseWorkspaceState(raw: string | null): WorkspaceState {
  if (raw === null || raw.trim() === '') return DEFAULT_WORKSPACE_STATE
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return DEFAULT_WORKSPACE_STATE
  }
  if (typeof parsed !== 'object' || parsed === null) return DEFAULT_WORKSPACE_STATE
  const record = parsed as Record<string, unknown>
  const preferences = typeof record.preferences === 'object' && record.preferences !== null
    ? record.preferences as Record<string, unknown>
    : {}
  const model = preferences.model === 'server' ? 'server' : 'local'
  return {
    files: Array.isArray(record.files)
      ? collect(record.files, isLocalFileEntry, MAX_LOCAL_ENTRIES).map(detachFile)
      : [],
    assets: Array.isArray(record.assets)
      ? collect(record.assets, isLocalFileEntry, MAX_LOCAL_ENTRIES).map(detachFile)
      : [],
    notes: Array.isArray(record.notes)
      ? collect(record.notes, isMemoryNote, 200)
      : [],
    preferences: {
      folder: typeof preferences.folder === 'string' && preferences.folder !== ''
        ? preferences.folder
        : DEFAULT_WORKSPACE_STATE.preferences.folder,
      model,
      allowLocalTasks: typeof preferences.allowLocalTasks === 'boolean'
        ? preferences.allowLocalTasks
        : DEFAULT_WORKSPACE_STATE.preferences.allowLocalTasks,
    },
    logs: Array.isArray(record.logs)
      ? record.logs.filter(isRuntimeLog).slice(0, 50).map(log => ({ ...log }))
      : [],
  }
}

/**
 * Read state through a storage face, tolerating access errors.
 * @param storage - browser storage face.
 * @returns the current state.
 */
export function readWorkspaceState(storage: StorageLike): WorkspaceState {
  try {
    return parseWorkspaceState(storage.getItem(WORKSPACE_STORAGE_KEY))
  } catch {
    return DEFAULT_WORKSPACE_STATE
  }
}

/**
 * Persist state, tolerating quota and privacy-mode errors.
 * @param storage - browser storage face.
 * @param state - state to write.
 */
export function writeWorkspaceState(storage: StorageLike, state: WorkspaceState): void {
  try {
    storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // A full or unavailable store must not break the page.
  }
}

/**
 * Add a file to either the workspace file list or the asset list.
 * @param state - current state.
 * @param bucket - target list.
 * @param entry - imported entry.
 * @returns the next state.
 */
export function addLocalFile(
  state: WorkspaceState,
  bucket: 'files' | 'assets',
  entry: LocalFileEntry,
): WorkspaceState {
  const current = state[bucket]
  const next = [...current, entry].slice(-MAX_LOCAL_ENTRIES)
  return { ...state, [bucket]: next }
}

/**
 * Remove a file from either list by id.
 * @param state - current state.
 * @param bucket - source list.
 * @param id - entry id.
 * @returns the next state.
 */
export function removeLocalFile(
  state: WorkspaceState,
  bucket: 'files' | 'assets',
  id: string,
): WorkspaceState {
  return { ...state, [bucket]: state[bucket].filter(entry => entry.id !== id) }
}

/**
 * Set or clear a workspace file's knowledge flag.
 * @param state - current state.
 * @param id - file id.
 * @param knowledge - whether the file belongs to the knowledge page.
 * @returns the next state.
 */
export function setKnowledge(state: WorkspaceState, id: string, knowledge: boolean): WorkspaceState {
  return {
    ...state,
    files: state.files.map(entry => (entry.id === id ? { ...entry, knowledge } : entry)),
  }
}

/**
 * Insert or update one memory note.
 * @param state - current state.
 * @param note - note to save.
 * @returns the next state.
 */
export function upsertNote(state: WorkspaceState, note: MemoryNote): WorkspaceState {
  const index = state.notes.findIndex(candidate => candidate.id === note.id)
  const notes = index === -1
    ? [...state.notes, note]
    : state.notes.map((candidate, position) => (position === index ? note : candidate))
  return { ...state, notes }
}

/**
 * Delete one memory note.
 * @param state - current state.
 * @param id - note id.
 * @returns the next state.
 */
export function removeNote(state: WorkspaceState, id: string): WorkspaceState {
  return { ...state, notes: state.notes.filter(note => note.id !== id) }
}

/**
 * Save runtime preferences and append an audit-style log row.
 * @param state - current state.
 * @param preferences - edited preferences.
 * @returns the next state.
 */
export function savePreferences(state: WorkspaceState, preferences: RuntimePreferences): WorkspaceState {
  return {
    ...state,
    preferences,
    logs: [{
      time: localTime(),
      task: '本地配置',
      event: `工作区「${preferences.folder}」· 模型 ${preferences.model === 'local' ? '本地优先' : '服务端'} · 本地模拟任务${preferences.allowLocalTasks ? '允许' : '禁止'}`,
    }, ...state.logs].slice(0, 50),
  }
}
