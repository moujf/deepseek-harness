/**
 * Pure registry tests for the personal file list.
 */

import { describe, expect, it } from 'vitest'
import {
  MAX_PERSONAL_FILES,
  PERSONAL_FILES_STORAGE_KEY,
  addPersonalFile,
  extensionOf,
  parsePersonalFiles,
  readPersonalFiles,
  removePersonalFile,
  type PersonalFileEntry,
  type StorageLike,
} from '../src/client/personal-store.ts'

/** In-memory storage face; `raw` exposes the last written value. */
class MemoryStorage implements StorageLike {
  private value: string | null = null
  getItem(key: string): string | null {
    return key === PERSONAL_FILES_STORAGE_KEY ? this.value : null
  }

  setItem(key: string, value: string): void {
    if (key === PERSONAL_FILES_STORAGE_KEY) this.value = value
  }

  seed(raw: string): void {
    this.value = raw
  }

  raw(): string | null {
    return this.value
  }
}

/**
 * Build a minimal entry.
 * @param path - entry path.
 * @param size - optional size.
 * @returns the entry.
 */
function entry(path: string, size?: number): PersonalFileEntry {
  return { path, title: path, kind: extensionOf(path) || 'file', ...(size === undefined ? {} : { size }) }
}

describe('parsePersonalFiles', () => {
  it('returns an empty list for absent, empty, malformed, and non-array values', () => {
    expect(parsePersonalFiles(null)).toEqual([])
    expect(parsePersonalFiles('   ')).toEqual([])
    expect(parsePersonalFiles('{not json')).toEqual([])
    expect(parsePersonalFiles('{"path":"a"}')).toEqual([])
    expect(parsePersonalFiles('[1, null, "x"]')).toEqual([])
  })

  it('drops malformed rows while keeping valid ones', () => {
    const raw = JSON.stringify([
      { path: 'ok.md', title: 'ok.md', kind: 'md' },
      { path: '', title: 'empty', kind: 'md' },
      { path: 'no-title.txt', title: '', kind: 'txt' },
      { path: 'bad-size.txt', title: 'bad-size.txt', kind: 'txt', size: 'big' },
      { path: 'with-size.txt', title: 'with-size.txt', kind: 'txt', size: 12 },
    ])
    expect(parsePersonalFiles(raw)).toEqual([
      { path: 'ok.md', title: 'ok.md', kind: 'md' },
      { path: 'with-size.txt', title: 'with-size.txt', kind: 'txt', size: 12 },
    ])
  })

  it('de-duplicates repeated paths and caps the list', () => {
    const duplicates = JSON.stringify([entry('a.md'), entry('a.md'), entry('b.md')])
    expect(parsePersonalFiles(duplicates).map(item => item.path)).toEqual(['a.md', 'b.md'])

    const many = JSON.stringify(Array.from({ length: MAX_PERSONAL_FILES + 10 }, (_, index) => entry(`f${index}.txt`)))
    expect(parsePersonalFiles(many)).toHaveLength(MAX_PERSONAL_FILES)
  })
})

describe('registry operations', () => {
  it('round-trips through storage', () => {
    const storage = new MemoryStorage()
    const next = addPersonalFile(storage, entry('notes.md', 12))
    expect(next).toEqual([{ path: 'notes.md', title: 'notes.md', kind: 'md', size: 12 }])
    expect(readPersonalFiles(storage)).toEqual(next)
  })

  it('replaces an existing path instead of duplicating it', () => {
    const storage = new MemoryStorage()
    addPersonalFile(storage, entry('notes.md', 12))
    const next = addPersonalFile(storage, { path: 'notes.md', title: 'Notes', kind: 'md', size: 24 })
    expect(next).toEqual([{ path: 'notes.md', title: 'Notes', kind: 'md', size: 24 }])
  })

  it('drops the oldest entry once the cap is exceeded', () => {
    const storage = new MemoryStorage()
    for (let index = 0; index < MAX_PERSONAL_FILES; index += 1) addPersonalFile(storage, entry(`f${index}.txt`))
    const next = addPersonalFile(storage, entry('newest.txt'))
    expect(next).toHaveLength(MAX_PERSONAL_FILES)
    expect(next[0]?.path).toBe('f1.txt')
    expect(next.at(-1)?.path).toBe('newest.txt')
  })

  it('removes by path and tolerates an unavailable store', () => {
    const storage = new MemoryStorage()
    addPersonalFile(storage, entry('a.md'))
    addPersonalFile(storage, entry('b.md'))
    expect(removePersonalFile(storage, 'a.md').map(item => item.path)).toEqual(['b.md'])

    const broken: StorageLike = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readPersonalFiles(broken)).toEqual([])
    expect(addPersonalFile(broken, entry('a.md'))).toEqual([entry('a.md')])
  })
})

describe('extensionOf', () => {
  it('handles dots, separators, and dotfiles', () => {
    expect(extensionOf('notes.MD')).toBe('md')
    expect(extensionOf('dir/readme.txt')).toBe('txt')
    expect(extensionOf('dir\\readme.txt')).toBe('txt')
    expect(extensionOf('Makefile')).toBe('')
    expect(extensionOf('.gitignore')).toBe('')
    expect(extensionOf('archive.tar.gz')).toBe('gz')
  })
})
