/**
 * The V6 portal visual language applied through the official theme-token
 * interface.
 *
 * `ctx.theme.overrideTokens(source, tokens)` writes each token into
 * `document.body`'s inline custom properties, so the values here restyle every
 * official surface that reads `--dsw-*` (canvas, sidebar column, borders,
 * corner radii) without touching any component internals. Token names are
 * unvalidated and colours are unchecked, which is what lets the sidebar fill
 * carry a gradient.
 *
 * Only a light palette is defined: the reference prototype has no dark variant,
 * so both `light` and `dark` carry the same value and the portal keeps its
 * light appearance. Tokens that must stay light-on-dark *only inside the
 * sidebar* are redefined by subtree scope in `nanxiaoning-v6.css` instead, so
 * white-on-white text never leaks into the rest of the GUI.
 *
 * This module is deliberately independent of the sidebar column: a later task
 * may take over the official `sidebar` slot, and this token layer carries over
 * unchanged.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell/client
 */

/** {@link V6_TOKEN_SOURCE} name; also the override layer identity. */
export const V6_TOKEN_SOURCE = 'nanxiaoning-v6'

/** The reference prototype's indigo sidebar gradient. */
export const V6_SIDEBAR_FILL = 'linear-gradient(180deg, #3d52ec 0%, #3e64f2 47%, #3f85fc 100%)'

/** One token's value per colour scheme, as the theme service expects. */
export interface V6TokenModes {
  /** Value applied while the light scheme is active. */
  readonly light: string
  /** Value applied while the dark scheme is active. */
  readonly dark: string
}

/** Token overrides keyed by CSS custom-property name. */
export type V6TokenOverrides = Readonly<Record<string, V6TokenModes>>

/**
 * Build one token's light and dark values.
 * @param value - the V6 value, used for both schemes.
 * @returns the token modes.
 */
function both(value: string): V6TokenModes {
  return { light: value, dark: value }
}

/**
 * The V6 palette expressed as official `--dsw-*` overrides.
 *
 * Values follow the approved reference: canvas `#f4f7fc`, white panels,
 * `#e8eef6` hairlines, `#3478ff` accents, and 7px control corners.
 */
export const V6_TOKENS: V6TokenOverrides = {
  // Canvas behind panels and the conversation area.
  '--dsw-alias-bg-base': both('#f4f7fc'),
  // The sidebar column itself: a gradient, which the token interface accepts.
  '--dsw-specific-sidebar-fill': both(V6_SIDEBAR_FILL),
  // Hairlines: panel borders, dividers, row separators.
  '--dsw-alias-border-l1': both('#edf1f6'),
  '--dsw-alias-border-l2': both('#e8eef6'),
  '--dsw-alias-border-l3': both('#e8eef6'),
  // Brand accent used by focus/tab highlights.
  '--dsw-alias-brand-primary': both('#3478ff'),
  // Control corners: the reference uses 7px for buttons, inputs and menu rows.
  '--dsw-radius-sm': both('7px'),
  '--dsw-radius-md': both('7px'),
}

/** The theme service subset this skin consumes. */
export interface ThemeTokenFace {
  /**
   * Replace this source's token layer.
   * @param source - layer identity; a repeat call replaces the previous layer.
   * @param tokens - token name to light/dark modes.
   * @returns the disposer removing this layer.
   */
  overrideTokens(source: string, tokens: V6TokenOverrides): () => void
}

/** Structural view of `ctx.get` without importing the official service map. */
interface ServiceLookup {
  get(name: string, strict?: boolean): unknown
}

/**
 * Read the official theme service without requiring it, so a non-web host
 * still activates the shell (styles simply stay official).
 * @param ctx - client root context.
 * @returns the theme face, or undefined when the service is absent.
 */
export function readThemeFace(ctx: unknown): ThemeTokenFace | undefined {
  const lookup = ctx as Partial<ServiceLookup>
  if (typeof lookup.get !== 'function') return undefined
  let candidate: unknown
  try {
    candidate = lookup.get('theme', false)
  } catch {
    return undefined
  }
  if (typeof candidate !== 'object' || candidate === null) return undefined
  const override = (candidate as Partial<ThemeTokenFace>).overrideTokens
  return typeof override === 'function' ? (candidate as ThemeTokenFace) : undefined
}
