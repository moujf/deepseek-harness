import { describe, expect, it } from 'vitest'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { PortalPageDescriptor } from '@nanxiaoning/dsh-portal-contract/types'
import {
  ASSISTANT_PAGE_ID,
  ASSISTANT_PAGE_PATH,
  ASSISTANT_STATUS_ID,
  ASSISTANT_TAB_ID,
  ASSISTANT_TAB_KIND,
  PORTAL_ASSISTANT_NAMESPACE,
  PORTAL_EXPORT_CONFIRM,
  PORTAL_RECEIPT,
  PORTAL_RESULT_CONFIRM,
  PORTAL_TASK_PLAN,
  apply,
  createAssistantPageDescriptor,
  inject,
} from '../src/client/index.ts'
import type { SidebarRightTabDefinitionLike } from '../src/client/types.ts'

interface RecordedSlot {
  readonly options: Readonly<Record<string, unknown>>
  readonly component: unknown
}

function fakeContext(): {
  ctx: ClientContext
  locales: string[]
  pages: PortalPageDescriptor[]
  tabs: SidebarRightTabDefinitionLike[]
  actions: Array<{ action: string; locale: string }>
  opened: string[]
  injected: string[]
  slots: RecordedSlot[]
  effects: Array<() => void>
} {
  const locales: string[] = []
  const pages: PortalPageDescriptor[] = []
  const tabs: SidebarRightTabDefinitionLike[] = []
  const actions: Array<{ action: string; locale: string }> = []
  const opened: string[] = []
  const injected: string[] = []
  const slots: RecordedSlot[] = []
  const effects: Array<() => void> = []
  const ctx = {
    effect(factory: () => unknown): unknown {
      const dispose = factory()
      if (typeof dispose === 'function') effects.push(dispose as () => void)
      return dispose
    },
    slots: {
      inject(name: string, create: () => () => void): unknown {
        injected.push(name)
        create()
        return undefined
      },
      register(options: Readonly<Record<string, unknown>>, component: unknown): () => void {
        slots.push({ options, component })
        return () => {}
      },
    },
    locale: {
      register(namespace: string): () => void {
        locales.push(namespace)
        return () => {}
      },
      bind(namespace: string): (key: string) => string {
        return (key: string) => `${namespace}:${key}`
      },
    },
    portalNav: {
      register(page: PortalPageDescriptor): () => void {
        pages.push(page)
        return () => {}
      },
    },
    sidebarRightTabs: {
      register(definition: SidebarRightTabDefinitionLike): () => void {
        tabs.push(definition)
        return () => {}
      },
    },
    sidebarRight: {
      openTab(kind: string): void {
        opened.push(kind)
      },
    },
    actionCards: {
      register(descriptor: { readonly action: string; readonly locale: string }): () => void {
        actions.push({ action: descriptor.action, locale: descriptor.locale })
        return () => {}
      },
    },
  } as unknown as ClientContext
  return { ctx, locales, pages, tabs, actions, opened, injected, slots, effects }
}

describe('assistant page and registration', () => {
  it('describes a menu-only page that reuses the official conversation panel', () => {
    expect(inject).toEqual([
      'slots', 'locale', 'portalNav', 'actionCards', 'sidebarRightTabs', 'sidebarRight',
    ])
    const page = createAssistantPageDescriptor()
    expect(page).toEqual({
      id: ASSISTANT_PAGE_ID,
      path: ASSISTANT_PAGE_PATH,
      panelId: 'conversation',
      group: 'core',
      locale: PORTAL_ASSISTANT_NAMESPACE,
      labelKey: 'nav',
      permission: 'personal.use',
      order: 3,
    })
    expect(page.component).toBeUndefined()
    expect('component' in page).toBe(false)
  })

  it('registers dictionaries, page, tab type, status bar, task pane and four card bodies', () => {
    const fake = fakeContext()
    apply(fake.ctx)
    expect(fake.locales).toEqual([PORTAL_ASSISTANT_NAMESPACE])
    expect(fake.pages).toHaveLength(1)
    expect(fake.tabs).toHaveLength(1)
    expect(fake.tabs[0]?.id).toBe(ASSISTANT_TAB_ID)
    expect(fake.tabs[0]?.kind).toBe(ASSISTANT_TAB_KIND)
    expect(fake.tabs[0]?.priority).toBe('builtin')
    expect(fake.tabs[0]?.title()).toBe(`${PORTAL_ASSISTANT_NAMESPACE}:task.tab`)
    expect(fake.injected).toEqual([
      'conversation.session.header.utilities',
      'sidebar.right.pane.tab',
      'sidebar.right.pane.tab.title',
    ])
    expect(fake.slots.map(slot => slot.options.name)).toEqual([
      'conversation.session.header.utilities',
      'sidebar.right.pane.tab',
      'sidebar.right.pane.tab.title',
    ])
    expect(fake.slots[0]?.options.id).toBe(ASSISTANT_STATUS_ID)
    expect(fake.slots[0]?.options.order).toBe(-5)
    expect(fake.slots[1]?.options.key).toBe(ASSISTANT_TAB_ID)
    expect(fake.slots[2]?.options.key).toBe(ASSISTANT_TAB_ID)
    expect(fake.actions.map(action => action.action)).toEqual([
      PORTAL_TASK_PLAN, PORTAL_RESULT_CONFIRM, PORTAL_EXPORT_CONFIRM, PORTAL_RECEIPT,
    ])
    expect(fake.actions.every(action => action.locale === PORTAL_ASSISTANT_NAMESPACE)).toBe(true)
    // Dictionaries, page, tab type and one effect per card body.
    expect(fake.effects).toHaveLength(7)
  })

  it('opens the task pane from the status bar injection', () => {
    const fake = fakeContext()
    apply(fake.ctx)
    const status = fake.slots.find(slot => slot.options.id === ASSISTANT_STATUS_ID)
    expect(status).toBeDefined()
    const injectFace = status?.options.inject
    expect(typeof injectFace).toBe('function')
    const values = (injectFace as () => { onOpen: () => void })()
    values.onOpen()
    expect(fake.opened).toEqual([ASSISTANT_TAB_KIND])
  })
})
