import { describe, expect, it } from 'vitest'
import {
  DEFAULT_WORKSPACE_STATE,
  MAX_LOCAL_ENTRIES,
  addLocalFile,
  createLocalEntry,
  parseWorkspaceState,
  removeLocalFile,
  savePreferences,
  setKnowledge,
  upsertNote,
} from '../src/client/workspace-store.ts'

const entry = (id: string) => ({
  id,
  name: `${id}.md`,
  type: 'md',
  size: 3,
  time: 't',
  knowledge: false,
})

describe('workspace state', () => {
  it('falls back to defaults for corrupt or foreign input', () => {
    expect(parseWorkspaceState(null)).toEqual(DEFAULT_WORKSPACE_STATE)
    expect(parseWorkspaceState('{')).toEqual(DEFAULT_WORKSPACE_STATE)
    expect(parseWorkspaceState('[]')).toEqual(DEFAULT_WORKSPACE_STATE)
    expect(parseWorkspaceState('{"files":[{"bad":1}],"notes":[{"id":"n","name":"a","body":"b"}]}').notes)
      .toHaveLength(1)
  })

  it('keeps the newest entries up to the cap', () => {
    let state = DEFAULT_WORKSPACE_STATE
    for (let index = 0; index <= MAX_LOCAL_ENTRIES; index += 1) {
      state = addLocalFile(state, 'files', entry(`f${index}`))
    }
    expect(state.files).toHaveLength(MAX_LOCAL_ENTRIES)
    expect(state.files[0]?.id).toBe('f1')
    expect(state.files.at(-1)?.id).toBe(`f${MAX_LOCAL_ENTRIES}`)
  })

  it('toggles knowledge, removes files, and upserts notes', () => {
    let state = addLocalFile(DEFAULT_WORKSPACE_STATE, 'files', entry('a'))
    state = setKnowledge(state, 'a', true)
    expect(state.files[0]?.knowledge).toBe(true)
    state = upsertNote(state, { id: 'n1', name: 'one', body: 'body' })
    state = upsertNote(state, { id: 'n1', name: 'one!', body: 'body2' })
    expect(state.notes).toEqual([{ id: 'n1', name: 'one!', body: 'body2' }])
    state = removeLocalFile(state, 'files', 'a')
    expect(state.files).toHaveLength(0)
  })

  it('records the saved preferences in the local task trail', () => {
    const state = savePreferences(DEFAULT_WORKSPACE_STATE, {
      folder: '工作区 A',
      model: 'server',
      allowLocalTasks: false,
    })
    expect(state.preferences.folder).toBe('工作区 A')
    expect(state.logs[0]?.event).toContain('工作区「工作区 A」')
    expect(state.logs[0]?.event).toContain('服务端')
  })

  it('marks only small textual imports as previewable', () => {
    expect(createLocalEntry('a.md', '', 10, 'text', false).text).toBe('text')
    expect(createLocalEntry('a.md', '', 10, undefined, false).text).toBeUndefined()
  })
})
