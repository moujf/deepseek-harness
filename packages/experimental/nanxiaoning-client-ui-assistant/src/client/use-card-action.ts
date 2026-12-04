/**
 * One card body's pending and failure state around `act`.
 *
 * The Host decision is the only durable state; this hook tracks only the
 * in-flight verb and the copy for a lost or refused reply.
 *
 * @module @nanxiaoning/dsh-client-ui-assistant/client
 */

import { useCallback, useState } from 'react'
import type { CardAct } from './types.ts'

/** Copy keys of a failed card action. */
export type CardErrorKey = 'card.errorTransport' | 'card.errorUnavailable'

/** Pending and failure state returned by {@link useCardAction}. */
export interface CardActionState {
  /** Verb currently in flight, or undefined. */
  readonly pending: string | undefined
  /** Copy key of the last failure, or undefined. */
  readonly error: CardErrorKey | undefined
  /**
   * Send one verb through the frame's `act`.
   * @param verb - the verb to send.
   */
  run(verb: string): void
}

/**
 * Track one card action at a time.
 * @param act - the frame-supplied action sender.
 * @returns pending state, failure copy and a sync entry point for buttons.
 */
export function useCardAction(act: CardAct): CardActionState {
  const [pending, setPending] = useState<string>()
  const [error, setError] = useState<CardErrorKey>()
  const run = useCallback((verb: string): void => {
    setPending(verb)
    setError(undefined)
    void (async () => {
      try {
        const result = await act(verb)
        if (result === undefined) setError('card.errorTransport')
        else if (result.status === 'refused' || result.status === 'unconfirmed') setError('card.errorUnavailable')
      } catch {
        // A lost reply does not prove failure; the durable decision arrives on replay.
        setError('card.errorTransport')
      } finally {
        setPending(undefined)
      }
    })()
  }, [act])
  return { pending, error, run }
}
