/**
 * Shared fakes for the portal-shell suite. They implement only the structural
 * faces the shell consumes, so no official Client package needs to load.
 */

import type {
  AuthPrincipal,
  Permission,
  PortalPageDescriptor,
  RoleId,
  UserId,
} from '@nanxiaoning/dsh-portal-contract/types'
import type { PortalAuthLike } from '../src/client/nav.ts'
import type { PortalHashWindowLike, PortalLocaleLike, PortalShellLayoutLike, PortalSlotsLike } from '../src/client/shell.ts'
import type { ThemeTokenFace } from '../src/client/v6-skin.ts'

/** One recorded slot registration. */
export interface FakeRegistration {
  readonly options: Record<string, unknown>
  readonly component: unknown
}

/** Fake slot registry with an inspectable registration ledger. */
export interface FakeSlots {
  readonly slots: PortalSlotsLike
  readonly registrations: FakeRegistration[]
  /** Slot keys `inject` was called with, in call order. */
  readonly injected: string[]
}

/**
 * Create a fake slot registry whose `inject` runs its callback at once, as an
 * already-declared slot does.
 * @returns the face and its ledger.
 */
export function createSlots(): FakeSlots {
  const registrations: FakeRegistration[] = []
  const injected: string[] = []
  return {
    registrations,
    injected,
    slots: {
      register(options, component) {
        const record: FakeRegistration = { options, component }
        registrations.push(record)
        return () => {
          const index = registrations.indexOf(record)
          if (index !== -1) registrations.splice(index, 1)
        }
      },
      inject(key, callback) {
        injected.push(key)
        const disposeEffect = callback()
        return () => {
          disposeEffect()
        }
      },
      entries(key) {
        return registrations
          .filter(record => record.options.name === key)
          .map(record => ({ options: { key: record.options.key as string | undefined, id: record.options.id as string | undefined } }))
      },
    },
  }
}

/** One recorded theme-token override, in call order. */
export interface FakeTokenOverride {
  readonly source: string
  readonly tokens: unknown
}

/** Fake theme service with an inspectable override ledger. */
export interface FakeTheme {
  readonly theme: ThemeTokenFace
  readonly overrides: FakeTokenOverride[]
  /** Number of times a returned disposer actually ran. */
  disposals(): number
}

/**
 * Create a fake theme service recording every token override.
 * @returns the face and its ledger.
 */
export function createTheme(): FakeTheme {
  const overrides: FakeTokenOverride[] = []
  let disposals = 0
  return {
    overrides,
    disposals: () => disposals,
    theme: {
      overrideTokens(source, tokens) {
        const record: FakeTokenOverride = { source, tokens }
        overrides.push(record)
        return () => {
          const index = overrides.indexOf(record)
          if (index !== -1) overrides.splice(index, 1)
          disposals += 1
        }
      },
    },
  }
}

/** Fake layout recording every selected panel and fold toggle. */
export interface FakeLayout extends PortalShellLayoutLike {
  readonly calls: string[]
  /** Number of fold/expand toggles requested so far. */
  toggles(): number
}

/**
 * Create a fake layout face.
 * @returns the face and its selection log.
 */
export function createLayout(): FakeLayout {
  const calls: string[] = []
  let toggleCount = 0
  return {
    calls,
    toggles: () => toggleCount,
    selectPanel(panelId) {
      calls.push(panelId)
    },
    toggleSidebar() {
      toggleCount += 1
    },
  }
}

/** Fake auth face with a mutable principal. */
export interface FakeAuth {
  readonly auth: PortalAuthLike & { logout(): Promise<void> }
  logoutCalls(): number
  setPrincipal(principal: AuthPrincipal | undefined): void
}

/**
 * Create a fake auth face.
 * @param initial - starting principal.
 * @returns the face and a principal setter.
 */
export function createAuth(initial: AuthPrincipal | undefined): FakeAuth {
  let current = initial
  let logoutCount = 0
  const listeners = new Set<() => void>()
  return {
    auth: {
      principal: () => current,
      can: permission => current?.permissions.includes(permission) ?? false,
      subscribe(listener) {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
      logout: () => {
        logoutCount += 1
        return Promise.resolve()
      },
    },
    logoutCalls: () => logoutCount,
    setPrincipal(next) {
      current = next
      for (const listener of [...listeners]) listener()
    },
  }
}

/** One recorded dictionary registration. */
export interface FakeDictionary {
  readonly namespace: string
  readonly dictionaries: Readonly<Record<string, Readonly<Record<string, string>>>>
}

/** Fake locale face resolving `namespace:key` and recording dictionaries. */
export interface FakeLocale {
  readonly locale: PortalLocaleLike
  readonly dictionaries: FakeDictionary[]
}

/**
 * Create a fake locale face.
 * @returns the face and its dictionary ledger.
 */
export function createLocale(): FakeLocale {
  const dictionaries: FakeDictionary[] = []
  return {
    dictionaries,
    locale: {
      bind: namespace => key => `${namespace}:${key}`,
      register(namespace, registered) {
        const record: FakeDictionary = { namespace, dictionaries: registered }
        dictionaries.push(record)
        return () => {
          const index = dictionaries.indexOf(record)
          if (index !== -1) dictionaries.splice(index, 1)
        }
      },
    },
  }
}

/** Minimal window double driving `location.hash` and `hashchange`. */
export interface FakeHashWindow extends PortalHashWindowLike {
  /** Set `location.hash` and notify every listener. */
  setHash(hash: string): void
}

/**
 * Create a fake browser window for the hash router.
 * @param initialHash - starting `location.hash`.
 * @returns the window double.
 */
export function createHashWindow(initialHash: string): FakeHashWindow {
  let hash = initialHash
  const listeners = new Set<() => void>()
  const location = {
    get hash(): string {
      return hash
    },
    set hash(next: string) {
      hash = next
      for (const listener of [...listeners]) listener()
    },
  }
  return {
    location,
    addEventListener(_type, listener) {
      listeners.add(listener)
    },
    removeEventListener(_type, listener) {
      listeners.delete(listener)
    },
    setHash(next) {
      location.hash = next
    },
  }
}

/**
 * Build an authenticated principal.
 * @param permissions - effective permissions.
 * @param roles - held roles (display only in tests).
 * @returns the principal.
 */
export function principal(permissions: readonly Permission[], roles: readonly RoleId[] = ['it']): AuthPrincipal {
  return {
    userId: 'user-1' as UserId,
    username: 'tester',
    displayName: '测试用户',
    roles,
    permissions,
    expiresAt: '2026-12-04T00:00:00.000Z',
  }
}

/**
 * Build a page descriptor with test defaults.
 * @param overrides - descriptor fields to replace.
 * @returns the descriptor.
 */
export function page(overrides: Partial<PortalPageDescriptor> & Pick<PortalPageDescriptor, 'id' | 'path'>): PortalPageDescriptor {
  return {
    group: 'core',
    locale: 'portal.test',
    labelKey: overrides.id,
    order: 0,
    ...overrides,
  }
}
