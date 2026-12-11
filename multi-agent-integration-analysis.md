# 多智能体集成方案分析报告

> 基于飞书文档《多智能体集成方案》、业内开源方案调研、DeepSeek Harness 源码分析

## 一、文档核心内容

### 1.1 两类智能体

文档将智能体分为两类，核心区别在于交互权归属：

| 类型 | 交互模式 | 交互权 |
|---|---|---|
| 纯文本智能体 | 主智能体路由任务到子智能体，统一回复 | 一直在主智能体 |
| 边问边办智能体 | 主智能体派发后，子智能体直接与前台交互 | 派发后主智能体丢失交互权，子智能体释放后才交回 |

### 1.2 方案一（当前采用）

人社智能中台采用和智能体 2.0 集成方案一致，执行难度较小。

**核心问题**：前台不统一，各自实现各自智能体的对接逻辑。触发子智能体执行之后主智能体丢失交互权，直至子智能体释放交互权，比较被动。

### 1.3 方案二（目标）

基于 DSH Cordis 架构改造，实现统一的主智能体调度框架。改造难度大，但后续接入简便、规范统一。

提到三个问题：
1. 前台需要继续改造为新的交互模式
2. 人社部智能中台需要具备主智能体能力
3. 人社部智能中台需要具备交互规范能力

### 1.4 智能体列表（演示阶段）

| 智能体 | 开发方 | 类型 | 中台集成状态 |
|---|---|---|---|
| 失业待遇领取 | 东软 | 边问边办 | 未集成 |
| 养老规划师 | 东软 | 纯文本 | 已集成 |
| 人岗匹配专员 | 银海 | 纯文本 | 已集成 |
| 工伤等级认定 | 第三方 | 纯文本 | 未集成（导办方式） |
| 人社问答智能客服 | 平台自身 | 纯文本 | 平台内置 |
| 智能中台闲聊机器人 | 第三方 | 纯文本 | 已集成 |

智能体来源多样：东软自研、银海第三方、Dify 平台构建、平台自身，需要统一纳管和调度能力。

---

## 二、业内开源多智能体方案

### 2.1 四大范式

#### 对话驱动 — AutoGen (Microsoft) / AG2

- GitHub: microsoft/autogen、ag2ai/ag2
- 核心理念："一切皆可对话"，人类、LLM、工具统一抽象为 ConversableAgent
- 通信：GroupChat 共享会话 + GroupChatManager 调度；v0.4 转向 Actor 模型 + Pub/Sub
- 借鉴点：统一对话抽象让人机协同天然融入；Actor 模型分层将编排语义与运行时分离

#### 角色协作 — CrewAI / MetaGPT / ChatDev

**CrewAI**（crewAIInc/crewAI，~48k stars）
- 核心理念：role/goal/backstory 三元组定义 Agent，Crew（智能协作）/Flow（确定性控制）双层分离
- 通信：任务产物链式传递 + 可选 delegation
- 借鉴点：Crew/Flow 分层是生产落地关键；Hierarchical Process 中 Manager 始终持有控制权

**MetaGPT**（FoundationAgents/MetaGPT）
- 核心理念：SOP 编码进 Agent 协作流程，模拟软件公司
- 通信：共享消息池 + 发布/订阅（cause_by 标签订阅路由），避免全量广播
- 借鉴点：订阅制消息路由减少 Token 消耗；结构化产物驱动协作抑制幻觉

**ChatDev**（OpenBMB/ChatDev）
- 核心理念：Chat Chain 拆分原子子任务，双人审查回路去幻觉
- 借鉴点：communicative dehallucination；2.0 环感知调度算法（CADET）

#### 图编排 — LangGraph

- GitHub: langchain-ai/langgraph
- 核心理念：Agent 工作流 = 共享状态上的图（State + Nodes + Edges）
- 通信：共享状态读写，Supervisor 模式中央分派
- 借鉴点：Checkpointer 持久化执行（可中断、可恢复、可审计）；"编排强于自治"

#### 协议互操作 — Google ADK + A2A / AgentScope

**Google ADK**（google/adk-python）
- 核心理念：层级 Agent 树 + A2A 开放协议实现跨框架互操作
- 借鉴点：A2A 协议是多智能体系统的"HTTP"

**AgentScope**（agentscope-ai/agentscope）
- 核心理念：MsgHub 消息中心 + ReAct Agent + 双层记忆
- 借鉴点：记忆管理"自主/受控"双模式；工程化完整度高

### 2.2 横向对比

| 维度 | 对话驱动 | 角色协作 | 图编排 | 协议互操作 |
|---|---|---|---|---|
| 通信 | 消息会话/Pub-Sub | 任务产物/消息池订阅 | 共享状态读写 | 标准协议远程调用 |
| 协调 | GroupChatManager | SOP流程/Manager层级 | 显式图+Supervisor | 主Agent层级编排 |
| 上下文 | 会话历史 | 三层记忆/订阅过滤 | Checkpointer+Store | 会话服务+制品传递 |
| 控制粒度 | 中（半自治） | 中高（流程预设） | 最高（逐节点） | 高（显式编排） |

### 2.3 关键架构规律

1. **订阅过滤优于全量广播** — MetaGPT cause_by 订阅、AgentScope MsgHub、AutoGen v0.4 Topic 路由都在解决同一问题：无关上下文是 Token 成本与幻觉的双重来源
2. **控制与智能分层成为共识** — CrewAI Flow/Crew、LangGraph 图/节点、Agent Framework Workflow/Agent 都把确定性流程与 LLM 自治分离
3. **持久化执行是生产分水岭** — LangGraph Checkpointer、AgentScope state_dict、Agent Framework 会话状态都把"可中断、可恢复、可审计"作为一等能力
4. **协议标准化（A2A/MCP）正在消解框架边界** — 跨框架互操作成为新竞争焦点

---

## 三、DeepSeek Harness 多智能体实现

### 3.1 整体架构

DSH 的多智能体不是独立运行时，而是在单 Agent 内核上叠加树状控制面：

```
Cordis Host
├─ ctx.agents / AgentLoop          ← 每个 Agent 都是普通 Agent，共用执行内核
├─ ctx.subagents / SubagentManager  ← 树状编排：创建、容量、通信、冷恢复、结果回收
├─ ctx.agentTeams / TeamService     ← 可选：在 subagent 树上叠加共享任务 DAG
└─ ctx.agentPresets / Registry      ← 按 Agent 组合 persona、工具、提示词
```

### 3.2 核心设计决策

**复用单 Agent 内核**：每个本地子代理仍然是普通 Agent，由同一个 AgentLoop 驱动。多智能体编排入口是工具调用（父 Agent 调用 subagent/subagent_fork 工具），不是中央调度器。

**spawn vs fork**：

| | spawn | fork |
|---|---|---|
| 上下文 | 全新，不读父历史 | 继承父 Session 到最后一个 turn/end |
| preset | 可独立选择 | 继承父 Agent 的确切 generation |
| 适用 | 自包含任务、不同角色 | 需要父上下文的子任务 |

**通信复用 Agent inbox**：send_message 最终调用目标 Agent 的 steer()，与 human 输入走同一 FIFO。权限来自同一运行时 subagent 树（Session ID 是真正身份）。

**Activation 模型**：区分子 Session 持久身份与在线驻留周期。每棵根树共享 ActivationPool（默认 8 个），委派深度独立限制。冷恢复不需要原 Provider 在线。

**Team = subagent 树 + 共享任务 DAG**：TeamId 就是根 SessionId。任务存储在根 Session 的 team/task 事件中，支持 CAS 更新、DAG 依赖、owner 归属。任务就绪不自动调度执行。

**preset 按 Agent 组合能力**：每个 Agent 可继承或独立选择 preset generation。Scope 机制保证注册可见性隔离。

**结果回收严格顺序**：等 idle → 确认 inbox 空 → flush Session → 捕获结果 → dispose → 归还容量 → 通知创建者 → 发 subagent/end → 结算 promise。

### 3.3 外部 Provider

DSH 支持外部 Provider（ACP、DSH SDK、Codex、Claude Code、Trae），子 Agent 在外部进程/系统运行：
- 通过 start() 返回 SubagentRun
- 共享 Activation 容量、取消、结果和清理机制
- 第三方智能体不需要改造就能被主智能体调度，只需实现 Provider 适配器

### 3.4 与业内方案关键差异

| 维度 | 业内主流 | DSH |
|---|---|---|
| 编排入口 | 中央调度器/图引擎/对话管理器 | 工具调用（模型自主决定何时委派） |
| Agent 内核 | 每个框架自己的 Agent 抽象 | 复用单 Agent AgentLoop |
| 通信 | 独立消息队列/消息池 | 复用 Agent inbox（steer()） |
| 持久化 | Checkpointer/state_dict | Session 事件日志 + projection |
| 角色定义 | role/goal/backstory | preset（persona+工具+提示词组合） |
| 扩展方式 | 框架特定 API | Cordis 插件 + capability seam |

---

## 四、方案二三问题真伪分析

### 问题1：前台需要改造为新的交互模式 — 半真半假

DSH 证明前台不需要为每个智能体定制交互逻辑 — Web client 通过 Session 事件流渲染，不同工具产生不同卡片，是一套通用的事件驱动渲染框架。

但文档场景的特殊性在于：子智能体自带 UI（东软对话界面、Dify 对话流界面），要"统一前台"意味着废弃或嵌入这些 UI，改造成本确实大。

**真问题**：方案一各智能体 UI 各自为战，体验割裂。但解决方案不一定是统一前台 — 可以是主智能体作为编排层，子智能体 UI 作为嵌入组件。

### 问题2：中台需要具备主智能体能力 — 真问题

无论方案一还是方案二，这都是核心。需要的能力：
- 任务理解和路由（判断该派给哪个子智能体）
- 子智能体生命周期管理（启动、监控、干预、终止）
- 结果整合（汇总子智能体产出生成最终回复）

### 问题3：中台需要具备交互规范能力 — 概念混淆

混淆了两个层面：

| 层面 | 真正需要的 | 是否必须统一 |
|---|---|---|
| 通信协议 | 智能体间消息格式、任务派发协议、结果回传协议 | **必须统一** |
| 前台交互模式 | 用户看到的 UI 和交互方式 | **不必须统一** |

**结论**：方案二把"统一前台交互"当作必要前提，但真正必须统一的是智能体间通信协议，不是用户看到的交互界面。方案一的真正痛点不是前台不统一，而是主智能体派发后丢失交互权、被动等待。

---

## 五、前台零改造方案

### 方案A：主智能体全代理（前台零改造）

前台只跟主智能体对话，主智能体在后台代理所有子智能体调用：

```
用户 ←→ 前台 ←→ 主智能体 ←→ 子智能体A（纯文本API）
                     ↑↓
                     ←→ 子智能体B（边问边办API）
                     ←→ 子智能体C（Dify API）
```

**纯文本智能体**：主智能体调用 API，拿到结果统一回复前台。前台无感知。

**边问边办智能体**：把子智能体多轮交互折叠到主智能体对话流中：
1. 主智能体派发任务给边问边办子智能体
2. 子智能体需要提问 → 返回给主智能体（不是直接问用户）
3. 主智能体把问题转发给前台 → 用户看到主智能体在提问
4. 用户回复 → 主智能体转发回子智能体
5. 循环直到子智能体返回最终结果
6. 主智能体把最终结果回复前台

前台看到的就是主智能体在"边问边办"，不知道背后有子智能体。**前台零改造**。

**代价**：子智能体原生 UI 的丰富交互（表单、按钮、卡片）被降级为纯文本对话。

### 方案B：iframe 嵌入（前台微改）

主智能体返回特殊消息，前台在对话流中渲染 iframe：

```
主智能体 → 前台：{type: "embed", url: "子智能体UI地址", height: 400}
```

子智能体 UI 在 iframe 内运行，直接与用户交互。主智能体通过 postMessage 保持控制。

**改造量**：前台需要支持 iframe 嵌入消息类型（如果已有则零改造）。

### 方案C：DSH 外部 Provider 模式（架构参考）

```
主 Agent（主智能体）
  └─ subagent 工具调用
       └─ 外部 Provider（适配器）
            ├─ Dify Provider → 调用 Dify API
            ├─ 东软 Provider → 调用东软智能体平台 API
            ├─ 银海 Provider → 调用银海智能体 API
            └─ 第三方 Provider → 调用第三方 API
       └─ 返回 Activation（result Promise）
  └─ 主 Agent 整合结果 → 回复前台
```

每个外部 Provider 是适配器，把各平台不同 API 协议翻译成统一接口。

**前台渲染**：DSH 前台通过订阅 Session 事件流渲染 UI。外部 Provider 模式下：

```
父 Agent Session:
  ├─ tool_call: subagent(task="办理失业金")     → "委派任务"卡片
  ├─ subagent/start                             → 卡片显示"执行中..."
  │   （外部子智能体中间过程对前台完全不可见）
  └─ subagent/end (result)                      → 卡片显示最终结果
```

**局限**：前台只能看到开始和结束，中间是黑盒。边问边办智能体的多轮交互无法展示，需要额外实现事件桥接（退化为方案A）。

### 方案对比

| 方案 | 前台改造 | 交互丰富度 | 主智能体控制力 | 实现复杂度 |
|---|---|---|---|---|
| A: 全代理 | **零** | 低（纯文本） | 最强 | 中 |
| B: iframe | 微改 | 高（原生UI） | 中（postMessage） | 低 |
| C: Provider | 零 | 中（取决于Provider） | 强 | 高 |

### 推荐组合

| 智能体类型 | 推荐方案 | 前台展示 |
|---|---|---|
| 纯文本（人岗匹配、闲聊、问答） | A 或 C | "调用中 → 结果"，够用 |
| 边问边办（失业待遇领取） | **B（iframe）** | 子智能体原生 UI 嵌入，交互完整 |
| 边问边办（降级方案） | A（全代理） | 多轮文本对话，交互降级为纯文本 |
| 第三方未接入（工伤等级认定） | A | 主智能体调用第三方 API，结果统一回复 |

**边问边办要么 iframe 保留原生体验，要么全代理降级为纯文本，方案C 没有中间路线。**

---

## 六、综合建议

### 6.1 架构层面

| 文档需求 | 推荐参考 | 理由 |
|---|---|---|
| 主智能体保持控制权 | DSH Activation 模型 | 父 Agent 始终持有子 Agent 的 result/dispose/send_message 能力 |
| 纯文本智能体统一回复 | DSH delivery:'parent' + LangGraph Supervisor | 子智能体结果回主智能体整合 |
| 边问边办智能体 | iframe 嵌入 + postMessage 控制 | 保留原生 UI，主智能体可回收交互权 |
| 多来源智能体接入 | DSH 外部 Provider + A2A 协议 | 异构智能体通过适配器接入，不需要统一平台 |
| 智能体能力差异化 | DSH preset + CrewAI role/goal/backstory | 每个智能体独立工具组合和角色定义 |
| 任务协调 | DSH Team DAG + CrewAI Hierarchical | 主智能体作为 Manager 统一调度 |

### 6.2 关键设计决策

1. **交互权不应该是二元的（有/无），而应该是分层的** — DSH 的 Activation 模型证明父 Agent 可以在子 Agent 执行期间保持监控、干预、终止能力，比方案一的"丢失交互权"和方案二隐含的"统一控制"都更灵活

2. **边问边办不等于放弃控制** — 参考 OpenAI 的 Handoff + Guardrails 模式，子智能体与前台交互时，主智能体可以通过 Guardrails 并行监控，在异常时介入

3. **异构智能体接入用适配器模式，不要用统一平台** — DSH 的 Provider 模式证明，不同来源的智能体可以通过实现统一 Provider 接口接入，不需要都迁移到同一个平台

4. **统一通信协议，不统一前台交互** — 智能体间消息格式、任务派发协议、结果回传协议必须统一；用户看到的 UI 和交互方式可以保持各自风格

### 6.3 可借鉴的业内设计亮点

1. **MetaGPT 订阅制消息路由** — 如果未来需要广播场景（团队通知），cause_by 标签订阅模式可避免全量广播的 Token 浪费
2. **CrewAI Crew/Flow 分层** — 确定性流程控制与非确定性智能协作各归其位
3. **LangGraph 可视化调试** — 图执行可视化工具对排查多智能体协作问题价值很大
4. **CAMEL 按需扩编** — Coordinator 动态创建专家 Worker 的机制，DSH 的 subagent 工具天然支持
5. **A2A 协议互操作** — 跨组织 Agent 互联的标准协议，值得长期关注

---

## 参考

- 飞书文档：[多智能体集成方案](https://neusoft.feishu.cn/wiki/OONXwrPuli2tQekaqZfcy6v4nhc)
- 架构文档（待授权）：[基于 cordis 架构 deepseek harness 主智能体调度框架](https://neusoft.feishu.cn/wiki/KtIowtZ60ieUwXkT4tMcC9ORnNg)
- DSH 架构文档：docs/architecture.md
- DSH 子系统文档：docs/subsystems/subagent.zh.md、docs/subsystems/agent-team.zh.md
