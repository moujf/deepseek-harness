# 交接文档 · 南小宁门户 V6 骨架对齐

- 日期：2026-12-09
- 交接增量：F1 增补「V6 骨架与导航对齐」（侧栅接管、页面内顶栅、home/work/tasks 三页、演示数据）
- 仓库：`C:\98ds\deepseek-harness`（Windows 10 + Git Bash）
- 状态：实现与包级验证完成；剩「重建产物 + 浏览器对照原型验收」；**所有改动均未提交**

## 0. 一句话

让运行中的 dsh 门户（profile `nanxiaoning`，端口 3199）在侧栅、顶栅与 `home`/`work`/`tasks` 三页上对齐静态 V6 原型 `C:\000智能中台\智能体中心\v20261202\dist`；演示数据优先，角色跟登录主体。

## 1. 既定决策（用户已确认，勿擅改）

| 决策 | 结论 |
|---|---|
| 对齐范围 | 先骨架与导航：侧栅 + 顶栅 + 三个演示页 |
| 数据口径 | 演示数据优先，界面标注「示例数据」 |
| 视觉 | 严格对齐 V6 原型（配色、布局、图标、分组） |
| 侧栅接管 | 以 `priority: -1` 遮蔽官方 `sidebar` 单槽（可回退）；遮蔽期间官方 `sidebar.workspaces`（工作区浏览器）与 `sidebar.settings` 不可达，用户已接受 |
| 顶栅位置 | 在页面组件内渲染（`PortalFrame`）；助手页（官方会话面板）不渲染顶栅 |
| 角色来源 | 跟登录主体走 `principal.roles[0]`，不做假下拉 |

## 2. 环境与启动

- 依赖：`pnpm install`（本机已装好；Node v24.22.1，仓库 engines 写的是 `^24.22.3 || >=26.13.1`，勿因告警升级仓库配置）。
- **重建产物（浏览器可见本增量的前提）**：`pnpm run build:artifacts`（企业 Client 包的 `./client` 指向 `lib/client.js`，不重建则浏览器仍是旧 bundle）。
- 启动（推荐）：
  ```powershell
  ./nanxiaoning-portal/start-portal.ps1          # 可选 -Port 3200 / -Patch <overlay.yml>
  ```
  - 依赖**仓库外**的 overlay `C:\tmp\nx-demo-user.yml`（已存在；缺失会直接报错，勿把它拷进仓库）。
  - 演示密码来自环境变量 `NX_PORTAL_DEMO_PASSWORD`，未设置时交互询问。
  - 启动后控制台打印带 token 的本地访问地址；匿名请求 401。
  - 脚本不清理端口：3199 被占用时换 `-Port 3200` 或先停旧进程。
- 纯命令行：`pnpm dsh --profile nanxiaoning --no-open --port 3199`
- 参考原型：`C:\000智能中台\智能体中心\v20261202\dist`（`index.html` / `style.css` / `app.js`）。

## 3. 增量代码地图（`packages/experimental/nanxiaoning-client-ui-portal-shell`）

| 文件 | 职责 |
|---|---|
| `src/index.ts` | Host 惰性入口；声明 volatile `Config` Schema；`Config` 类型 = `PortalShellConfigRefs`（Loader 解析出的是 `{ get() }` 引用，不是裸值） |
| `src/client/index.ts` | 激活：单个 `ctx.effect` 内注册页面/状态页/hash 路由/侧栅遮蔽/V6 token，`ctx.reflect.provide('portalNav', nav)`；teardown 逆序清理 |
| `src/client/nav.ts` | `portalNav` 控制器：注册、权限/角色过滤（`page.roles`）、`open/current/subscribe`、权限变化重建 |
| `src/client/nav-source.ts` | 供 React 的 `useSyncExternalStore` 快照源（**必须缓存快照**：`nav.pages()` 每次返回新数组）；`groupPages` 四分组 |
| `src/client/shell.ts` | 槽位绑定：`bindPortalShell`（brand/footer/panellist/main）、`bindPortalSidebar`（`priority:-1` 遮蔽）、`bindStatusPages`（403/404）、`createPageLabelResolver`、`installHashRouter`（含 deep-link 重试/404 重路由） |
| `src/client/PortalSidebar.tsx` | V6 侧栅：双行品牌、角色卡、4 分组导航、账户卡（注销）、折叠 |
| `src/client/PortalFrame.tsx` | 页面内顶栅 + 内容框：面包屑、状态胶囊、角色信息 |
| `src/client/demo-pages.tsx` | `home`（统计/业务表/助手 hero/任务/个人磁贴）、`work`、`tasks`（环境过滤）、占位页；共享 `useWorkState` |
| `src/client/demo-data.ts` | 五角色演示数据（统计 4、业务对象 3、任务 3）与身份解析 |
| `src/client/tables.tsx` / `ui.tsx` / `icons.ts` / `V6Icon.tsx` / `Portal.module.css` | 表格、通用面板/徽标、图标名与 SVG、V6 样式 |
| `src/client/locales.ts` | `portal.v6` zh/en 字典（界面文案全部走它） |
| `src/client/v6-skin.ts` | V6 token（画布 `#f4f7fc`、侧栏渐变等 8 项）+ `readThemeFace` |
| `src/client/pages.ts` | 骨架页描述（home/work/tasks + 未建页占位），含权限与角色 |
| `tests/`（12 个 spec，102 用例） | `apply.client`（真实 Cordis root ctx 激活/teardown/状态路由）、`shell.client`（绑定与路由）、`chrome.client`（jsdom 渲染）、`nav.*`/`routing.*`/`nav-source.*`/`pages.*`/`demo-data.*`/`components.*`/`icons.*`/`skin.*`、`host.spec`（Host 入口） |

同批的增量外改动：

- `packages/experimental/nanxiaoning-portal-contract/src/pages.ts`：`PortalPageDescriptor` 新增 `roles?: readonly RoleId[]`。
- `packages/experimental/nanxiaoning-bundle-portal/cordis.patch.yml`：门户 shell `defaultPage: home`（原 `assistant`）。
- `packages/experimental/nanxiaoning-client-ui-assistant/src/client/index.ts`：助手页菜单 `order: 0 → 3`（+ 对应 spec）。
- `packages/experimental/nanxiaoning-client-ui-portal-shell/package.json` + `pnpm-lock.yaml`：新增 devDeps `react`/`react-dom`/`@testing-library/react`。
- 旧 spec 6 个（`tests/fakes.ts`、`tests/nav.spec.ts`、`tests/routing.spec.ts`、`tests/shell.spec.ts`、`tests/skin.spec.ts`、`tests/smoke.spec.ts`）已 `git rm`（暂存为 `D `），被 `*.client.*` 套件取代。

## 4. 工作树状态（**未提交，勿清理**）

- 修改（tracked）：见 `git status`；核心为上表文件 + `nanxiaoning-portal/README.md`、`02design/04-P0任务清单与状态.md`。
- 新增（untracked，本增量的全部新文件）：`src/client/{Portal.module.css,PortalFrame.tsx,PortalSidebar.tsx,V6Icon.tsx,demo-data.ts,demo-pages.tsx,icons.ts,locales.ts,nav-source.ts,pages.ts,tables.tsx,ui.tsx}`、整个 `tests/`、`nanxiaoning-portal/start-portal.ps1`、本文件。
- 仓库根还有一批**与本次任务无关**的 untracked：`.zcode/`、`examples/`、`docs/subsystems/feedback-rlhf-analysis*.md`、`dsh-update-0.1.1-rc2.md`、`multi-agent-integration-analysis.md`、`ref-workspace.png` —— 不要提交、不要删除。
- 禁止 `git clean -fd`、`git checkout -- .`、`git reset --hard`：会丢掉整个增量。
- 未获用户明确指示前不要 `git commit`/`git push`。若用户要求提交，建议分两批：① 契约 + portal-shell 包（含 tests 与 lock）；② 助手 order、bundle patch、门户文档；提交前先 `git add`（见 §4.1 暂存区陷阱）。

### 4.1 完整性审计（2026-12-09，防中断留下半截改动）

结论：**没有半截代码文件**；唯一真正的“半截”风险在 git 暂存区，见最后一条。

- git 状态：`git diff --check` 干净；无 unmerged 路径、无 stash、无 `MERGE_HEAD`/rebase 中间态；`pnpm-lock.yaml` diff 恰为本包 importer 的 9 行（`react`/`react-dom`/`@testing-library/react`），与 `package.json` 一致。
- 标记残留：portal-shell 的 `src/`、`tests/` 无 `TODO/FIXME/XXX`，无 `console.log`/`debugger`，无 `.only/.skip/.todo`。
- 悬空引用/孤儿模块：12 个新 client 模块全部有真实导入方；`nav.ts`、`components.tsx`、`routing.ts` 仍被 `client/index.ts`、`shell.ts` 或测试引用，不是废弃残留。
- 文件完整性：所有新增文本文件恰好一个结尾换行；已修改文件的 diff 无 “No newline at end of file”。
- 编译/行为：企业门禁 6/6（含 tsc 与全部企业包测试）；审计时复跑 `vitest run packages/experimental/nanxiaoning-client-ui-portal-shell/tests` = 12 文件 / 102 用例全绿。
- **暂存区陷阱（提交前必看）**：6 个旧 spec 已 `git rm`（暂存为 `D`），新 `tests/` 仍是 untracked。若此刻直接 `git commit`，会得到“删了旧测试、没加新测试”的坏提交；提交时先 `git add packages/experimental/nanxiaoning-client-ui-portal-shell`（或至少 `tests/`）再 commit。
- 以下“部分实现”是**有意保留**，不是中断残留：4 个未建页用占位页（`createPendingPage`）、助手页无顶栅（用户已确认）、assist 生成的任务仅当前页内存（演示口径）、官方 `sidebar.workspaces`/`sidebar.settings` 被遮蔽（已接受代价）、包暂无 README、产物重建与视觉验收未做。

## 5. 已实测验证（2026-12-09，可直接复跑）

```bash
# 包测试（根配置，102/102）
npx vitest run packages/experimental/nanxiaoning-client-ui-portal-shell/tests

# 按文件覆盖率（四条 100%；types.ts/css.d.ts 被门禁忽略）
npx vitest run packages/experimental/nanxiaoning-client-ui-portal-shell/tests \
  --coverage --coverage.include='packages/experimental/nanxiaoning-client-ui-portal-shell/src/**/*.{ts,tsx}'

# 企业门禁 6/6（约束/tsc/Typert/全企业包测试/lint/依赖扫描）
node --import tsx scripts/check-nanxiaoning.ts

# 单包 lint（0 warnings / 0 errors）
node --import tsx scripts/run-oxlint.ts packages/experimental/nanxiaoning-client-ui-portal-shell
```

仓库级两个校验仍红，但**全部命中旧包，本增量 0 处**（既有欠账，不要在本任务里顺手大改）：

- `node --import tsx scripts/verify-client-ui-i18n.ts` → 15 处硬编码，均在 `nanxiaoning-client-ui-personal-workspace`。
- `node --import tsx scripts/verify-no-unknown-casts.ts` → 旧包既有基线（agent-registry / enterprise-auth / personal-workspace / task-cards / tool-catalog / mcp-governance 等）。

## 6. 剩余工作（按顺序）

> 2026-12-09 晚间更新：第 1 步已完成，第 2 步已执行大部分（结果与遗留见 §10）。

1. `pnpm run build:artifacts` → 启动门户 → 浏览器对照原型验收。
2. 视觉验收清单：
   - 侧栅：双行品牌「南小宁 / 经办智能门户」、角色卡、4 分组（核心/个人/公共/管理）与菜单顺序、账户卡（测试用户/注销）、折叠按钮；遮蔽期间官方工作区/设置入口不可见（预期行为）。
   - 顶栅：面包屑、状态胶囊、角色信息；助手页无顶栅。
   - `home`：4 统计卡、业务表（勾选 → 批量协助生成 `AI-*` 任务、已有任务对象跳过）、助手 hero、任务列表、个人磁贴跳转；`work`：统计 + 完整业务表；`tasks`：环境 Tab 过滤与关联业务列。
   - `#/nope` → 404 面板；无权限深链 → 403 面板；明暗主题与窄宽布局。
3. 可选后续（非本增量验收项）：演示任务跨页共享（当前 assist 生成的任务只在当前页内存活）、助手页顶栅、官方 workspace/settings 回挂策略。
4. 仓库规范收尾（若用户要求合入）：按需补包 README/JSDoc；按 `dsh-client-ui-ux` 做设计师/产品评审。

## 7. 坑与约束（务必读）

- **测试命名**：客户端聚合只收 `*.client.spec.ts(x)`；Host 聚合收 `tests/**/*.ts`（排除 `*.client.*`），Host 入口 spec 必须叫 `host.spec.ts`。jsdom 需文件首行 `// @vitest-environment jsdom`。
- **覆盖率**：根配置按文件 100%（v8：从未调用的函数表达式也算未覆盖）。`src/client/index.ts` 的占位回调共享模块级 `noop`；`src/index.ts` 的 Host 入口由 `tests/host.spec.ts` 覆盖。
- **两套 vitest 配置**：包自带 `packages/experimental/nanxiaoning-client-ui-portal-shell/vitest.config.ts`（企业门禁用它跑，无覆盖率门槛）；根 `vitest.config.ts` 也会收同名 tests（覆盖率命令走它）。两者都要保持通过。
- **volatile Config**：schemastery `.volatile()` 解析结果是 `{ get() }` 引用；客户端 `apply` 收 `PortalShellConfigRefs`，Host `Config` 类型同名对齐。
- **侧栅遮蔽**：`ui-slots` 同槽低优先级影换；回退方式 = 去掉 `bindPortalSidebar` 的注册。
- **快照稳定性**：`createPortalNavSource` 只在 nav 订阅回调里重算快照；不要在 `getSnapshot` 里现算。
- **仓库规范**：不新增 `as unknown`；客户端文案走字典/`t`；文件末尾恰好一个换行；不手改 `vendor/`；公共 API 预稳定，改契约要全量消费者同 PR 改；未获指示不 commit。
- **两个既有门禁的红不在本任务范围**（见 §5），别把它们当成回归。

## 8. 续接提示（可直接粘贴给下一个 Agent）

```text
继续南小宁门户 V6 骨架对齐：先读
C:\98ds\deepseek-harness\nanxiaoning-portal\HANDOFF.md、
README.md 与 02design\04-P0任务清单与状态.md（末尾状态流水）。
实现与包级验证已完成（102/102、覆盖率 100%、企业门禁 6/6），
工作树全部未提交、勿 git clean。build:artifacts 已跑通（8/8），
已用 nanxiaoning-portal/start-portal.ps1 在 3199 启动并完成首轮浏览器验收
（详见 §10；demo 密码 demo123）。剩余：403 深链（需非 it 角色账号）、
暗色与 <768px 窄宽实测、视觉细节对照 C:\000智能中台\智能体中心\v20261202\dist 复核。
```

## 9. 相关文档

- `nanxiaoning-portal/README.md` — 项目总览与当前状态
- `nanxiaoning-portal/02design/04-P0任务清单与状态.md` — 任务清单与最新状态流水
- `nanxiaoning-portal/02design/02-插件接口契约.md` — 插件契约（§4 门户壳）
- `nanxiaoning-portal/01plan/` — 能力对照与开发计划

## 10. 验收续接（2026-12-09 晚间）

### 10.1 修掉的两个阻塞（均已复跑验证）

1. `pnpm run build:artifacts` 原先停在 Host Typert：`nanxiaoning-client-ui-enterprise-auth` 的 4 个 spec 未带 `.client` 面标记，被 Host 聚合收走；同时该包被 `tsconfig.client.json` 以包目录引用，Typert 按双面包再注册一次 Host face，读到 `@nanxiaoning/dsh-enterprise-auth/remote`（lib 产物）。
   - 处理：spec 改 `*.client.spec.ts`；新增 `packages/experimental/nanxiaoning-client-ui-enterprise-auth/tsconfig.client.json` 面叶（独立 `tsBuildInfoFile`），聚合引用改到该叶。
2. 浏览器里门户壳整包激活失败：`slot "sidebar.brand.name" is not declared`。根因是 `bindPortalSidebar` 以 `priority: -1` 遮蔽 `sidebar` 且不声明子槽，官方子槽在遮蔽期间消失，而 `bindPortalShell` 仍直接 `register` 到 `sidebar.brand.name` / `sidebar.footer.action` / `sidebar.panellist`。
   - 处理：这几处注册改为 `host.slots.inject(...)` 等待声明；遮蔽解除（回退）时自动挂回。`main` 仍直接注册（始终已声明）。

### 10.2 浏览器实测（demo / demo123，端口 3199）

- 通过：登录门、侧栅「南小宁 / 经办智能门户」+ 角色卡 + 4 分组（核心/个人工作空间/公共能力/信息中心治理）+ 账户卡；home 4 统计卡与业务表（行复选框）；work 统计 + 完整业务表；tasks Tab 切换会改变任务列表；`#/nope` 404 面板；助手页无门户顶栅；控制台无 `portal-shell` 错误。
- 未覆盖：403 深链（demo 的 `it` 角色对所有页有权限，需换角色账号）；暗色主题与 <768px 窄宽（本次浏览器工具无法改视口，888px 时侧栅已自动折叠为图标栏）。
- 备注：404 面板只有标题与说明，没有「返回首页」按钮；契约/清单未要求，原型也未包含状态页。

### 10.3 当前运行态

- 3199 由 `start-portal.ps1` 启动（新 bundle），token 在启动控制台；`demo` 账号密码为 `demo123`。
- 工作树仍未提交；`git status` 新增：`nanxiaoning-client-ui-enterprise-auth/tsconfig.client.json` 面叶、4 个 `*.client.spec.ts` 重命名、`shell.ts`/`apply.client.spec.ts` 修改、构建产物 `lib/` 不入库。
