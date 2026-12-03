/**
 * Minimal subscription surface shared by Host and Client contract types.
 *
 * It mirrors the shape of the official `HostObservable` without making the
 * pure contract package depend on Client UI packages.
 *
 * @module @nanxiaoning/dsh-portal-contract/observable
 */

/** A readable value with change notification. */
export interface Observable<T> {
  /** Current value. */
  getSnapshot(): T
  /** Subscribe to changes; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void
}
