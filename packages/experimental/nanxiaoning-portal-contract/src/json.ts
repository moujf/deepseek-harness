/**
 * JSON value shapes used by portal metadata fields.
 *
 * @module @nanxiaoning/dsh-portal-contract/json
 */

/** A value that round-trips through JSON without loss. */
export type JsonPrimitive = string | number | boolean | null

/** Any JSON value. */
export type JsonValue = JsonPrimitive | readonly JsonValue[] | { readonly [key: string]: JsonValue }

/** A JSON object. */
export type JsonObject = { readonly [key: string]: JsonValue }
