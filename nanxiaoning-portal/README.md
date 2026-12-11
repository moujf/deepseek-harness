# 南小宁·经办智能门户（P0）

本目录是 P0 的设计、契约、验证与任务状态。新会话从这里续接。

## 当前状态（2026-12-09）

| 项 | 状态 |
|---|---|
| 设计与可行性验证 | ✅ 完成 |
| H1 spike | ✅ 6 项有结论，4/4 测试通过 |
| 工程脚手架（T0） | ✅ T0-1~T0-5 全部完成（启动冒烟通过） |
| 业务插件实现 | 🟡 Host A3/B1/C1/C4 完成；Client A3/F1（含 V6 皮肤）/F3/F4-1~2 完成（企业包单测合计 100+），B2/C4-4、F4-3/4 未开始 |
| V6 骨架对齐（F1 增补，进行中） | 🟡 侧栅接管（priority -1）、页面内顶栅、home/work/tasks 演示页与按角色演示数据已落地；包测试 102/102、按文件覆盖率 100%、企业门禁 6/6；待重建产物做原型截图验收 |
| 联调验收 | ⬜ 未开始 |

进度口径：64 个任务，完成 39，进行中 1（H1-4 真机占位页 + F1-3 深链细节），未开始 24。明细见 `02design/04-P0任务清单与状态.md`。

## 文档地图

| 文档 | 用途 |
|---|---|
| `01plan/00-南小宁-经办门户-vs-dsh-能力对照.md` | 原型 vs dsh 官方/社区能力，哪些复用、哪些自研 |
| `01plan/01-P0模块工作内容与开发计划.md` | 10 个 P0 模块的工作内容、人日、排期、验收 |
| `02design/01-P0插件支撑设计.md` | 每个 P0 模块由哪些插件支撑，官方复用/自研矩阵 |
| `02design/02-插件接口契约.md` | 12 个自研插件 + profile/bundle 的接口、权限、错误码、槽位 |
| `02design/03-H1-spike报告.md` | 6 项接缝验证结论与证据 |
| `02design/04-P0任务清单与状态.md` | **实时任务清单与进度；续接先读这份** |
| `02design/05-子代理并行执行规划.md` | 后端/前端波次的子代理分派、brief、同步点与停止条件 |
| `02design/06-插件化与分发安装说明.md` | 插件化形态、`dsh plugin` 安装路径、六项阻断问题与三条分发通道对比 |
| `HANDOFF.md` | 交接给其他 Agent 工具的交接单（当前为 2026-12-09「V6 骨架对齐」增量） |

## 下一步（业务实现）

1. **V6 骨架对齐收尾**（2026-12-09 起，进行中）：包测试 102/102、按文件覆盖率 100%、企业门禁 6/6 已过；剩余为重建 web 产物后对照原型截图验收（侧栅折叠、403/404、窄宽布局）。已知差距：assist 生成的演示任务仅页面内存活、不跨页共享；助手页无顶栅；侧栅遮蔽期间官方工作区浏览器/设置入口不可达。仓库级 `verify-client-ui-i18n` 与 `verify-no-unknown-casts` 对旧包仍红（均为既有欠账，本次改动 0 处）。
2. **B2-1/B2-2、C4-4**：智能体目录与 MCP 管理 UI（Host 服务与 `portalNav` 均已就绪）。
3. **F1-3**：深链细节（刷新保持与合法页直达待真机）。F1-4 品牌/主题已完成（整站 V6 皮肤）；侧栏整列接管已于 2026-12-09 重启并落地（`priority: -1` 遮蔽，见 `02design/04`）。
4. **F4-3/F4-4**：流式进度订阅与会话内卡片集成（F4-1/F4-2 已就绪）。
5. **F3-3/F3-4**：个人配置占位与可选持久化。
6. 其余模块按 `04` 的依赖顺序推进。

## T0 工程前置（已完成）

1. ~~**T0-1** 建共享契约包~~ ✅ `packages/experimental/nanxiaoning-portal-contract`（`@nanxiaoning/dsh-portal-contract`）。
2. ~~**T0-2** 建空 Host+Client 插件脚手架~~ ✅ Host `nanxiaoning-portal-scaffold` + Client `nanxiaoning-client-ui-portal-scaffold`，Typert 产物已生成。
3. ~~**T0-3** CI 门禁：lint、类型检查、单测、构建、依赖扫描；并补企业包浏览器 bundle 允许列表。~~ ✅ `scripts/check-nanxiaoning.ts` 6/6 + `.github/workflows/ci-nanxiaoning.yml`。
4. ~~**T0-4** 企业 profile/bundle 骨架：`dsh-base` + `dsh-web-app` + `dsh-bundle-portal`。~~ ✅ `packages/experimental/nanxiaoning-bundle-portal` + `scripts/init-nanxiaoning-profile.ts`。
5. ~~**T0-5** `dsh --profile nanxiaoning web` 启动冒烟~~ ✅ 3199/3200 端口启动成功，官方 195 插件与企业 2 插件均 active，禁用 `portal-scaffold` 后其余可用；期间修复 bundle-portal 无 src、client 脚手架缺 tsdown 配置、bundle 输入隔离误拒企业源码三处问题。

验收标准见 `02design/04-P0任务清单与状态.md` §3。

## 新会话续接提示（直接复制）

```text
继续南小宁门户：先读 nanxiaoning-portal/README.md 和
02design/04-P0任务清单与状态.md（先看末尾「状态流水」最后几行），确认当前状态。
当前进行中：F1 增补「V6 骨架与导航对齐」（侧栅 priority -1 遮蔽、页面内顶栅、
home/work/tasks 演示页、演示数据），收尾项见「下一步」第 1 条。
约束：dsh 钉 0.2.3-alpha.3；不 fork 内核；P0 用方法级 token；
技能页只读；页面用 main + sidebar.panellist，门户壳以 priority -1 遮蔽官方 sidebar。
```

## 常用命令

```bash
# H1 spike 回归
pnpm vitest run packages/experimental/nanxiaoning-h1/tests/h1.host.spec.ts

# 企业门禁（6 项：约束/类型/Typert/单测/lint/依赖）
node --import tsx scripts/check-nanxiaoning.ts

# 初始化/修复企业 profile（T0-4）
node --import tsx scripts/init-nanxiaoning-profile.ts

# 启动（T0-5 已通过；注意 pnpm dsh 先跑 install 再启动，启动命令本身无子命令）
pnpm dsh --profile nanxiaoning --no-open --port 3199

# Windows 演示启动（读取仓库外 overlay C:\tmp\nx-demo-user.yml；未设 NX_PORTAL_DEMO_PASSWORD 时交互询问）
./nanxiaoning-portal/start-portal.ps1    # 可选 -Port 3200 / -Patch <overlay.yml>；overlay 缺失会直接报错
```

## 已锁定决策（避免返工）

| 决策 | 结论 |
|---|---|
| 鉴权 | P0 方法级 token + 每方法 `assert`；Peer + `remoteAccess` 列 P1 |
| 技能 | 官方无管理页、无 per-skill API；P0 只读目录 |
| 页面 | `main` keyed + `sidebar.panellist` 注册页面，不覆盖官方 layout；门户侧栅以 `priority: -1` 遮蔽官方 `sidebar` 单槽（可回退；遮蔽期间工作区浏览器/设置入口不可达） |
| 门户皮肤 | 整站 V6 蓝 token（`ctx.theme.overrideTokens`）+ 门户自绘侧栅/页面样式；顶栅在页面组件内渲染（助手页无顶栅） |
| 演示数据 | 演示数据优先并标注演示；角色跟登录主体 `principal.roles[0]`，不做假下拉 |
| 任务卡 | 四类 `portal_*` ActionCard，Host/Client 同名常量对齐 |
| MCP | 包装 `ctx.mcpManager`，治理层集中持有 disposer |

## 状态维护

- 只有可复现证据（测试输出、构建日志、演示记录）才能把任务改为 ✅。
- 每次会话结束前更新 `02design/04-P0任务清单与状态.md` 的「状态流水」。
- 工作已按线提交到 master（T0 脚手架/T0-5 修复/业务包骨架三个 commit）；后续每完成一批任务提交一次。
