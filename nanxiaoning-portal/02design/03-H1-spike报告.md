# H1 spike 报告：P0 契约的关键接缝验证

- 日期：2026-12-02
- 基线：dsh `0.2.3-alpha.3`，提交 `841f76d3c5`
- 输入：`02-插件接口契约.md`
- 任务清单与实时状态：`04-P0任务清单与状态.md`
- Spike 代码：`packages/experimental/nanxiaoning-h1/tests/h1.host.spec.ts`
- 复现命令：

```bash
pnpm vitest run packages/experimental/nanxiaoning-h1/tests/h1.host.spec.ts
```

结果：**4/4 通过**（Host Remote + Gateway 策略 2 项、ActionCard 1 项、MCP 包装 1 项）。

## 结论速览

| # | 待验证能力 | 结论 | 对契约的动作 |
|---|---|---|---|
| 1 | Client 插件注册顶层页面、侧栏菜单、深链 | **PASS** | 保留 §4.3 方案 |
| 2 | Host 插件新增 Typert Remote | **PASS**（运行时）；构建接线待脚手架验证 | 补 §1.1 打包要求 |
| 3 | `action-cards` 注册新 kind | **PASS** | 保留 §6.1 四类卡片 |
| 4 | Gateway 统一鉴权 seam | **seam 存在且可用，但 P0 不切换架构** | 保留方法级 token；P1 再评估 Peer + policy |
| 5 | 包装 `ctx.mcpManager` | **PASS** | 保留 §9.1 委托方案 |
| 6 | 官方 Skill 管理页 | **FAIL（部分）**：无管理页、无启停 API | §10.1 降级为只读技能目录 |

总体判定：**Go（有条件）**。没有阻塞 P0 的接缝；条件见文末。

---

## 1. Client 顶层页面 / 侧栏 / 深链

**结论：PASS。**

证据：

- 官方 `ui-schedule` 以“`main` keyed + `sidebar.panellist` list”组合注册独立页面：
  - `packages/client/ui-schedule/src/client/index.ts:223-245`：`ctx.slots.register({ name: 'main', key: 'schedules', ... }, TaskManagerPage)`
  - 同文件 `:246-252`：`ctx.slots.register({ name: 'sidebar.panellist', id: 'schedules', order: 10, label }, TaskManagerIcon)`
- 点击侧栏条目进入面板：`packages/client/ui-sidebar/src/client/index.ts:83` 将 `selectPanel` 直接转发到 `ctx.layout.selectPanel(id)`。
- `selectPanel` 对未注册面板显式抛错，避免静默失败：`packages/client/ui-layout/src/client/service.ts:72-77`。
- 官方测试已覆盖第三方注册 `sidebar.panellist`：`packages/client/ui-sidebar/tests/apply.client.spec.tsx:162`。

对契约的影响：

- §4.3 的“main + sidebar.panellist + `ctx.layout.selectPanel`”可行，无需自定义 layout 覆盖。
- 深链约束：`MainPanelId` 是品牌字符串，页面 id 在 selection 前必须已注册；`portalNav.open()` 需先确保目标页插件已激活。未知面板会抛错，404/403 必须由门户壳自己拦截，不能依赖 layout。
- 侧栏图标组件接收 `{ size, active }` props（`ui-sidebar` 的 panellist 契约），自研图标需按此签名实现。

未执行项：本次未跑自研 Client 页面的真实 DOM 测试；结论基于官方同模式实现与官方测试。P0 第一批脚手架应补一个 Client 冒烟测试。

---

## 2. Host 新 Remote 命名空间

**结论：PASS（运行时）；构建接线待脚手架验证。**

Spike 内容：

- `SpikeRegistry extends TypertRemoteService`，`super(ctx, 'spikeRegistry')`，`@Remote ping()` 通过 Gateway 调用成功返回 `spike-user:allow`。
- 测试证明新 namespace 可以被 Typert Registry 发现并由 Gateway 解析描述符、校验参数、分派到 Service。

证据：`h1.host.spec.ts` 的 `SpikeRegistry` 与两个 Gateway 用例。

构建侧要求（官方生成器文档明确）：

- `package.json#exports` 必须声明 `./typert`；有 Remote 方法时还要 `./remote`；同时贡献两侧时还要 `./client/typert`（`packages/typert/generator/README.zh.md:32-44`）。
- `files` 必须包含生成的产物；声明缺失、指向错误文件或空 Remote 产物会使构建失败。
- 包需加入 `tsconfig.host.json` / `tsconfig.client.json` 的项目引用，并在 `tsconfig.base.json` 增加路径别名（参考 `agent-preset-registry`：`tsconfig.host.json:675`、`tsconfig.base.json:525`）。

对契约的影响：§1.1 补“Typert 打包清单”。这是 P0 第 0 个任务的验收项；不要在业务插件写完后再补，否则构建期会集中爆错。

未执行项：没有为新包实际运行 Typert 生成器与 `tsc -b`。spike 测试走的是 vitest 的源码解析，不等价于发布构建。脚手架阶段必须补这一步。

---

## 3. ActionCard 新 kind

**结论：PASS。**

Spike 内容：

- 用真实 `action-cards` fixture 注册 `portal_task_plan`，`details` 为 zod schema，含 `approve`/`cancel` 两个写 verb，`act` 返回 `settled`。
- 重复注册同一 action 抛 `already registered`；disposer 后允许下一代重新注册。

证据：

- `packages/interaction/action-cards/src/index.ts:220-251`（`register`，重复 action 在 `:243` 抛错）。
- `:206` 的 `skillProvider()` 是官方公开 API；`creation-recommendations` 已实际使用。
- 测试：`h1.host.spec.ts` 的 “registers a portal kind and refuses a duplicate action”。

对契约的影响：

- §6.1 四类 kind 直接用 `ctx.actionCards.register` + `ctx.skills.registerProvider(ctx.actionCards.skillProvider(...))`，不需要改官方包。
- action 名是全局唯一键，四类统一前缀 `portal_`；P0 不允许租户/环境自定义 action 名。
- Client 侧仍需在 `ui-action-cards` 注册同名 body；Host 注册成功不代表浏览器能渲染，两端 action 名必须由共享契约包常量对齐。

---

## 4. Gateway 鉴权 seam

**结论：seam 存在且已通过测试，但 P0 不切换为 Peer + policy 架构。**

已验证事实：

- Host 方法级访问控制在 Gateway 的 `prepareInvocation` 统一执行：对 non-owner Peer，先校验参数，再解析 resources，然后调用 `ctx.remoteAccess.decide(...)`；拒绝时抛 `remote-access/denied`。owner Peer 直接跳过。见 `packages/api/gateway/src/index.ts:781-799`。
- 策略注册与决策：`packages/api/remote-access/src/index.ts:153`（`registerPolicy`）、`:199`（`decide`）。
- Spike 测试证明：clerk Peer 被拒且 details 为 `{ action: 'spikeRegistry/ping', reason: 'no-allow' }`；it Peer 放行；owner Peer 不询问策略（`asked === 0`）。
- 浏览器身份可来自 `connection.authentication.register({ authenticate })`，每个 HTTP 请求都会重新认证；官方 token 插件即此模式：`packages/host/authentication-token/src/index.ts:35-42`。WebSocket/升级连接的 Peer 在握手时固定；API 连接由 `:62-79` 的 Connect 路由铸造。

**为什么 P0 不切换：**

| 成本项 | 事实 | 影响 |
|---|---|---|
| 无通配 action | `RemoteAccessRole.actions` 是显式 `<namespace>/<method>` 列表（`remote-access/src/types.ts:29-36`） | 改成非 owner Peer 后，官方全部 Remote 命名空间都要逐一编目授权，否则官方 UI 直接不可用 |
| 官方命名空间动态增长 | 插件可新增 Remote；没有集中清单 | P0 维护成本高，升级 dsh 时容易漏项 |
| 登录需要写 Cookie | Remote 方法内拿不到响应头；官方在 WebRoute 里写 `Set-Cookie`（`authentication-token/src/browser-auth.ts:346`、`:404`） | 要么新增独立登录 HTTP 路由，要么保留 token 参数 |
| 连接重认证 | cookie 变化后，已建立的长连接仍持旧 Peer | 登录/登出需要重连 carrier，增加客户端状态机复杂度 |

因此 P0 保留契约现有模型：**浏览器仍以官方 owner 传输运行，自研 Host 方法用 `token` 参数做用户级校验**。这条路径的代价是 §15 第 1 条风险继续存在（已登录用户可绕过门户直接调官方 API），但避免了 P1 级别的网关编目工程。

**P1 推荐路径：**

1. 企业认证插件注册 `connection.authentication`，为已登录用户铸造 `kind: 'portal-user'` 的 non-owner Peer；未登录请求铸造仅允许 `enterpriseAuth/login` 的 guest Peer。
2. 用脚本从 Typert Registry 导出官方 `namespace/method` 清单，生成“官方能力角色”（如 `official.read`、`official.write`），随 dsh 升级重新生成。
3. 登录/登出改用同源 WebRoute 写 HttpOnly Cookie；客户端在登录后重建 Remote carrier。
4. 保留方法内 `auth.assert` 作为第二道防线，不删除。

监测点：若后续 dsh 提供通配 action 或“按命名空间授予”的能力，P1 成本会显著下降，应重新评估。

---

## 5. MCP Manager 包装

**结论：PASS。**

Spike 内容：`SpikeGovernance` 持有每个记录对应的 `register()` disposer，`create` 注册、`remove` 释放；`list`/`probe`/`watch` 均可通过公开面委托。真实接口：

- `register(name, entry): () => void`：`packages/mcp/mcp-manager/src/index.ts:185`
- `list()`：`:163`
- `watch(signal)`：`:211`
- `probe(name, options)`：`:295`

对契约的影响：

- §9.1 的治理插件应把“领域记录”与“manager 注册”做成一一对应；删除记录、停用记录、插件卸载都必须调用 disposer。
- `register` 名称冲突会抛错；治理层应以 `McpServerId` 或带前缀的稳定名称注册，不能直接用用户可编辑的显示名。
- `watch` 是长生命周期流，必须在 `ctx.effect` 中绑定 AbortSignal 并在卸载时释放。
- P0 不重写 MCP 协议；治理插件只做注册、状态、探测、启停和密钥脱敏。

未执行项：spike 用 fake manager 验证委托语义，未接真实 stdio/HTTP transport。真实注册在官方 `mcp-manager` 测试中已覆盖（`packages/mcp/mcp-manager/tests/manager.spec.ts`）。

---

## 6. 官方 Skill 管理页

**结论：FAIL（部分）。**

事实：

- `ctx.skills` 只提供 `registerProvider`、`list`、`get`：`packages/skill/skill/src/index.ts:393`、`:473`、`:503`；**没有 per-skill 启停 API**。
- `ui-skill` 只注册两个槽位：`tool.call.toolview`（工具调用行）与 `conversation.user.text.node`（用户输入里的 slash 引用），没有设置页或管理页：`packages/client/ui-skill/src/client/index.ts:89`、`:235`。
- 技能来源由 bundle/配置装载；要停用只能改配置或卸载对应 provider，不能在运行时对官方 provider 做单条过滤。

对契约的影响：

- §10.1 `admin-skills` 改为**只读技能目录**：列表、详情、来源（包名/provider）、是否被当前 profile 装载。
- 删除 P0 的“启停”承诺与对应按钮；权限点 `skill.manage` 改为 `skill.read`，矩阵同步。
- 若业务坚持启停，P1 方案是自研一个聚合 provider，把官方技能投影进来并加一层本地启停表；工作量和风险都显著高于 P0 价值。

---

## 契约修订清单

本次已按上述结论修订 `02-插件接口契约.md`：

1. §1.1 补 Typert `exports` / `files` / tsconfig 项目引用要求。
2. §1.2 明确 P0 继续使用 `token` 参数；补充 Gateway seam 的既有能力与 P1 路径。
3. §1.4 改为“P0 方法级校验 + P1 Peer/policy”两段式，并说明为何 P0 不切换。
4. §3.3 / §3.4 补登录不设 Cookie、官方 UI 仍为 owner Peer 的边界。
5. §2.3 / §10.1 / §13：`skill.manage` → `skill.read`，技能页只读。
6. §15 更新第 1、2 条边界与 H1 对应表，写明 spike 结果。
7. §16.1 增加 Gateway policy 的 P1 测试项（暂不进入 P0 门禁）。

## Go / No-Go

**Go（有条件）。**

- C1：P0 第 0 个任务先脚手架一个空 Host+Client 包，跑通 Typert 生成与 `tsc -b`，再写业务插件。
- C2：技能页按只读目录交付；启停移出 P0 范围。
- C3：鉴权按 P0 token 模型实现，每个写方法保留 `auth.assert` 与拒绝用例；Gateway Peer/policy 记为 P1 专项。
- C4：MCP 注册名与 disposer 在治理层集中管理，禁止散落。
- C5：ActionCard 四类 action 名与 Client body 名由共享契约包常量统一。

## 本次未覆盖

- 自研 Client 页面的真实 DOM/路由测试（仅源码与官方测试佐证）。
- 新包 Typert 生成器与发布构建。
- 真实 MCP transport 与密钥注入。
- 多用户并发、长连接、浏览器刷新后的会话恢复。
