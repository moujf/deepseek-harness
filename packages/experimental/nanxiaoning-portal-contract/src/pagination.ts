/**
 * Cursor pagination shared by every list Remote.
 *
 * @module @nanxiaoning/dsh-portal-contract/pagination
 */

/** Query parameters for a cursor-paginated list. */
export interface PageQuery {
  /** Opaque cursor; empty or omitted means the first page. */
  readonly cursor?: string
  /** Page size, 1–200, default 50. */
  readonly limit?: number
}

/** One page of results. */
export interface Page<T> {
  /** Items in this page. */
  readonly items: readonly T[]
  /** Cursor of the next page; omitted when this is the last page. */
  readonly nextCursor?: string
  /** Total number of matching records when the backend can supply it. */
  readonly total?: number
}
