/**
 * Copy for the personal workspace page (`portal.personal` namespace).
 *
 * The page registers these dictionaries in `apply`; tests use `zh` directly.
 *
 * @module @nanxiaoning/dsh-client-ui-personal-workspace/client
 */

/** Locale namespace of the personal workspace page. */
export const PERSONAL_LOCALE_NAMESPACE = 'portal.personal'

/** Chinese dictionary; the source of the key union. */
export const zh = {
  nav: '个人空间',
  title: '个人空间',
  subtitle: '工作区文件与技能目录',
  sessionLabel: '会话',
  noSession: '请先在助手中创建会话',
  filesTab: '工作区文件',
  skillsTab: '技能目录',
  filesHeading: '工作区文件',
  skillsHeading: '技能目录',
  emptyFiles: '当前工作区没有文件',
  loading: '加载中…',
  listTruncated: '（列表已截断）',
  typeDirectory: '目录',
  typeFile: '文件',
  typeOther: '其他',
  unknownSize: '-',
  selectFileHint: '选择左侧文件查看预览',
  previewHeading: '预览',
  register: '登记到个人空间',
  registeredHeading: '已登记文件',
  registeredEmpty: '尚未登记文件',
  registeredLimit: '最多登记 50 条',
  remove: '移除',
  truncatedNote: '仅显示前 200 行',
  metadataNote: '仅登记元数据，P0 不解析该格式',
  tooLargeNote: '文件超过 256KB，仅登记元数据',
  notTextNote: '内容不是文本，仅登记元数据，P0 不解析该格式',
  statHeading: '元数据',
  nameLabel: '名称',
  sizeLabel: '大小',
  pathLabel: '路径',
  kindLabel: '类型',
  skillsEmpty: '当前会话没有可用技能',
  skillsFailed: '技能目录读取失败',
  sourceLabel: '来源',
  descriptionLabel: '描述',
  whenToUseLabel: '使用时机',
  modelVisible: '模型可见',
  userOnly: '仅人工调用',
  detailHint: '选择左侧技能查看详情',
  builtinSource: '内置',
  principalLabel: '当前用户',
} as const

/** Every key defined by the namespace's dictionary. */
export type PersonalLocaleKey = keyof typeof zh

/** English dictionary, complete against the Chinese key union. */
export const en: Record<PersonalLocaleKey, string> = {
  nav: 'Personal Space',
  title: 'Personal Space',
  subtitle: 'Workspace files and skill catalog',
  sessionLabel: 'Session',
  noSession: 'Create a session in the assistant first',
  filesTab: 'Workspace files',
  skillsTab: 'Skill catalog',
  filesHeading: 'Workspace files',
  skillsHeading: 'Skill catalog',
  emptyFiles: 'This workspace has no files',
  loading: 'Loading…',
  listTruncated: ' (list truncated)',
  typeDirectory: 'Directory',
  typeFile: 'File',
  typeOther: 'Other',
  unknownSize: '-',
  selectFileHint: 'Select a file on the left to preview it',
  previewHeading: 'Preview',
  register: 'Register to personal space',
  registeredHeading: 'Registered files',
  registeredEmpty: 'No files registered yet',
  registeredLimit: 'Up to 50 entries',
  remove: 'Remove',
  truncatedNote: 'Showing the first 200 lines only',
  metadataNote: 'Metadata registered only; this format is not parsed in P0',
  tooLargeNote: 'Larger than 256KB; metadata registered only',
  notTextNote: 'Not text content; metadata registered only, this format is not parsed in P0',
  statHeading: 'Metadata',
  nameLabel: 'Name',
  sizeLabel: 'Size',
  pathLabel: 'Path',
  kindLabel: 'Kind',
  skillsEmpty: 'No skills are available for this session',
  skillsFailed: 'Failed to load the skill catalog',
  sourceLabel: 'Source',
  descriptionLabel: 'Description',
  whenToUseLabel: 'When to use',
  modelVisible: 'Model-visible',
  userOnly: 'Human-only',
  detailHint: 'Select a skill on the left to see its details',
  builtinSource: 'Built-in',
  principalLabel: 'Signed in as',
}

/** Translate function bound to the personal namespace. */
export type PersonalTranslate = (key: PersonalLocaleKey, params?: Record<string, unknown>) => string
