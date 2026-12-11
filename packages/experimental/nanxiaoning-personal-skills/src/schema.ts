/**
 * Module augmentation for the personal skill error codes (F3).
 *
 * Each Host package declares the same codes by augmenting
 * `RemoteErrorDetailsMap` with {@link PortalErrorDetails}.
 *
 * @module @nanxiaoning/dsh-personal-skills/schema
 */

import type { Permission, PortalErrorDetails } from '@nanxiaoning/dsh-portal-contract/types'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap extends Pick<PortalErrorDetails,
    | 'personal-skills/not-found'
    | 'personal-skills/duplicate-name'
    | 'personal-skills/readonly-source'
    | 'personal-skills/version-conflict'
    | 'personal-skills/invalid-input'
    | 'auth/forbidden'
  > {}
}

export type { Permission }
