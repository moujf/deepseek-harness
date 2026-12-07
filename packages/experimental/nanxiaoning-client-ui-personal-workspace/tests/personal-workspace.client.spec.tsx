/**
 * Behaviour tests for the personal workspace group: descriptor registration,
 * workspace file import/preview/knowledge flag, memory notes, runtime save,
 * and the read-only skill catalog.
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  PERSONAL_PAGES,
  apply,
  createPersonalPageDescriptor,
  readWorkspaceState,
  type StorageLike,
  type WorkspaceState,
} from '../src/client/index.ts'
import { createPersonalWorkspacePage } from '../src/client/WorkspacePage.tsx'
import { createKnowledgePage } from '../src/client/KnowledgePage.tsx'
import { createMemoryPage } from '../src/client/MemoryPage.tsx'
import { createRuntimePage } from '../src/client/RuntimePage.tsx'
import { createSkillsPage } from '../src/client/SkillsPage.tsx'
import { WORKSPACE_STORAGE_KEY } from '../src/client/workspace-store.ts'
import { zh, type PersonalTranslate } from '../src/client/locales.ts'
import type {
  DirectoryEntryLike,
  DirectoryListingLike,
  FileStatLike,
  FileTextLike,
  PersonalWorkspaceRemote,
  RemoteFailureLike,
  RemoteResultLike,
  SessionListSnapshotLike,
  SessionsFace,
  SkillEntryLike,
  SkillListValueLike,
} from '../src/client/types.ts'

afterEach(cleanup)

/** In-memory storage keyed like `localStorage`. */
class MemoryStorage implements StorageLike {
  private readonly values = new Map<string, string>()
  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }
}

/** Fake session catalog with explicit snapshots. */
class FakeSessions implements SessionsFace {
  private snapshot: SessionListSnapshotLike = { ids: [], byId: {} }
  private readonly listeners = new Set<() => void>()
  readonly refresh = vi.fn(async (): Promise<void> => {})
  readonly list = {
    getSnapshot: (): SessionListSnapshotLike => this.snapshot,
    subscribe: (listener: () => void): (() => void) => {
      this.listeners.add(listener)
      return () => {
        this.listeners.delete(listener)
      }
    },
  }

  constructor(ids: readonly string[]) {
    this.setIds(ids)
  }

  setIds(ids: readonly string[]): void {
    const byId: Record<string, { id: string; displayTitle: string }> = {}
    for (const id of ids) byId[id] = { id, displayTitle: `会话 ${id}` }
    this.snapshot = { ids, byId }
    for (const listener of [...this.listeners]) listener()
  }
}

/** Options scripting the fake Remote. */
interface RemoteOptions {
  readonly entries?: readonly DirectoryEntryLike[]
  readonly truncated?: boolean
  readonly statBytes?: number
  readonly readText?: string
  readonly readEof?: boolean
  readonly readCode?: 'workspace-file/not-text'
  readonly listError?: RemoteFailureLike
  readonly skills?: readonly SkillEntryLike[]
}

/**
 * Build a fake Remote implementing the structural faces.
 * @param options - scripted responses.
 * @returns the Remote face.
 */
function createRemote(options: RemoteOptions = {}): PersonalWorkspaceRemote {
  const stat = vi.fn(async (_sessionId: string, path: string): Promise<RemoteResultLike<FileStatLike>> => ({
    ok: true,
    value: { absolutePath: `C:/ws/${path}`, version: 'v1', ...(options.statBytes === undefined ? {} : { bytes: options.statBytes }) },
  }))
  const read = vi.fn(async (): Promise<RemoteResultLike<FileTextLike>> => options.readCode === 'workspace-file/not-text'
    ? { ok: false, error: { code: 'workspace-file/not-text', message: 'not text' } }
    : {
      ok: true,
      value: {
        absolutePath: 'C:/ws/file',
        version: 'v1',
        offset: 1,
        text: options.readText ?? '',
        lines: 1,
        eof: options.readEof ?? true,
      },
    })
  const list = vi.fn(async (): Promise<RemoteResultLike<DirectoryListingLike>> => options.listError === undefined
    ? { ok: true, value: { path: '', entries: options.entries ?? [], truncated: options.truncated ?? false } }
    : { ok: false, error: options.listError })
  const skills = vi.fn(async (): Promise<RemoteResultLike<SkillListValueLike>> => ({
    ok: true,
    value: { skills: options.skills ?? [] },
  }))
  return { workspaceFiles: { list, stat, read }, skills: { list: skills } }
}

/** Build a File-like object that avoids jsdom's Blob implementation. */
function fakeFile(name: string, body: string, type = 'text/plain'): File {
  return {
    name,
    size: body.length,
    type,
    text: async () => body,
  } as unknown as File
}

/** Shared translator over the Chinese dictionary. */
const t: PersonalTranslate = key => zh[key]

/**
 * Render the workspace page with fake dependencies.
 * @param remote - fake Remote.
 * @param storage - fake storage.
 * @returns the rendered view.
 */
function renderWorkspace(remote: PersonalWorkspaceRemote, storage: StorageLike) {
  const Page = createPersonalWorkspacePage({
    remote,
    sessions: new FakeSessions(['s1']),
    t,
    storage: () => storage,
    readPrincipal: () => undefined,
  })
  return render(<Page />)
}

/** Read and parse the persisted state. */
function stateOf(storage: StorageLike): WorkspaceState {
  return readWorkspaceState(storage)
}

describe('personal group registration', () => {
  it('registers six pages and the dictionaries', () => {
    const registered: unknown[] = []
    const dictionaries: unknown[] = []
    const ctx = {
      effect(fn: () => unknown) { return fn() },
      get: () => undefined,
      locale: {
        register: (namespace: string, dicts: unknown) => {
          dictionaries.push({ namespace, dicts })
          return () => {}
        },
        bind: () => t,
      },
      portalNav: {
        register: (page: unknown) => {
          registered.push(page)
          return () => {}
        },
      },
      remote: createRemote(),
      sessions: new FakeSessions([]),
    } as unknown as ClientContext

    apply(ctx)

    expect(dictionaries).toHaveLength(1)
    expect(registered).toHaveLength(6)
    const ids = registered.map(page => (page as { id: string }).id)
    expect(ids).toEqual([
      PERSONAL_PAGES.workspace.id,
      PERSONAL_PAGES.knowledge.id,
      PERSONAL_PAGES.skills.id,
      PERSONAL_PAGES.memory.id,
      PERSONAL_PAGES.assets.id,
      PERSONAL_PAGES.runtime.id,
    ])
    expect(createPersonalPageDescriptor({ ...PERSONAL_PAGES.knowledge, component: () => null }).path)
      .toBe('/personal/knowledge')
  })
})

describe('workspace page', () => {
  it('imports a local text file, previews it, and flags it as knowledge', async () => {
    const storage = new MemoryStorage()
    const view = renderWorkspace(createRemote(), storage)

    expect(view.getByRole('heading', { level: 1, name: zh.workspaceTitle })).toBeTruthy()
    expect(view.getAllByText(zh.emptyRecords).length).toBeGreaterThan(0)

    const input = view.container.querySelector('input[type=file]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [fakeFile('local.txt', 'hello local')] } })

    await view.findByText('local.txt')
    expect(view.getByText('文本可预览')).toBeTruthy()
    expect(stateOf(storage).files).toHaveLength(1)

    fireEvent.click(view.getAllByRole('button', { name: zh.preview })[0]!)
    await view.findByText('hello local')

    fireEvent.click(view.getByRole('button', { name: zh.addToKnowledge }))
    await waitFor(() => { expect(stateOf(storage).files[0]?.knowledge).toBe(true) })
  })

  it('previews and registers a server workspace file with 1-based line offsets', async () => {
    const storage = new MemoryStorage()
    const remote = createRemote({
      entries: [{ name: 'notes.md', type: 'file', size: 11 }],
      statBytes: 11,
      readText: 'remote text',
    })
    const view = renderWorkspace(remote, storage)

    await view.findByText('notes.md')
    fireEvent.click(view.getAllByRole('button', { name: zh.preview }).at(-1)!)
    await view.findByText('remote text')
    expect(view.container.querySelector('[data-personal-preview="text"]')).not.toBeNull()
    // oxlint-disable-next-line typescript/unbound-method -- Assertion inspects the spy and never calls it.
    expect(remote.workspaceFiles.read).toHaveBeenCalledWith(
      's1', 'notes.md', { offset: 1, limit: 200 }, expect.any(AbortSignal),
    )

    fireEvent.click(view.getAllByRole('button', { name: zh.register })[0]!)
    await waitFor(() => { expect(stateOf(storage).files).toHaveLength(1) })
  })
})

describe('knowledge and asset pages', () => {
  it('lists only knowledge files and can remove one', async () => {
    const storage = new MemoryStorage()
    storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({
      files: [
        { id: 'a', name: 'known.md', type: 'md', size: 10, text: 'x', time: 't', knowledge: true },
        { id: 'b', name: 'plain.md', type: 'md', size: 10, time: 't', knowledge: false },
      ],
      assets: [],
      notes: [],
      logs: [],
      preferences: { folder: '个人工作区（虚拟）', model: 'local', allowLocalTasks: true },
    }))
    const Page = createKnowledgePage({ storage: () => storage, t })
    const view = render(<Page />)

    expect(await view.findByText('known.md')).toBeTruthy()
    expect(view.queryByText('plain.md')).toBeNull()
    fireEvent.click(view.getByRole('button', { name: zh.removeFromKnowledge }))
    await waitFor(() => { expect(stateOf(storage).files[0]?.knowledge).toBe(false) })
  })
})

describe('memory page', () => {
  it('adds and deletes a memory note', async () => {
    const storage = new MemoryStorage()
    const Page = createMemoryPage({ storage: () => storage, t })
    const view = render(<Page />)

    fireEvent.click(view.getByRole('button', { name: `＋ ${zh.addMemory}` }))
    fireEvent.change(view.getByRole('textbox', { name: zh.nameLabel }), { target: { value: '输出规范' } })
    fireEvent.change(view.getByRole('textbox', { name: zh.contentLabel }), { target: { value: '先列结构' } })
    fireEvent.click(view.getByRole('button', { name: zh.save }))

    await view.findByText('输出规范')
    expect(stateOf(storage).notes[0]?.body).toBe('先列结构')

    fireEvent.click(view.getByRole('button', { name: zh.delete }))
    await waitFor(() => { expect(stateOf(storage).notes).toHaveLength(0) })
  })
})

describe('runtime page', () => {
  it('saves the folder and appends a local task log', async () => {
    const storage = new MemoryStorage()
    const Page = createRuntimePage({ storage: () => storage, t })
    const view = render(<Page />)

    const folder = view.getByRole('textbox', { name: zh.runtimeFolder })
    fireEvent.change(folder, { target: { value: '我的工作区' } })
    fireEvent.click(view.getByRole('button', { name: zh.saveConfig }))

    await view.findByText(/工作区「我的工作区」/)
    expect(stateOf(storage).preferences.folder).toBe('我的工作区')
    expect(stateOf(storage).logs).toHaveLength(1)
  })
})

describe('skill page', () => {
  it('renders the catalog read-only', async () => {
    const remote = createRemote({
      skills: [{ name: 'dsh-doc', path: 'C:/skills/dsh-doc/SKILL.md', description: 'DSH facts', modelInvocable: true }],
    })
    const Page = createSkillsPage({ remote, sessions: new FakeSessions(['s1']), t })
    const view = render(<Page />)

    expect(await view.findByText('dsh-doc')).toBeTruthy()
    expect(view.getByRole('button', { name: zh.details })).toBeTruthy()
    expect(view.queryByRole('button', { name: /启用|停用|启停/ })).toBeNull()
    fireEvent.click(view.getByRole('button', { name: zh.details }))
    await view.findByText(zh.readOnly)
  })
})
