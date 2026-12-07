/**
 * Shared fakes for the portal-shell unit suite. They implement only the
 * structural faces the shell consumes, so no official Client package (or
 * React tree) needs to load.
 */

import type {
  AuthPrincipal,
  Permission,
  PortalPageDescriptor,
  RoleId,
  UserId,
} from '@nanxiaoning/dsh-portal-contract/types'
import type { PortalAuthLike, PortalLayoutLike } from '../src/client/nav.ts'
import type { PortalLocaleLike, PortalSlotsLike } from '../src/client/shell.ts'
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
}

/**
 * Create a fake slot registry.
 * @returns the face and its ledger.
 */
export function createSlots(): FakeSlots {
  const registrations: FakeRegistration[] = []
  return {
    registrations,
    slots: {
      register(options, component) {
        const record: FakeRegistration = { options, component }
        registrations.push(record)
        return () => {
          const index = registrations.indexOf(record)
          if (index !== -1) registrations.splice(index, 1)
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

/** Fake layout recording every selected panel. */
export interface FakeLayout extends PortalLayoutLike {
  readonly calls: string[]
}

/**
 * Create a fake layout face.
 * @returns the face and its selection log.
 */
export function createLayout(): FakeLayout {
  const calls: string[] = []
  return {
    calls,
    selectPanel(panelId) {
      calls.push(panelId)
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

/** Fake locale face resolving `namespace:key`. */
export const fakeLocale: PortalLocaleLike = {
  bind: namespace => key => `${namespace}:${key}`,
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
