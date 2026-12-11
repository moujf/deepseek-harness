# Feedback 与 RLHF 分析

本文整理 DeepSeek Harness 当前如何处理反馈、这些反馈是否与强化学习相关，以及反馈系统后续可以完善的方向。

## 摘要

DeepSeek Harness 当前把反馈用于运行时控制、人工审查输入和消息级评价。仓库中没有强化学习训练管道。现有反馈机制可以产生有价值的偏好信号，但当前实现不会把这些信号转换为 reward model 数据、RLHF 样本、DPO 偏好对、PPO 奖励或模型参数更新。

最接近强化学习相关信号的是可编辑的 message feedback：用户可以对单条 assistant 消息标记 positive 或 negative，并可附加备注。但这个信号仍然保存为本地伴随记录，而不是训练数据。工具反馈和计划反馈会影响当前 agent loop 的下一步行为，但它们属于运行时纠错，不是学习信号。

## 当前反馈入口

| 反馈来源 | 当前角色 | 与 RL 的关系 | 所属文档 |
|---|---|---|---|
| Message feedback | 保存单条 assistant 消息的好评或差评，以及可选备注 | 可能成为偏好信号，但当前不是训练输入 | [feedback.zh.md](feedback.zh.md) |
| 工具 `block` 反馈 | 把工具后的纠正性反馈转换为下一步模型可见的失败工具结果 | 运行时纠错，不是强化学习 | [tools.zh.md](tools.zh.md) |
| 工具 `deny` / `ask` | 在工具调用前阻止或请求授权 | 策略控制，不是强化学习 | [tools.zh.md](tools.zh.md) |
| Plan review feedback | 允许用户批准计划，或带反馈继续规划 | 任务级审查信号，不是训练反馈 | [plan.zh.md](plan.zh.md) |
| Follow-up / steering input | 把新的用户指导送入 agent inbox | 对话控制，不是训练反馈 | [core.zh.md](core.zh.md) |
| Session events | 持久化模型可见事实和生命周期状态 | 审计与回放基础，不是 reward stream | [session.zh.md](session.zh.md) |

## 运行时反馈如何流动

```mermaid
flowchart LR
  A[用户、策略或工具反馈] --> B[Agent inbox 或 tool result]
  B --> C[Session events 和持久状态]
  C --> D[下一次 pre-step]
  D --> E[基于当前历史重建模型请求]
  E --> F[模型继续当前任务]
```

运行时反馈会被同一个 agent loop 消费。它改变下一次 prompt 上下文或工具结果历史，但不会更新模型本身。

## RLHF 的链路有什么不同

```mermaid
flowchart LR
  A[人工偏好或评分] --> B[治理后的偏好数据集]
  B --> C[Reward model 或偏好优化目标]
  C --> D[Policy optimization]
  D --> E[更新后的模型权重或部署策略]
```

RLHF 需要训练数据契约、采样策略、隐私控制、标注语义和优化管道。当前 feedback 子系统没有实现这些能力。

## 分析结论

1. Message feedback 是当前最像可复用偏好信号的入口。它为特定 assistant 消息记录 rating 和可选 note，但它刻意与 Session log 分离，也不执行遥测交接。
2. 工具反馈是运行时反馈。`block` 决策把纠正内容放进失败工具结果，让模型在同一次运行中修正。
3. Plan feedback 是协作式审查。批准会退出 plan mode；继续规划会把用户反馈作为失败调用返回，让模型重写计划。
4. Session log 是重建模型可见上下文的必要材料，但它本身不足以定义训练样本。
5. 当前仓库没有 reward model、偏好对 schema、数据集导出器、脱敏流程、采样策略或模型更新循环。

## 可完善方向

### 澄清产品语义

公开反馈文档可以明确说明 message feedback 不会被 agent loop 消费，也不是 RLHF 管道。这样可以避免读者把 UI 评分误解为模型训练。

如果更新 [feedback.md](feedback.md) 和 [feedback.zh.md](feedback.zh.md)，可以补一句类似表述：

> Message feedback records a user's judgement of an assistant message for the owning Host domain. It does not alter the current agent loop, feed prompt assembly, or update model weights.

由于这两个文件是英文/中文成对文档，若正式加入该澄清，应同时更新两边并重录翻译配对记录。

### 先定义训练导出边界

如果项目后续希望让反馈支持 RLHF，不应直接复用当前 sidecar store，而应新增明确的导出边界。未来 exporter 至少需要定义：

- 哪些反馈记录可以导出；
- 哪些 Session events 用来重建模型可见上下文；
- tool results、隐藏 metadata 和 system prompt sections 如何表示；
- 用户备注如何脱敏或排除；
- negative feedback 表示 rejected response、标量标签，还是人工审查任务；
- consent、retention 和 deletion 如何生效。

### 增加更清晰的反馈分类

当前实现通过包和 API 区分 message feedback、tool feedback 和 plan review。产品层可以补一套更清晰的分类：

- `runtime correction`：改变当前任务轨迹的反馈；
- `review decision`：批准或拒绝某个拟议动作的反馈；
- `message evaluation`：附着在已完成 assistant 答案上的评价；
- `training signal`：未来经过明确导出和治理的数据集条目。

只有当这套分类成为产品契约时，才适合放进 feedback subsystem 页面。否则更适合放在设计记录或产品规划材料中。

### 补齐 RL 使用前的数据缺口

仅有 message feedback 不足以直接用于 RLHF。训练可用记录还需要稳定关联到：

- 精确的 assistant 消息正文；
- 产生该消息的 prompt 上下文；
- model、provider 和 generation parameters；
- 模型可见的工具结果；
- 用户 consent 和 retention 状态；
- 部署支持时的 actor 或 tenant identity。

当前 feedback sidecar 有意避开了其中一部分责任，因此面向 RL 的扩展不应在没有新契约的情况下重载现有结构。

### 增加反馈到训练信号的组件链路

如果要把现有反馈记录转换为 reward、偏好对、训练数据集或模型更新，需要新增一组明确的训练数据组件，而不是让当前 message feedback 服务直接承担这些职责。

| 目标 | 需要的组件 | 组件职责 |
|---|---|---|
| Reward | 反馈解释器 | 把 positive、negative、备注和上下文转换为可审计的标量、分类标签或人工复核任务 |
| 偏好对 | 候选响应配对器 | 为同一任务选择 accepted / rejected response，并记录配对依据和上下文一致性 |
| 训练数据集 | 数据集构建器 | 聚合消息、Session 历史、模型参数、工具结果和反馈标签，生成版本化样本 |
| 安全数据 | 脱敏与治理层 | 删除或屏蔽秘密、个人信息、组织数据和不可训练内容，执行 consent 与 retention 策略 |
| 质量控制 | 标注审核与采样策略 | 处理冲突反馈、低置信样本、重复样本、噪声备注和代表性采样 |
| 模型更新 | 训练编排器 | 把数据集交给 SFT、DPO、reward-model 训练或 PPO 流程，并记录训练产物与评估结果 |
| 回归验证 | 离线评测与线上观测 | 验证新模型是否改善目标行为，并防止工具使用、事实性、安全性或延迟退化 |

这些组件的关键边界是：message feedback 只负责记录用户对消息的评价；训练数据组件负责解释、过滤、配对、导出和评估。这样可以避免把一个 UI 评价误当作可直接优化模型的 reward。

### 改善运行时反馈的可观测性

运行时纠错路径可以更容易分析。现在读者需要把 [core.zh.md](core.zh.md)、[tools.zh.md](tools.zh.md)、[plan.zh.md](plan.zh.md) 和 [feedback.zh.md](feedback.zh.md) 串起来理解。可以在 feedback 页面增加一个简短交叉引用区，说明这些路径与 message feedback 的区别，但不要让 message feedback 页面承担其他子系统的细节。

## 建议下一步

1. 在成对的 feedback subsystem 页面中增加一句“非 RLHF / 不影响 agent loop / 不更新模型权重”的澄清。
2. 增加一个简短交叉引用区，区分 message feedback、tool feedback 和 plan review feedback。
3. 在没有训练数据契约和隐私审查之前，暂缓任何 RLHF 导出。
4. 如果 RLHF 成为路线图事项，先创建 proposed Agent Note，定义 dataset 边界、脱敏规则、样本 schema 和验证要求，再进入实现。

## 最终判断

DeepSeek Harness 当前的反馈支持交互、纠错、审查和本地消息评价。它只在宽泛意义上与 RL 相邻：人工 rating 未来可能成为偏好数据。它现在不是强化学习反馈，因为没有组件把这些记录转换为 reward、偏好对、训练数据集或模型更新。
