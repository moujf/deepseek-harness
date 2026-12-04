/**
 * Password hashing for local enterprise accounts (A3-3).
 *
 * `scrypt` with the work parameters stored in the hash string, so a future
 * parameter bump stays backward-verifiable. No plaintext or reversible
 * encoding is ever persisted. Interface contract:
 * `nanxiaoning-portal/02design/02-插件接口契约.md` §3.4.
 *
 * @module @nanxiaoning/dsh-enterprise-auth/password
 */

import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

/** CPU/memory cost; stored in the hash so older hashes keep verifying. */
const COST = 16_384

/** Block size. */
const BLOCK_SIZE = 8

/** Parallelization. */
const PARALLELIZATION = 1

/** Derived-key length in bytes. */
const KEY_LENGTH = 32

/** Salt length in bytes. */
const SALT_LENGTH = 16

/** Prefix every stored hash carries. */
const HASH_PREFIX = 'scrypt'

/** A freshly hashed password and the salt kept beside it. */
export interface PasswordHash {
  /** `scrypt$N$r$p$salt-hex$hash-hex`. */
  readonly hash: string
  /** Salt as lowercase hex. */
  readonly salt: string
}

/**
 * Hash one plaintext password with a fresh random salt.
 * @param password - plaintext supplied at bootstrap time.
 * @returns the encoded hash and its salt.
 */
export function hashPassword(password: string): PasswordHash {
  const salt = randomBytes(SALT_LENGTH)
  const derived = scryptSync(password, salt, KEY_LENGTH, { N: COST, r: BLOCK_SIZE, p: PARALLELIZATION })
  return {
    hash: [HASH_PREFIX, COST, BLOCK_SIZE, PARALLELIZATION, salt.toString('hex'), derived.toString('hex')].join('$'),
    salt: salt.toString('hex'),
  }
}

/**
 * Verify one plaintext password against a stored hash. Malformed hashes and
 * mismatches both return `false`; the comparison itself is constant-time.
 * @param password - plaintext presented at login.
 * @param encoded - stored `scrypt$…` hash.
 * @returns whether the password matches.
 */
export function verifyPassword(password: string, encoded: string): boolean {
  const parts = encoded.split('$')
  if (parts.length !== 6 || parts[0] !== HASH_PREFIX) return false
  const cost = Number(parts[1])
  const blockSize = Number(parts[2])
  const parallelization = Number(parts[3])
  const salt = Buffer.from(parts[4] ?? '', 'hex')
  const expected = Buffer.from(parts[5] ?? '', 'hex')
  if (!Number.isInteger(cost) || !Number.isInteger(blockSize) || !Number.isInteger(parallelization)) return false
  if (salt.length === 0 || expected.length === 0) return false
  let actual: Buffer
  try {
    actual = scryptSync(password, salt, expected.length, { N: cost, r: blockSize, p: parallelization })
  } catch {
    return false
  }
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}
