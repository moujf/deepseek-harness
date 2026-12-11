/**
 * Client half of the capability plaza (F5).
 *
 * Registers two pages under the `public` group — the plaza itself and "my
 * capabilities" — both backed by the server-side capability API. The plaza
 * shows the capabilities the caller's roles are authorised for; "my
 * capabilities" shows only what the caller subscribed to, including entries
 * since disabled so the subscription can still be cancelled.
 *
 * The server has no session of its own yet (PRD OP-02), so the caller's
 * identity travels in the `X-User-Id` / `X-User-Roles` headers, read from the
 * portal auth service at call time.
 *
 * @module @nanxiaoning/dsh-client-ui-capability-plaza/client
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { AuthPrincipal, PortalPageDescriptor } from '@nanxiaoning/dsh-portal-contract/types'
import { CapabilityApi } from './api.ts'
import type { CapabilityCaller } from './api.ts'
import { createCapabilitiesPage } from './CapabilitiesPage.tsx'
import { createMyCapabilitiesPage } from './MyCapabilitiesPage.tsx'
import { CAPABILITY_LOCALE_NAMESPACE, en, zh } from './locales.ts'
import type { CapabilityTranslate } from './locales.ts'

export type {
  CapabilityApiOptions,
  CapabilityApiErrorKind,
  CapabilityCaller,
  CapabilityItem,
  SharedSkillInstallItem,
  SharedSkillItem,
  SubscriptionState,
  UseResult,
} from './api.ts'
export { CapabilityApi, CapabilityApiError } from './api.ts'
export type { CapabilitiesPageDeps } from './CapabilitiesPage.tsx'
export type { MyCapabilitiesPageDeps } from './MyCapabilitiesPage.tsx'
export { CAPABILITY_LOCALE_NAMESPACE, en, zh } from './locales.ts'
export type { CapabilityLocaleKey, CapabilityTranslate } from './locales.ts'

/** Services this plugin requires before activation. */
export const inject = ['locale', 'portalNav', 'portalAuth'] as const

/** Page id of the plaza, also its `main` panel key. */
export const CAPABILITIES_PAGE_ID = 'capabilities'
/** Hash route of the plaza. */
export const CAPABILITIES_PAGE_PATH = '/capabilities'
/** Page id of "my capabilities". */
export const MYCAPS_PAGE_ID = 'mycaps'
/** Hash route of "my capabilities". */
export const MYCAPS_PAGE_PATH = '/mycaps'
/** Menu order of the plaza (matches the shell's placeholder row). */
export const CAPABILITIES_PAGE_ORDER = 21
/** Menu order of "my capabilities". */
export const MYCAPS_PAGE_ORDER = 22

/**
 * Default server base URL.
 *
 * The integration environment is the only deployment this portal talks to
 * today; a Host-synced config key can replace it when the portal gains one.
 */
export const DEFAULT_CAPABILITY_BASE_URL = 'http://10.100.136.215:30372'

/** Structural view of the portal auth service this plugin reads. */
export interface PortalAuthLike {
  /** The signed-in principal, if any. */
  principal(): AuthPrincipal | undefined
}

/** Navigation service slice this plugin uses. */
interface PortalNavLike {
  register(page: PortalPageDescriptor): () => void
  open(pageId: string): boolean
}

/** Locale service slice this plugin uses. */
interface LocaleLike {
  register(namespace: string, dictionaries: Record<string, Record<string, string>>): () => void
  bind(namespace: string): CapabilityTranslate
}

/** The client context slice this plugin activates against. */
interface CapabilityPlazaContext extends ClientContext {
  readonly locale: LocaleLike
  readonly portalNav: PortalNavLike
  readonly portalAuth: PortalAuthLike
}

/**
 * Read the caller identity from a principal.
 * @param principal - the signed-in principal, if any.
 * @returns the caller headers, or undefined while anonymous.
 */
export function callerOf(principal: AuthPrincipal | undefined): CapabilityCaller | undefined {
  if (principal === undefined) return undefined
  return { userId: principal.userId, roles: principal.roles }
}

/**
 * Build the API client against a live auth service.
 * @param auth - the portal auth service.
 * @param baseUrl - server base URL.
 * @returns the client.
 */
export function createCapabilityApi(auth: PortalAuthLike, baseUrl = DEFAULT_CAPABILITY_BASE_URL): CapabilityApi {
  return new CapabilityApi({ baseUrl, caller: () => callerOf(auth.principal()) })
}

/**
 * Activate the capability plaza plugin.
 * @param ctx - Client root context.
 */
export function apply(ctx: ClientContext): void {
  const shell = ctx as unknown as CapabilityPlazaContext
  const t = shell.locale.bind(CAPABILITY_LOCALE_NAMESPACE)
  const api = createCapabilityApi(shell.portalAuth)

  const pages: readonly PortalPageDescriptor[] = [
    {
      id: CAPABILITIES_PAGE_ID,
      path: CAPABILITIES_PAGE_PATH,
      group: 'public',
      locale: CAPABILITY_LOCALE_NAMESPACE,
      labelKey: 'navCapabilities',
      order: CAPABILITIES_PAGE_ORDER,
      component: createCapabilitiesPage({
        api,
        t,
        openMyCapabilities: () => {
          shell.portalNav.open(MYCAPS_PAGE_ID)
        },
      }),
    },
    {
      id: MYCAPS_PAGE_ID,
      path: MYCAPS_PAGE_PATH,
      group: 'public',
      locale: CAPABILITY_LOCALE_NAMESPACE,
      labelKey: 'navMycaps',
      order: MYCAPS_PAGE_ORDER,
      component: createMyCapabilitiesPage({
        api,
        t,
        openCapabilities: () => {
          shell.portalNav.open(CAPABILITIES_PAGE_ID)
        },
      }),
    },
  ]

  ctx.effect(
    () => shell.locale.register(CAPABILITY_LOCALE_NAMESPACE, { zh, en }),
    'capability-plaza: dictionaries',
  )
  for (const page of pages) {
    ctx.effect(() => shell.portalNav.register(page), `capability-plaza: page ${page.id}`)
  }
}
