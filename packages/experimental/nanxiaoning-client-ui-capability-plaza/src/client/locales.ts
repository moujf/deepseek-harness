/**
 * Dictionaries for the capability plaza pages.
 *
 * Every user-visible string on the two pages comes from here; the pages take a
 * namespace-bound translate function and never inline text. Values are plain
 * strings because the locale service's `LocaleDict` accepts only strings —
 * counts and names are composed in the page with a small template helper.
 *
 * @module @nanxiaoning/dsh-client-ui-capability-plaza/client
 */

/** Locale namespace owned by this package. */
export const CAPABILITY_LOCALE_NAMESPACE = 'capability-plaza'

/** Chinese dictionary (the default face). */
export const zh = {
  navCapabilities: '能力广场',
  navMycaps: '我的能力',

  pageCapabilitiesTitle: '能力广场',
  pageCapabilitiesSubtitle: '公共业务能力集中管理，个人技能本地管理，共享技能审核后安装',
  pageMycapsTitle: '我的能力',
  pageMycapsSubtitle: '仅展示你已订阅的公共业务能力',

  tabAll: '全部能力',
  tabServer: '公共业务',
  tabShared: '共享技能',

  panelServer: '公共业务能力 · 服务端',
  panelShared: '共享技能 · 审核后安装',
  panelInstalled: '已安装的共享技能',

  badgeServer: '服务端',
  badgePost: '岗位授权',
  badgeLocal: '本地安装',
  badgeDisabled: '已停用',

  actionSubscribe: '订阅',
  actionUnsubscribe: '取消订阅',
  actionUse: '使用',
  actionInstall: '安装到本地',
  actionInstalled: '已安装',
  actionDiscover: '发现能力 ›',
  actionMine: '我的能力 ›',

  emptyNoSubscription: '暂无订阅',
  emptyNoCapability: '当前岗位暂无可用的公共业务能力',
  emptyNoShared: '暂无可安装的共享技能',
  emptyNoInstalled: '尚未安装共享技能',

  searchPlaceholder: '搜索能力名称或描述',
  countCapabilities: '共 {n} 项能力',
  countShared: '共 {n} 项共享技能',

  loading: '正在加载…',
  useAccepted: '已受理，任务编号 {taskId}',
  subscribedNotice: '已订阅',
  unsubscribedNotice: '已取消订阅',
  installedNotice: '已安装「{name}」',
  alreadyInstalled: '该技能已安装',

  errorUnauthorized: '登录状态已失效，请重新登录',
  errorForbidden: '当前账号无权执行该操作',
  errorTransport: '无法连接服务端，请检查网络或服务地址',
  retry: '重试',
}

/** English dictionary, same keys as {@link zh}. */
export const en: typeof zh = {
  navCapabilities: 'Capability plaza',
  navMycaps: 'My capabilities',

  pageCapabilitiesTitle: 'Capability plaza',
  pageCapabilitiesSubtitle: 'Business capabilities run on the server, personal skills stay local, shared skills install after review',
  pageMycapsTitle: 'My capabilities',
  pageMycapsSubtitle: 'Only the business capabilities you subscribed to',

  tabAll: 'All',
  tabServer: 'Business',
  tabShared: 'Shared skills',

  panelServer: 'Business capabilities · server',
  panelShared: 'Shared skills · install after review',
  panelInstalled: 'Installed shared skills',

  badgeServer: 'Server',
  badgePost: 'Post-authorised',
  badgeLocal: 'Local install',
  badgeDisabled: 'Disabled',

  actionSubscribe: 'Subscribe',
  actionUnsubscribe: 'Unsubscribe',
  actionUse: 'Use',
  actionInstall: 'Install locally',
  actionInstalled: 'Installed',
  actionDiscover: 'Discover ›',
  actionMine: 'My capabilities ›',

  emptyNoSubscription: 'No subscriptions yet',
  emptyNoCapability: 'No business capabilities are available for your post',
  emptyNoShared: 'No shared skills to install',
  emptyNoInstalled: 'No shared skill installed yet',

  searchPlaceholder: 'Search capability name or description',
  countCapabilities: '{n} capabilities',
  countShared: '{n} shared skills',

  loading: 'Loading…',
  useAccepted: 'Accepted, task {taskId}',
  subscribedNotice: 'Subscribed',
  unsubscribedNotice: 'Unsubscribed',
  installedNotice: 'Installed "{name}"',
  alreadyInstalled: 'This skill is already installed',

  errorUnauthorized: 'Your session expired; sign in again',
  errorForbidden: 'Your account may not perform this action',
  errorTransport: 'Cannot reach the server; check the network or the server address',
  retry: 'Retry',
}

/** Keys of the Chinese dictionary. */
export type CapabilityLocaleKey = keyof typeof zh

/** Translate function bound to {@link CAPABILITY_LOCALE_NAMESPACE}. */
export type CapabilityTranslate = (key: CapabilityLocaleKey) => string

/**
 * Fill `{name}` placeholders in one dictionary string.
 * @param template - dictionary string containing `{key}` slots.
 * @param values - replacement values keyed by slot name.
 * @returns the filled string.
 */
export function fill(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole)
}
