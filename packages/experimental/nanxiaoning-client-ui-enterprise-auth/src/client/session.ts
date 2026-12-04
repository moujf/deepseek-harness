/**
 * sessionStorage-backed session persistence for the portal client.
 *
 * The contract stores only the opaque token under `nx.session`; the principal
 * is always re-derived by `currentUser`, so a stale principal can never be
 * trusted after a refresh. `localStorage` is deliberately never used: closing
 * the tab ends the session.
 *
 * The storage surface is injected so the service can be unit-tested without a
 * browser, and the browser lookup happens when the service is constructed
 * (inside `apply`), never at module top level.
 *
 * @module @nanxiaoning/dsh-client-ui-enterprise-auth/client/session
 */

import type { SessionToken } from '@nanxiaoning/dsh-portal-contract/types'

/** Key the contract reserves for the portal session token. */
export const SESSION_STORAGE_KEY = 'nx.session'

/** The subset of `Storage` the portal needs. */
export interface SessionStorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/** Token persistence used by {@link PortalAuthService}. */
export interface SessionStore {
  /** The persisted token, or `undefined` when the tab has none. */
  read(): SessionToken | undefined
  /** Persist one token. */
  write(token: SessionToken): void
  /** Forget the persisted token. */
  clear(): void
}

/**
 * Wrap a storage in the small session surface. A missing storage (Node,
 * hardened iframe, privacy mode) degrades to an in-memory value that lasts as
 * long as the service instance rather than throwing.
 * @param storage - the backing storage, or `undefined` when unavailable.
 * @returns the session store.
 */
export function createSessionStore(storage: SessionStorageLike | undefined): SessionStore {
  let memory: SessionToken | undefined
  if (storage === undefined) {
    return {
      read: () => memory,
      write: (token) => { memory = token },
      clear: () => { memory = undefined },
    }
  }
  return {
    read: () => {
      try {
        const value = storage.getItem(SESSION_STORAGE_KEY)
        return value === null || value === '' ? undefined : value as SessionToken
      } catch {
        return memory
      }
    },
    write: (token) => {
      memory = token
      try { storage.setItem(SESSION_STORAGE_KEY, token) } catch { /* keep the in-memory copy */ }
    },
    clear: () => {
      memory = undefined
      try { storage.removeItem(SESSION_STORAGE_KEY) } catch { /* keep the in-memory copy */ }
    },
  }
}

/**
 * Resolve the browser sessionStorage without touching it at module load.
 * Access can throw (sandboxed frames, storage disabled); treat that as absent.
 * @returns the browser storage, or `undefined` outside a usable browser.
 */
export function browserSessionStorage(): SessionStorageLike | undefined {
  try {
    const storage = (globalThis as { readonly sessionStorage?: SessionStorageLike }).sessionStorage
    return storage
  } catch {
    return undefined
  }
}
