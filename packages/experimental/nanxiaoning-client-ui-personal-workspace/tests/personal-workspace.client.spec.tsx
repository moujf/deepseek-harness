/**
 * Behaviour tests for the personal workspace page: registration descriptor,
 * file listing/preview, metadata-only documents, registration persistence,
 * and the read-only skill catalog.
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { PortalPageDescriptor } from '@nanxiaoning/dsh-portal-contract/types'
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  apply,
  createPersonalPageDescriptor,
  type StorageLike,
} from '../src/client/index.ts'
import { createPersonalWorkspacePage } from '../src/client/PersonalWorkspacePage.tsx'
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

/** In-memory storage preserving the registry across unmounts. */
class MemoryStorage implements StorageLike {
  private value: string | null = null
  getItem(): string | null {
    return this.value
  }

  setItem(_key: string, value: string): void {
    this.value = value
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
  const entries = options.entries ?? []
  const stat = vi.fn(async (_sessionId: string, path: string): Promise<RemoteResultLike<FileStatLike>> => ({
    ok: true,
    value: {
      absolutePath: `C:/ws/${path}`,
      version: 'v1',
      ...(options.statBytes === undefined ? {} : { bytes: options.statBytes }),
    },
  }))
  const read = vi.fn(async (): Promise<RemoteResultLike<FileTextLike>> => options.readCode === 'workspace-file/not-text'
    ? { ok: false, error: { code: 'workspace-file/not-text', message: 'not text' } }
    : {
      ok: true,
      value: {
        absolutePath: 'C:/ws/file',
        version: 'v1',
        offset: 0,
        text: options.readText ?? '',
        lines: 1,
        eof: options.readEof ?? true,
      },
    })
  const list = vi.fn(async (): Promise<RemoteResultLike<DirectoryListingLike>> => options.listError === undefined
    ? { ok: true, value: { path: '', entries, truncated: options.truncated ?? false } }
    : { ok: false, error: options.listError })
  const skills = vi.fn(async (): Promise<RemoteResultLike<SkillListValueLike>> => ({
    ok: true,
    value: { skills: options.skills ?? [] },
  }))
  return { workspaceFiles: { list, stat, read }, skills: { list: skills } }
}

/**
 * Render the page with fake dependencies.
 * @param remote - fake Remote.
 * @param sessions - fake sessions.
 * @param storage - fake storage.
 * @returns the rendered view.
 */
function renderPage(remote: PersonalWorkspaceRemote, sessions: SessionsFace, storage: StorageLike) {
  const t: PersonalTranslate = key => zh[key]
  const Page = createPersonalWorkspacePage({
    remote,
    sessions,
    t,
    storage: () => storage,
    readPrincipal: () => undefined,
  })
  return render(<Page page={createPersonalPageDescriptor(Page)} navigate={() => {}} />)
}

describe('page registration', () => {
  it('registers the personal page with the frozen descriptor and dictionaries', () => {
    const registered: PortalPageDescriptor[] = []
    const dictionaries: Array<{ namespace: string; dicts: Readonly<Record<string, Readonly<Record<string, string>>>> }> = []
    const fake = {
      effect: (callback: () => (() => void) | undefined): void => {
        callback()
      },
      locale: {
        register: (namespace: string, dicts: Readonly<Record<string, Readonly<Record<string, string>>>>): (() => void) => {
          dictionaries.push({ namespace, dicts })
          return () => {}
        },
        bind: (namespace: string) => (key: string): string => `${namespace}:${key}`,
      },
      portalNav: {
        register: (page: PortalPageDescriptor): (() => void) => {
          registered.push(page)
          return () => {}
        },
      },
      remote: createRemote(),
      sessions: new FakeSessions([]),
      get: (): undefined => undefined,
    }

    apply(fake as unknown as ClientContext)

    expect(registered).toHaveLength(1)
    const page = registered[0]
    expect(page?.id).toBe('personal')
    expect(page?.path).toBe('/personal')
    expect(page?.group).toBe('personal')
    expect(page?.locale).toBe('portal.personal')
    expect(page?.labelKey).toBe('nav')
    expect(page?.permission).toBe('personal.use')
    expect(page?.order).toBe(10)
    expect(typeof page?.component).toBe('function')

    expect(dictionaries).toHaveLength(1)
    expect(dictionaries[0]?.namespace).toBe('portal.personal')
    expect(dictionaries[0]?.dicts.zh?.nav).toBe('个人空间')
    expect(dictionaries[0]?.dicts.en?.nav).toBe('Personal Space')
  })
})

describe('workspace files', () => {
  it('shows the empty-session state without a session', async () => {
    const view = renderPage(createRemote(), new FakeSessions([]), new MemoryStorage())
    expect(await view.findByText(zh.noSession)).toBeTruthy()
  })

  it('renders listed files with type and size', async () => {
    const remote = createRemote({
      entries: [
        { name: 'notes.md', type: 'file', size: 12 },
        { name: 'docs', type: 'directory' },
      ],
    })
    const view = renderPage(remote, new FakeSessions(['s1']), new MemoryStorage())

    const notes = await view.findByRole('button', { name: /notes\.md/ })
    expect(notes.textContent).toContain('文件')
    expect(notes.textContent).toContain('12 B')
    const directory = view.getByRole('button', { name: /docs/ })
    expect(directory.textContent).toContain('目录')
    expect(directory.hasAttribute('disabled')).toBe(true)
  })

  it('previews a small text file and notes the truncation', async () => {
    const remote = createRemote({
      entries: [{ name: 'notes.md', type: 'file', size: 11 }],
      statBytes: 11,
      readText: 'hello world',
      readEof: false,
    })
    const view = renderPage(remote, new FakeSessions(['s1']), new MemoryStorage())

    fireEvent.click(await view.findByRole('button', { name: /notes\.md/ }))
    await view.findByText('hello world')

    // oxlint-disable-next-line typescript/unbound-method -- Assertion inspects the spy and never calls it.
    expect(remote.workspaceFiles.read).toHaveBeenCalledWith(
      // `workspaceFiles.read` line offsets are 1-based; 0 is refused by the gateway.
      's1', 'notes.md', { offset: 1, limit: 200 }, expect.any(AbortSignal),
    )
    expect(view.getByText(zh.truncatedNote)).toBeTruthy()
    expect(view.container.querySelector('[data-personal-preview="text"]')).not.toBeNull()
  })

  it('registers PDFs as metadata only and never reads them', async () => {
    const remote = createRemote({
      entries: [{ name: 'report.pdf', type: 'file', size: 1024 }],
      statBytes: 1024,
    })
    const view = renderPage(remote, new FakeSessions(['s1']), new MemoryStorage())

    fireEvent.click(await view.findByRole('button', { name: /report\.pdf/ }))
    await view.findByText(zh.metadataNote)

    // oxlint-disable-next-line typescript/unbound-method -- Assertion inspects the spy and never calls it.
    expect(remote.workspaceFiles.read).not.toHaveBeenCalled()
    expect(view.container.querySelector('[data-personal-preview="metadata"]')).not.toBeNull()
  })

  it('falls back to metadata when the Host refuses text decoding', async () => {
    const remote = createRemote({
      entries: [{ name: 'notes.md', type: 'file', size: 11 }],
      statBytes: 11,
      readCode: 'workspace-file/not-text',
    })
    const view = renderPage(remote, new FakeSessions(['s1']), new MemoryStorage())

    fireEvent.click(await view.findByRole('button', { name: /notes\.md/ }))
    await view.findByText(zh.notTextNote)
    expect(view.container.querySelector('[data-personal-preview="metadata"]')).not.toBeNull()
  })

  it('surfaces a readable listing error', async () => {
    const remote = createRemote({
      listError: { code: 'workspace-file/not-found', message: 'workspace missing' },
    })
    const view = renderPage(remote, new FakeSessions(['s1']), new MemoryStorage())

    expect(await view.findByText(/workspace-file\/not-found: workspace missing/)).toBeTruthy()
  })

  it('registers a file and keeps it after remounting', async () => {
    const storage = new MemoryStorage()
    const remote = createRemote({
      entries: [{ name: 'notes.md', type: 'file', size: 11 }],
      statBytes: 11,
      readText: 'hello',
    })
    const first = renderPage(remote, new FakeSessions(['s1']), storage)

    fireEvent.click(await first.findByRole('button', { name: /notes\.md/ }))
    await first.findByText('hello')
    fireEvent.click(first.getByRole('button', { name: zh.register }))

    const list = first.container.querySelector('[data-personal-registered]')
    expect(list).not.toBeNull()
    expect(within(list as HTMLElement).getByText('notes.md')).toBeTruthy()
    first.unmount()

    const second = renderPage(remote, new FakeSessions(['s1']), storage)
    await waitFor(() => {
      const remounted = second.container.querySelector('[data-personal-registered]')
      expect(remounted).not.toBeNull()
      expect(within(remounted as HTMLElement).getByText('notes.md')).toBeTruthy()
    })

    const remounted = second.container.querySelector('[data-personal-registered]') as HTMLElement
    fireEvent.click(within(remounted).getByRole('button', { name: zh.remove }))
    await waitFor(() => {
      expect(within(remounted).queryByText('notes.md')).toBeNull()
    })
  })
})

describe('skill catalog', () => {
  it('lists skills read-only with details and no enable/disable controls', async () => {
    const remote = createRemote({
      skills: [{
        name: 'demo-skill',
        description: 'A demo skill',
        path: 'C:/skills/demo/SKILL.md',
        whenToUse: 'When demonstrating',
        modelInvocable: true,
      }],
    })
    const view = renderPage(remote, new FakeSessions(['s1']), new MemoryStorage())

    fireEvent.click(await view.findByRole('button', { name: zh.skillsTab }))
    await view.findByText('demo-skill')
    // oxlint-disable-next-line typescript/unbound-method -- Assertion inspects the spy and never calls it.
    expect(remote.skills.list).toHaveBeenCalledWith({ sessionId: 's1' }, expect.any(AbortSignal))

    fireEvent.click(view.getByRole('button', { name: /demo-skill/ }))
    const detail = view.container.querySelector('[data-personal-skill-detail]')
    expect(detail).not.toBeNull()
    expect(within(detail as HTMLElement).getByText('C:/skills/demo/SKILL.md')).toBeTruthy()
    expect(within(detail as HTMLElement).getByText('When demonstrating')).toBeTruthy()

    const text = view.container.textContent ?? ''
    expect(text).not.toMatch(/启用|停用/)
    expect(text).not.toContain('Enable')
    expect(text).not.toContain('Disable')
  })

  it('shows the empty catalog state', async () => {
    const remote = createRemote({ skills: [] })
    const view = renderPage(remote, new FakeSessions(['s1']), new MemoryStorage())

    fireEvent.click(await view.findByRole('button', { name: zh.skillsTab }))
    expect(await view.findByText(zh.skillsEmpty)).toBeTruthy()
  })
})
