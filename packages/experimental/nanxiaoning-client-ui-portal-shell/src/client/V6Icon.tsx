/**
 * The reference prototype's stroke icons, drawn at the current text colour.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell/client
 */

import type { ReactNode } from 'react'
import { V6_ICON_PATHS } from './icons.ts'
import type { V6IconName } from './icons.ts'
import css from './Portal.module.css'

/** Props of {@link V6Icon}. */
export interface V6IconProps {
  /** Icon to draw. */
  readonly name: V6IconName
}

/**
 * Draw one prototype icon.
 * @param props - icon name.
 * @returns the icon element.
 */
export function V6Icon({ name }: V6IconProps): ReactNode {
  return <svg className={css.ico} viewBox="0 0 24 24" aria-hidden="true"><path d={V6_ICON_PATHS[name]} /></svg>
}
