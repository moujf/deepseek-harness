/**
 * Browser persistence for the personal workspace's registered files.
 *
 * P0 has no `dsh-personal-store` Host domain, so the registry lives in
 * `localStorage` under a single key. Every function here is pure with respect
 * to the supplied storage face: it never touches `window`, never throws on
 * corrupt input, and is therefore directly unit-testable.
 *
 * The registry never stores tokens or credentials — only a workspace-relative
 * path, a display title, an optional byte size, and a coarse kind.
 *
 * @module @nanxiaoning/dsh-client-ui-personal-workspace/client
 */

/** `localStorage` key holding the registered file list. */
export const PERSONAL_FILES_STORAGE_KEY = 'nx.personal.files'

/** Hard cap on registered files; adding beyond it drops the oldest entry. */
export const MAX_PERSONAL_FILES = 50

/** The subset of `Storage` this module needs. */
export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** One file registered into the personal space. */
export interface PersonalFileEntry {
  /** Workspace-relative path of the file. */
  readonly path: string
  /** Display title (normally the basename). */
  readonly title: string
  /** Byte size when the workspace reported one. */
  readonly size?: number
  /** Coarse kind, normally the lowercased extension without a dot. */
  readonly kind: string
}

/**
 * Extract a lowercased extension without its leading dot.
 * @param path - file path using either separator.
 * @returns the extension, or an empty string when there is none.
 */
export function extensionOf(path: string): string {
  const name = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
  const dot = name.lastIndexOf('.')
  return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase()
}

/**
 * Whether a value looks like a registered file entry.
 * @param value - unknown value read from storage.
 * @returns true when every required field has the right shape.
 */
function isPersonalFileEntry(value: unknown): value is PersonalFileEntry {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  if (typeof record.path !== 'string' || record.path === '') return false
  if (typeof record.title !== 'string' || record.title === '') return false
  if (typeof record.kind !== 'string' || record.kind === '') return false
  if (record.size !== undefined && (typeof record.size !== 'number' || !Number.isFinite(record.size))) return false
  return true
}

/**
 * Rebuild one validated entry, preserving the optional size without an
 * explicit `undefined` (exact optional property types).
 * @param value - validated entry.
 * @returns a detached entry.
 */
function detachEntry(value: PersonalFileEntry): PersonalFileEntry {
  return {
    path: value.path,
    title: value.title,
    kind: value.kind,
    ...(value.size === undefined ? {} : { size: value.size }),
  }
}

/**
 * Parse the raw storage string. Corrupt JSON, non-arrays, malformed rows,
 * duplicate paths, and entries beyond the cap are all discarded rather than
 * thrown.
 * @param raw - raw `localStorage` value, or null when unset.
 * @returns the valid, de-duplicated, capped registry.
 */
export function parsePersonalFiles(raw: string | null): PersonalFileEntry[] {
  if (raw === null || raw.trim() === '') return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  const seen = new Set<string>()
  const entries: PersonalFileEntry[] = []
  for (const value of parsed as unknown[]) {
    if (!isPersonalFileEntry(value)) continue
    if (seen.has(value.path)) continue
    seen.add(value.path)
    entries.push(detachEntry(value))
    if (entries.length >= MAX_PERSONAL_FILES) break
  }
  return entries
}

/**
 * Serialize the registry for storage.
 * @param entries - entries to persist.
 * @returns the JSON string.
 */
export function serializePersonalFiles(entries: readonly PersonalFileEntry[]): string {
  return JSON.stringify(entries)
}

/**
 * Read the registry from a storage face, tolerating access errors.
 * @param storage - storage face.
 * @returns the current registry.
 */
export function readPersonalFiles(storage: StorageLike): PersonalFileEntry[] {
  let raw: string | null
  try {
    raw = storage.getItem(PERSONAL_FILES_STORAGE_KEY)
  } catch {
    return []
  }
  return parsePersonalFiles(raw)
}

/**
 * Write the registry back, tolerating quota and privacy-mode errors.
 * @param storage - storage face.
 * @param entries - entries to persist.
 * @returns nothing.
 */
export function writePersonalFiles(storage: StorageLike, entries: readonly PersonalFileEntry[]): void {
  try {
    storage.setItem(PERSONAL_FILES_STORAGE_KEY, serializePersonalFiles(entries))
  } catch {
    // A full or unavailable store must not break the page.
  }
}

/**
 * Add one entry, replacing any entry with the same path in place and dropping
 * the oldest entry once the cap is exceeded.
 * @param storage - storage face.
 * @param entry - entry to register.
 * @returns the updated registry.
 */
export function addPersonalFile(storage: StorageLike, entry: PersonalFileEntry): PersonalFileEntry[] {
  const current = readPersonalFiles(storage)
  const index = current.findIndex(candidate => candidate.path === entry.path)
  const next = index === -1
    ? [...current, detachEntry(entry)]
    : current.map((candidate, position) => (position === index ? detachEntry(entry) : candidate))
  const capped = next.length > MAX_PERSONAL_FILES ? next.slice(next.length - MAX_PERSONAL_FILES) : next
  writePersonalFiles(storage, capped)
  return capped
}

/**
 * Remove one entry by path.
 * @param storage - storage face.
 * @param path - workspace-relative path to remove.
 * @returns the updated registry.
 */
export function removePersonalFile(storage: StorageLike, path: string): PersonalFileEntry[] {
  const next = readPersonalFiles(storage).filter(entry => entry.path !== path)
  writePersonalFiles(storage, next)
  return next
}
