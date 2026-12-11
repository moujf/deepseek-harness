# dsh 更新报告：v0.1.1-rc.1 / v0.1.1-rc.2

> 生成：2026-08-26 ｜ 本地基线：dsh-v0.1.0-rc.8（master=141eb6fe）
> 数据来源：GitHub Releases 页面 + 本地 `git diff dsh-v0.1.0-rc.8..dsh-v0.1.1-rc.2`（fetch 自 origin，207 commits 全量核对）+ npm dist-tags 抽查

## ① 版本概况

| 项 | 值 |
|---|---|
| 新版本 | v0.1.1-rc.1（8-21 07:12，528c682）、v0.1.1-rc.2（8-21 12:35，b150a55，release PR #2908） |
| 版本线 | 0.1.0-rc.x → **0.1.1-rc.x**（minor 升位，跳过 rc.9） |
| 提交量 | rc.8→rc.2 共 **207 commits**（两点=三点比较，merge-base 即 rc.8）；rc.1→rc.2 增量 35 commits |
| 时间跨度 | 作者日期 8-10 ~ 8-21（**约 11 天积累**，非两天的量；rc.8 发版未清空 master，0.1.1 批次含回溯积压） |
| 变更规模 | 2416 files / 20 contributors |
| 当前状态 | origin/master == rc.2，**8-21 后 5 天无新提交**（此前节奏 1-2 天/版，首次出现长静默） |
| 社区 | star 195k（一周 +7k）、fork 22.1k |

节奏解读：rc.8（8-19）→ 0.1.1-rc.1（8-21 早）→ rc.2（8-21 午）同日双发后进入静默。0.1.1 主线是**多模态图像管线 + 凭据/授权平面**两条大工程的集中落地。

## ② 改了什么

### 新增功能
- **多模态视觉模型**：DeepSeek 适配器新增 `DeepSeek-V4-Flash-Vision-Exp`（默认目录标记 image-capable）
- **统一图像请求管线**（`2026-08-20-unified-image-request-pipeline` 笔记，取代 rc.8 的 3 篇分散笔记）：
  - 准入：每消息 ≤20 图 / ≤200MiB；每源 ≤20MiB、64M 像素、8192px/边
  - 归一化：EXIF 方向、去元数据、8-bit sRGB/sRGBA、长边 ≤2048px、≤4MiB；低色复杂度分类 → PNG 调色板/WebP/JPEG 候选链
  - 按路由确定性请求版本：V4-Flash-Vision 64 万像素 / 1MiB；low detail 512×512
  - 请求卸载：oldest-first 确定性前缀移除（DeepSeek 128MiB/600 图，64MiB 与 20 图量子）
- **DeepSeek Files API**：优先 `file_id` 传输（OpenAI 兼容 Files API），7 天默认过期，按 endpoint+key-scope+variantId 索引（不存 API key），配额满自动清理最旧 `dsh-` 文件重试；**失败有界 inline 回退**（20MiB 水位/10MiB 量子，`filesApiTimeoutMs` 默认 1 分钟，与流空闲超时解耦）——rc.2 头条
- **凭据/授权平面**（本次最大新工程，+3007 行）：
  - `dsh-credentials` 增设 `CredentialKey`（`<插件scope>/<id>`）第二键空间，与 `CredentialRef`（环境变量名）并存
  - 新包 **`@deepseek-ai/dsh-authorization`**：插件自注册 OAuth 登录流，"拥有对话、不拥有协议"；拒绝复用 `ctx.userQuestions`（生命周期不同）
  - pi-ai 三重翻译（credentialStoreFrom / authContextFrom / registerPiAiFlows）；**openai-codex 回归目录**（此前因 OAuth 不可用被扣留）；38 个 provider 带登录入口
- `ask_user_question` 回答支持多行输入、自动换行、`Shift+Enter`

### 问题修复
- **Bubblewrap 沙箱逃逸**（安全）：受限进程可经 `/proc/<pid>/root` 突破只读绑定 → 所有 bwrap profile 改 `--unshare-pid` 私有 PID ns + 配套 `/proc`；探测失败回退 Landlock（`2026-08-06-bwrap-private-pid-namespace`）
- `@` 引用前增删改文本的布局问题；turn 错误在同 turn 重试历史中留存；WebP alpha 遗漏；缓存命中率 99.x% 精度显示

### 体验优化
- Markdown 宽表格自适应视图；子代理会话标题 lineage 切换（`SubagentCatalogAction`→`SubagentHeaderLineage` 组件重做）；投影计时类型化重构

### SDK
- 本两版无 SDK 条目（rc.8 的 Python SDK 覆盖之后无更新）

## ③ 对之前的影响（兼容性）

- **`.credentials.yaml` 格式升级**：引入版本号 + 两段结构（refs/records）。启动时自动升级已识别的 pre-release 扁平布局（嵌套进 `refs:`）；**无法识别的扁平形状按名拒绝**并提示手工迁移。本机 DshWeb/dsh-min-embed 无此文件，无影响
- 图片准入限额换新默认值（20MiB/源等），rc.8 的 image-dimension-admission-limit / request-image-payload-bound / direct-deepseek-vision-input 三篇笔记作废，并入统一管线笔记——行为口径以新笔记为准
- **投影状态全量 checkpoint**（`persist` opt-in 移除）：缓存行为变化，恢复时 zod 校验、坏状态从日志重建（向后兼容设计）
- **0.1.1 线包元数据已无 `dsh-bash-env` 死包名引用**（rc.2 全包 grep 为空）——rc.8 时代的 peer 解析地雷在 0.1.1 线不存在
- 无 SQLite/会话日志格式类不兼容变更（session 组仅版本号）；rc.8 的 SQLite 不兼容是上一版的事，本版不涉及

## ④ 新设计（`.agents/notes/implemented/` 新增 17 篇）

| 笔记 | 类别 | 要点 |
|---|---|---|
| credential-records-and-authorization-flows | architecture | 三 seam：credentials 双键空间 / authorization 只拥有对话 / llm-pi-ai 持三翻译。"flow owns the write"（resolve 即已提交）；"interaction travels with the request"（谁发起谁对话，headless 供给 decline 交互） |
| unified-image-request-pipeline | feature | 见 ②；durable 历史 only 存归一化引用，inline 字节与 file id 均为瞬态请求投影 |
| session-projection-state-and-client-views | architecture | `SessionProjectionStateMap`（宿主 fold 状态，merge-extensible、schema 校验）与 `SessionProjectionMap`（客户端视图）分离；全单元统一 checkpoint；宿主 `stateOf()` 读取 |
| bwrap-private-pid-namespace | bug-fix | 私有 PID ns；明确"非新 SandboxMode 承诺"，Landlock/Seatbelt 不变 |
| deepseek-files-inline-fallback | bug-fix | Files 优先 + 有界 inline 回退，无进程级熔断状态 |
| multiline-question-answer-field | feature | ask_user_question 多行 |
| high-cache-hit-decimal-display / web-markdown-wide-table-view | feature | UI 精度/宽表 |
| composer-edit-range-from-selection / composer-reference-decoration-keys | bug-fix | 输入框 @ 引用编辑 |
| turn-error-survives-same-turn-retry-history | bug-fix | 重试历史保留错误 |
| explicit-web-index-paths + web-index-injection-table | bug-fix/architecture | web 资源索引显式路径化 |
| localized-bilingual-links / doc-site-raw-markdown-twins / documentation-site-tag-release | process | 文档站双语链接、raw markdown 孪生、按 tag 发版 |
| knip-config-cleanup / session-snapshot-envelope-projection | simplification/testing | 工具链/测试 |

另有 3 篇 rc.8 图片笔记被删除（并入统一管线）。

## ⑤ 对未来计划的影响

- **新 proposed 仅 1 篇**：`2026-08-20-attachment-read-quarantine`——不可读历史附件的隔离（`attachment/quarantine` 事件 + 确定性文本占位 + 验证后 `attachment/recovered` 恢复），直接补统一管线留下的"历史附件 fail-loud"缺口（一处存储故障不再永久打死会话）
- authorization 笔记自述未竟事项（下一步路线）：浏览器 wire contract + Models 页登录控件未落地（flow 目前仅进程内可达）；登录尝试不持久（刷新即弃）；登出无服务端 revoke——**预计后续版本补 web 授权 surface**
- 静默 5 天 + 双工程收尾，下一版（0.1.1-rc.3 或 0.1.1 正式）可能携带授权 web surface 或附件隔离

## ⑥ 跟踪专项结论

**A. 子代理 one-shot / 交互（[[dsh-subagent-oneshot-watch]]）：无变化**
- tool-subagent src 零改动（仅 package.json 版本号 + README 翻译同步）；`subagent-claude-code`/`subagent-codex` npm 仍 0.0.1-rc.1
- 子代理目录唯一代码变更 `subagent/src/projection.ts`：计时投影 zod 类型化重构（配合投影状态分离架构），非 seam 变化
- proposed/ 无 continuable/interactive 产品子代理信号；审批通道无新笔记
- ⚠️ 相邻信号（非子代理）：dsh-authorization 开了"与人类对话获取凭据"的交互通道，但在**主 surface**且明确拒绝复用 user-questions seam——不触及子代理无人值守边界，跟踪时勿误报

**B. 意图识别 = 模型选工具（[[dsh-intent-routing-watch]]）：无变化**
- system-prompt / agent-loop src 零改动；mcp-client 仅 5 行测试微调，无工具过滤/按需装载/tool search
- 无 router/classifier/intent 相关新笔记

**C. 自我改进 / 数据飞轮（[[dsh-self-improvement-watch]]）：无变化**
- recallable compaction 仍 proposed；`dsh-compact-recallable`/`dsh-tool-recall` 仍 404
- feedback 双轨（message/command）仅版本号；session-query、session-telemetry-otel 无实质变更
- 无 training/dataset/export 类新包

**eval/bench 体系**：无变化（packages/ 下仍无 bench/eval 目录）。

## ⑦ 本机影响与已执行动作

**已执行**：
- `git fetch origin --tags`（用户经代理执行）→ 本地已有 dsh-v0.1.1-rc.1/rc.2；master 仍钉 rc.8 未合并（学习仓库，是否快进由用户定）
- npm dist-tags 抽查、diff 全量分析、报告输出（本文件）

**dist-tag / #2763（2026-08-26 经代理 + PAT 读取全部 12 条评论）**：
- `next` dist-tag **并非 0.1.1 新增**（8-18 社区扫描时已存在，指向 0.1.0-rc.7）；0.1.1 线延续该模式，抽查 next 全指 0.1.1-rc.2
- `latest` 仍族内不一致：`dsh` 主包 latest=0.1.1-rc.2（已动），`dsh-web`/`dsh-agent-spine-demo` 仍 0.0.1-rc.1，新包 `dsh-authorization` latest=0.1.1-rc.1
- **#2763 官方（deepseek-ai 成员）至今零回复**——12 条评论全部来自社区（author_association 均 NONE）：zoahdev 全族量化 **160/325 插件受影响**（latest→next 一次性对齐可修 100 个，`verify-2763-fix.mjs` 验证脚本已就绪）、argszero 注册表级复核（"生态最高杠杆的打包 bug"）、moujf（8-19，原帖作者）rc.7 全族钉线三层实测印证（mock 适配器 / GLM 5.3 Anthropic 兼容端点 / MCP filesystem）、xydt-tanshanshan（**8-25，最近**）0.1.0-rc.7 + dsh-crew 复现 `dsh-tool-subagent` latest 同卡 0.0.1-rc.1 且 peer 引死包 `dsh-tasks`，workaround 为 pnpm overrides 钉 `dsh-tool-subagent@0.1.0-rc.6`
- **dsh-min-embed 清理条件修订**：原条件"latest 对齐 0.1.0-rc.x"基本作废——0.1.1 线包内已无 dsh-bash-env 引用，若升级整族切 `^0.1.1-rc.2`（走 next tag 或显式版本），overrides 届时实测可否移除；不升级则维持现状

**已升级（2026-08-26 执行）**：DshWeb 服务升到 0.1.1-rc.2——全局 `npm i -g @deepseek-ai/dsh@0.1.1-rc.2` + profile `subagent-claude-code` 切 0.1.1-rc.2，`pnpm install` 无冲突；browse/auto picker patch 验证仍生效，服务重启后 3080 HTTP 200、日志无新错。备份在 `C:\98ds\dsh-service\backup-20260826-rc8\`，回退 = 装回 `@deepseek-ai/dsh@0.1.0-rc.8` + 还原备份四件套 + `pnpm install` + 重启服务。dsh-min-embed 仍钉 ^0.1.0-rc.x（未动）。
