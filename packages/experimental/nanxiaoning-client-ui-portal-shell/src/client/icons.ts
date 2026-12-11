/**
 * The reference prototype's 24-viewBox icon set, kept as data so pages and the
 * sidebar can name an icon without importing React.
 *
 * @module @nanxiaoning/dsh-client-ui-portal-shell/client
 */

/** Path data of every icon the portal skeleton draws, keyed by name. */
export const V6_ICON_PATHS = {
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  bot: 'M5 7h14v12H5z M12 3v4 M8 11h1 M15 11h1 M9 15h6 M2 10v6 M22 10v6',
  chat: 'M4 4h16v12H9l-5 4z M8 8h8 M8 12h5',
  flow: 'M4 4h6v6H4z M14 14h6v6h-6z M10 7h7v7 M7 10v7h7',
  data: 'M4 6c0-4 16-4 16 0s-16 4-16 0 M4 6v12c0 4 16 4 16 0V6 M4 12c0 4 16 4 16 0',
  model: 'M9 4a4 4 0 0 0-5 6 4 4 0 0 0 0 7 4 4 0 0 0 7 3V4z M15 4a4 4 0 0 1 5 6 4 4 0 0 1 0 7 4 4 0 0 1-7 3V4z M7 9l4 3 M17 9l-4 3',
  link: 'M9 15l6-6 M7 13l-2 2a3 3 0 0 0 4 4l3-3 M12 8l3-3a3 3 0 0 1 4 4l-2 2',
  file: 'M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6 M9 16h6',
  search: 'M16 16l5 5 M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14',
  share: 'M7 12l10-6 M7 12l10 6 M5 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4 M18 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4 M18 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
  shield: 'M12 3l8 3v6c0 5-8 9-8 9s-8-4-8-9V6z M8 12l3 3 5-6',
  chart: 'M4 3v17h17 M8 16v-5 M13 16V7 M18 16V4',
  settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z',
  bell: 'M6 17h12l-2-3V8a4 4 0 0 0-8 0v6z M10 20h4',
  back: 'M9 5l-7 7 7 7 M2 12h19',
  check: 'M4 12l5 5L20 6',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l4 2',
  user: 'M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M4 21v-4c0-5 16-5 16 0v4',
  tool: 'M14 4l3 3 3-3a6 6 0 0 1-7 8L5 20l-3-3 8-8a6 6 0 0 1 4-5',
  book: 'M12 5v16 M3 3l9 2 9-2v16l-9 2-9-2z',
  external: 'M14 3h7v7 M21 3L10 14 M11 5H4v15h15v-7',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
} as const

/** Name of one icon in {@link V6_ICON_PATHS}. */
export type V6IconName = keyof typeof V6_ICON_PATHS

/** Sidebar icon of every portal page the V6 chrome knows, in prototype order. */
export const PORTAL_PAGE_ICONS: Readonly<Record<string, V6IconName>> = {
  home: 'grid',
  work: 'file',
  assistant: 'chat',
  tasks: 'flow',
  personal: 'file',
  'personal-knowledge': 'book',
  'personal-skills': 'flow',
  'personal-memory': 'book',
  'personal-assets': 'grid',
  'personal-runtime': 'settings',
  quick: 'file',
  capabilities: 'bot',
  mycaps: 'bot',
  knowledge: 'book',
  data: 'data',
  employees: 'user',
  'personal-settings': 'settings',
  governance: 'shield',
  edgegov: 'settings',
  manage: 'bot',
}

/**
 * Resolve one page's sidebar icon.
 * @param pageId - portal page id.
 * @returns the page's icon, or the prototype's default.
 */
export function pageIconOf(pageId: string): V6IconName {
  return PORTAL_PAGE_ICONS[pageId] ?? 'grid'
}
