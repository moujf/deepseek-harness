/**
 * Pure hash-route helpers. Browser listener installation lives in `shell.ts`;
 * these functions are what deep-link tests assert against.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell/client
 */

import type { PortalPageDescriptor } from '@nanxiaoning/dsh-portal-contract/types'

/** Status route shown for an optional path that does not exist. */
export const NOT_FOUND_PATH = '/404'
/** Status route shown for a registered path the principal may not open. */
export const FORBIDDEN_PATH = '/403'

/** One parsed hash location. */
export interface ParsedHashRoute {
  /** Route path beginning with `/`. */
  readonly path: string
  /** Decoded query parameters. */
  readonly params: Readonly<Record<string, string>>
}

/** Resolution of a path against the page ledger. */
export type PortalRoute =
  | { readonly kind: 'page'; readonly page: PortalPageDescriptor }
  | { readonly kind: 'forbidden' }
  | { readonly kind: 'not-found' }

/**
 * Decode one URL component without throwing on malformed escapes.
 * @param value - raw component.
 * @returns the decoded value, or the raw value when decoding fails.
 */
function decodeComponent(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/**
 * Parse a `location.hash` value into a path and query parameters.
 *
 * Accepted forms: `#/agents`, `/agents`, `#/agents?tab=mine`, and `''`.
 * Empty hashes and relative paths resolve to `undefined` so callers can apply
 * the default page.
 *
 * @param hash - raw hash, with or without the leading `#`.
 * @returns the parsed route, or undefined when no absolute path is present.
 */
export function parseHashRoute(hash: string): ParsedHashRoute | undefined {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash
  if (raw === '') return undefined
  const queryIndex = raw.indexOf('?')
  const path = queryIndex === -1 ? raw : raw.slice(0, queryIndex)
  if (!path.startsWith('/')) return undefined
  const params: Record<string, string> = {}
  if (queryIndex !== -1) {
    for (const pair of raw.slice(queryIndex + 1).split('&')) {
      if (pair === '') continue
      const separator = pair.indexOf('=')
      const key = separator === -1 ? pair : pair.slice(0, separator)
      const value = separator === -1 ? '' : pair.slice(separator + 1)
      params[decodeComponent(key)] = decodeComponent(value)
    }
  }
  return { path, params }
}

/**
 * Resolve a path against every registered page.
 *
 * `/403` and `/404` are terminal status routes. A path with no page is a
 * 404; a page the principal may not see is a 403.
 *
 * @param path - route path.
 * @param pages - every registered page, including invisible ones.
 * @param isVisible - visibility predicate bound to the current principal.
 * @returns the resolved route.
 */
export function resolveRoute(
  path: string,
  pages: readonly PortalPageDescriptor[],
  isVisible: (page: PortalPageDescriptor) => boolean,
): PortalRoute {
  if (path === FORBIDDEN_PATH) return { kind: 'forbidden' }
  if (path === NOT_FOUND_PATH) return { kind: 'not-found' }
  const page = pages.find(candidate => candidate.path === path)
  if (page === undefined) return { kind: 'not-found' }
  return isVisible(page) ? { kind: 'page', page } : { kind: 'forbidden' }
}
