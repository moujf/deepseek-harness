---
description: "面向希望把任务委派给本地 Trae 桌面应用的用户的一站式 Trae 子智能体提供者，通过本机回环桥接工作，无需 Trae 企业 CLI。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-subagent-trae

[English](README.md) | 中文

## 概述

当委派任务需要在本地安装的 Trae 桌面应用中执行时，把 `@deepseek-ai/dsh-subagent-trae` 装入 Profile。每次委派通过本机回环桥接扩展把一个自包含文本任务派发给 Trae 的 AI 聊天，并返回受委派 agent 的最终答案或安全失败诊断。Trae 运行时没有注册任意提示词命令，因此桥接通过操作系统键盘把提示词投递进 AI 输入框；派发时 Trae 窗口必须能够接收按键。Trae 保留自己的登录、模型与批准设置；不需要企业版 Trae CLI。

## 目录

- [使用这个包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用这个包

当任务应当在本地 Trae 窗口中执行时，在 Web 或桌面端的插件页启用 **Trae 子智能体**。Trae 必须保持已安装、已登录并处于运行状态（尚未提供桥接服务时，提供者会自动启动它）。

### 安装 Bundle

该层注册提供者并把 `subagent_trae` 作为全局工具加给每个 Agent；在委派发生之前不会启动任何 Trae 进程。`autoInstallBridge` 默认开启：第一次委派会把桥接扩展复制进 Trae 的用户扩展目录，并在需要时以委派工作区启动 Trae。Trae 首次启动可能需要一次手动登录或一次窗口重载，桥接才会开始服务；在此之前委派会按指引大声失败。

### 配置

| 字段 | 默认值 | 含义 |
|---|---|---|
| `providerName` | `trae` | `ctx.subagents` 上的非空注册名；每个挂载实例需要唯一值 |
| `traeExecutable` | 自动发现 | Trae 桌面可执行文件的完整路径；显式配置的路径必须存在，否则插件在加载时失败 |
| `traeDataFolder` | `.trae-cn` | 用户主目录下 Trae 数据文件夹名，承载扩展与桥接目录（国际版 Trae 为 `.trae`） |
| `autoInstallBridge` | `true` | 缺失桥接时是否自动安装进 Trae 的用户扩展目录 |
| `runTimeoutMs` | `900000` | 单次派发运行的总时限；桥接侧执行同一时限 |
| `launchTimeoutMs` | `120000` | 启动 Trae 后等待其开始提供桥接服务的预算 |
| `env` | `{}` | 叠加到被启动 Trae 应用的显式环境变量 |

桥接侧还有三个 Trae 设置：`dshTraeBridge.enabled`、`dshTraeBridge.dataFolder`，以及 `dshTraeBridge.focusKeys`——聚焦 AI 输入框的 SendKeys 按键组合（默认 `^u` 即 Ctrl+U）；当 Trae 版本或自定义键位移动了该快捷键时自行调整。

生成的[配置目录](../../../docs/config-catalog.zh.md#deepseek-aidsh-subagent-trae)是全部字段与 JSDoc 的穷尽来源。

<a id="exposing-the-tool"></a>
### 暴露工具

Bundle 以 Host 行插入 `tool-subagent-trae`，因此 `subagent_trae` 是每个预设（包括最小预设）都可见的全局工具。后续用户补丁可按 id 配置或停用该行。注册了同名工具的预设会为它的 Agent 遮蔽全局工具。要在不选择 Bundle 层的情况下挂载提供者与工具，在 `cordis.patch.yml` 插入相同行：

```yaml
- insert:
    - id: subagent-trae
      name: '@deepseek-ai/dsh-subagent-trae'
    - id: tool-subagent-trae
      name: '@deepseek-ai/dsh-tool-subagent'
      config:
        provider: trae
        toolName: subagent_trae
        maxDepth: provider-managed
```

工具在接受任务后返回子任务名称，并在完成时把结果发送给父 Agent。每次外部激活只执行一次，不接受后续输入，也不可恢复。

### 你会得到

完成通知包含从交接文件收集到的受委派 agent 最终答案，或停止原因与安全诊断。父 Session 还独立保留外部任务身份与完整终止结果；不会创建本地子 Session。Trae 的内部推理、工具活动与聊天历史都留在 Trae 内。

### 失败与恢复

运行在产生问题的阶段大声失败：`install`（桥接复制被阻止）、`launch`（缺少 Trae，或启动预算内未开始服务）、`handshake`（桥接协议不兼容——重载或重启 Trae）、`inject`（没有聊天命令接受提示词）、`capture`（超时，包括 Trae agent 正在等待工具批准的情形）。被取消的运行以 `aborted` 结算。桥接目录中的 `bridge.json` 发现文件与 `commands.json` 命令转储是每次失败的首要诊断材料。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点击展开</summary>

本节说明提供者如何驱动本地 Trae 应用、可观察行为从何而来；完整契约见[使用这个包](#use-this-package)。

### 设计概念

- **每次运行一个派发任务，经由桥接。** 每次运行确保桥接端点在服务、派发一个提示词，并从交接文件收集答案；没有续聊、恢复或池化。
- **交接文件是回收契约。** Trae 的会话存储在落盘时加密，因此派发的提示词指示受委派 agent 把最终答案写入工作区 `.dsh-trae/run-<id>.md`，并以精确的完成标记行结尾。桥接监视该文件并返回去掉标记的内容。
- **提示词经由键盘投递。** 桥接先用命令打开新会话，把提示词写入剪贴板，激活工作区窗口，用可配置的按键组合（默认 Ctrl+U）聚焦 AI 输入框，再粘贴并回车。Trae 已注册的命令覆盖会话生命周期，但没有任意提示词发送。
- **Trae 窗口是共享状态。** 桌面应用比任何单次运行活得久；没有桥接在服务时提供者以分离方式启动它，从不回收。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：配置模式、提供者注册 |
| [`src/provider.ts`](src/provider.ts) | `SubagentProvider` 实现 |
| [`src/run.ts`](src/run.ts) | 运行生命周期：安装、启动、派发、结算 |
| [`src/bridge-client.ts`](src/bridge-client.ts) | 发现文件、健康探测、派发与取消（回环 HTTP） |
| [`src/install-bridge.ts`](src/install-bridge.ts) | 把随包桥接扩展复制进 Trae 用户扩展目录 |
| [`src/protocol.ts`](src/protocol.ts) | 与桥接共享的线上契约（`protocolVersion` 防漂移） |
| [`bridge/extension/`](bridge/extension/) | 装入 Trae 的桥接扩展（纯 CommonJS） |
| [`cordis.patch.yml`](cordis.patch.yml) | 注册提供者与全局工具的 Profile 层 |

### 安全面

桥接只绑定 `127.0.0.1` 的随机端口，要求持有者令牌；令牌按服务窗口生成，只发布在用户目录下的 `~/.trae-cn/dsh-bridge/bridge.json`。它只服务四个路由（`/health`、`POST /run`、用于结果领取的 `GET /run/<id>`、`POST /cancel`），同步预留后一次只接受一个运行，限制请求体大小，并把终止结果保留两分钟供领取，客户端断开也不会丢失。桥接扩展是复制进 Trae 用户扩展目录的纯源码；删除该目录（或在 Trae 设置中关闭 `dshTraeBridge.enabled`）即完成卸载。

### 运行流程

start 只接受非空文本块序列，并使用子代理服务选定的子 cwd。提供者读取桥接发现文件；没有健康桥接应答时，先（在允许时）通过 Trae 自带 CLI（对打包的 `.vsix` 执行 `--install-extension`，纯目录复制为回退）安装随包扩展，再以该工作区启动 Trae 可执行文件，并在 `launchTimeoutMs` 内等待桥接。派发的提示词是任务文本加交接说明，并作为 start 提示词记录一次。桥接同步接受运行、按上述键盘路径投递提示词，然后轮询交接文件，直到出现完成标记、运行被取消或超过期限；提供者通过轮询领取结果，并经由共享的永不拒绝路径结算。

</details>

-----

<a id="further-exploration"></a>
## 进一步阅读

当包级契约不够用时阅读这些页面。它们从本提供者延伸到所插入的接缝与同类产品提供者。

- [子代理子系统](../../../docs/subsystems/subagent.zh.md) —— 服务契约、提供者契约与终止结果语义。
- [dsh-subagent 接缝](../subagent/README.zh.md) —— 本提供者注册所在的注册表与 start API。
- [Codex 子智能体提供者](../subagent-codex/README.zh.md) —— 基于官方 app-server 协议的同类产品后端。

-----

<a id="model-experience"></a>
## 模型体验

### 子请求

#### 模型看到什么

Trae 聊天以一条用户消息收到独立任务文本加交接说明，作用域是 Trae 打开的工作区。Trae 自己的登录、所选模型与模式、批准配置决定运行的其余一切。

#### Token 影响

Trae 的 token 永不进入父上下文。父方只看到 start 确认与完成通知。

#### KV 缓存影响

与父请求缓存无关；复用只取决于 Trae 自身的会话状态。

### 父方调度与结果（间接）

#### 模型看到什么

通过 `dsh-tool-subagent`，父模型先收到子任务名称，随后收到交接答案或带停止原因与安全诊断的失败通知。诊断只包含固定的阶段与类别事实，以及该阶段对应的可操作指引。

#### Token 影响

父输入按 start 确认与完成通知增长，包括收集到的答案或失败细节。本提供者自身不增加父工具模式。

#### KV 缓存影响

start 确认与完成通知追加在可复用的父请求前缀之后。通知可以在不改写既有前缀的情况下唤醒下一轮。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

这些限制定义了本提供者何时是不佳选择或需要特殊运维关注。它们是当前包约束，不是一般性的 Trae 对比或任务清单。

- **回收依赖交接契约** —— 受委派 agent 必须遵循"把答案写入文件"的指令；从不写文件的运行会超时。Trae 的会话存储在落盘时加密，不存在直接读取路径。
- **一个窗口一次一个运行** —— 已有运行在途时的第二次委派以 `busy` 诊断失败，而不是排队。
- **无人值守完成取决于 Trae 的批准设置** —— Trae agent 因工具批准暂停时，运行会带该指引超时；无人值守使用请保持 Trae 自动批准配置有效。
- **提示词投递基于键盘且对焦点敏感** —— 注入执行时目标窗口必须能够接收按键；其它窗口持有焦点（或有模态启动页）会丢失提示词并导致运行超时。会话生命周期步骤仍走 Trae 已注册命令；重命名这些命令的 Trae 更新会在 `inject` 失败，桥接的 `commands.json` 转储是诊断材料。
- **Trae 窗口必须保持打开** —— 关闭窗口即停止桥接；下一次委派会重新启动 Trae。
- **无可选共享能力** —— `agentPreset`、`agentOptions`、输出模式与 harness 深度限制都会被共享服务拒绝。
- **无墙钟超时或副作用回滚** —— 长任务由调用方取消，取消前已改变的文件或外部系统不会被还原。
- **首次启动可能需要一次手动步骤** —— 新安装的桥接在 Trae 下一次窗口加载后才会服务；可能需要一次登录或一次窗口重载。

### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

本节是维护者的工作上下文：未决问题与未定方向。它明确不具权威性——已交付的行为与限制见上文与包代码。

- **版本敏感的投递面** —— 会话命令（`workbench.action.icube.aiChatSidebar.createNewSession`、`icube.chat.getCurrentSessionId`、`icube.chat.stopSession`）与 AI 输入框聚焦按键已针对 Trae CN 3.4.18 / VS Code 基线 1.107.1 通过静态产物检查加一次真机往返确认。升级 Trae 后需重新验证两者；桥接的 `commands.json` 转储是对比基线。
- **直接会话读取是延期而非否决** —— 通过 `executeCommand` 返回值读取聊天状态（`icube.chat.getCurrentSessionId` 已确认为有返回值的命令）可以替代交接文件契约；它需要首版未包含的运行期命令探测。

</details>
