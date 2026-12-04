/**
 * Model-facing skill for the four portal action cards.
 *
 * The body is inlined so the package has no extra asset to resolve. It tells
 * the model which `action` value to write, which `details` fields each kind
 * requires, and when offering a card is appropriate.
 *
 * @module @nanxiaoning/dsh-portal-task-cards
 */

import type {
  PortalSkillCandidate, PortalSkillDefinition, PortalSkillLookupOptions,
} from './contract.ts'
import {
  PORTAL_EXPORT_CONFIRM, PORTAL_RECEIPT, PORTAL_RESULT_CONFIRM, PORTAL_TASK_PLAN,
} from './cards.ts'

/** Skill name used by the catalog and by loaders. */
export const PORTAL_CARD_SKILL_NAME = 'portal-task-cards'

/** Routing description shown to discovery consumers. */
export const PORTAL_CARD_SKILL_DESCRIPTION = '需要用户确认计划、成果、导出或回执时提供 action card'

/** One-line guidance on when the model should load the skill. */
export const PORTAL_CARD_SKILL_WHEN_TO_USE = '当任务需要用户先确认执行计划、确认成果、确认跨端导出，或任务结束后回报执结果时使用'

/** The skill's instruction body. */
export const PORTAL_CARD_SKILL_CONTENT = `# 南小宁任务卡

在回答末尾用 \`action-card\` 代码块提供一张卡，让用户确认任务，而不是只发送文本。卡片的 JSON 必须包含：

\`\`\`json
{
  "action": "<下列 action 之一>",
  "title": "<卡片标题>",
  "brief": "<一句话说明这张卡要用户做什么>",
  "details": { }
}
\`\`\`

## ${PORTAL_TASK_PLAN}
用户需要确认一项多步骤任务的执行计划时使用。
details：
- \`title\`：计划标题，必填。
- \`summary\`：补充说明，可选。
- \`steps\`：步骤数组，必填；每项含 \`id\`、\`label\`，可选 \`detail\` 与 \`status\`（pending | running | done | failed）。
- \`environment\`：可选，含 \`kind\`（local | cloud | edge）与 \`label\`。

用户选择 approve 后进入 approved，选择 cancel 后进入 cancelled。

## ${PORTAL_RESULT_CONFIRM}
任务已产出成果、需要用户接受或退回时使用。
details：
- \`title\`：必填。
- \`summary\`：必填。
- \`taskId\`：可选。
- \`artifacts\`：成果数组，必填；每项含 \`name\`、\`kind\`（document | table | chart | file），可选 \`ref\`。

用户选择 accept 后进入 accepted，选择 reject 后进入 rejected。

## ${PORTAL_EXPORT_CONFIRM}
需要把成果导出到边缘端或云端、请用户确认时使用。
details：
- \`targets\`：必填，取值 edge / cloud 的数组。
- \`summary\`：必填。
- \`metrics\`：可选，指标名到数值的映射。

用户选择 export 后进入 exported（P0 只记录意图，不做真实传输），选择 cancel 后进入 cancelled。

## ${PORTAL_RECEIPT}
任务结束后的信息卡，用于回报最终结果；它不驱动新的动作，用户只能 dismiss。
details：
- \`taskId\`：必填。
- \`result\`：必填，succeeded | failed。
- \`summary\`：必填。
- \`completedAt\`：必填，ISO 时间字符串。

## 使用时机
- 只在确实需要用户决定时提供卡片；普通说明不要附带卡片。
- 一章回答最多提供一张卡。
- 用户已明确同意的事情不要重复询问。`

/** The candidate registered with the skills catalog. */
export const portalCardSkillCandidate: PortalSkillCandidate = {
  name: PORTAL_CARD_SKILL_NAME,
  description: PORTAL_CARD_SKILL_DESCRIPTION,
  whenToUse: PORTAL_CARD_SKILL_WHEN_TO_USE,
  invocation: { modelInvocable: true, userInvocable: false },
  source: 'custom',
  provider: PORTAL_CARD_SKILL_NAME,
  // Matches the bundled-provider rank used by shipped skill packages.
  rank: 600,
  locator: { name: PORTAL_CARD_SKILL_NAME },
}

/**
 * Load the inline skill body.
 * @param candidate - the winning catalog candidate.
 * @returns the complete skill definition.
 */
export function loadPortalCardSkill(
  candidate: PortalSkillCandidate,
  _options?: PortalSkillLookupOptions,
): Promise<PortalSkillDefinition> {
  return Promise.resolve({
    name: candidate.name,
    description: candidate.description,
    ...candidate.whenToUse === undefined ? {} : { whenToUse: candidate.whenToUse },
    invocation: candidate.invocation,
    source: candidate.source,
    provider: candidate.provider,
    content: PORTAL_CARD_SKILL_CONTENT,
  })
}
