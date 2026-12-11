# subagent-form-demo — 可续聊子 agent + HTML 表单回路

一个**可实际运行**的最小示例，演示 DeepSeek Harness（dsh）的三件事：

1. **可续聊子 agent**：父 agent 通过 `subagent` 工具委派进程内子 agent（`spawn` 后端），子 agent 结束后仍可通过 `send_message` 冷恢复继续对话。
2. **子 agent 返回待渲染的 HTML 表单**：子 agent 用 `write` 工具把一个真实可提交的 HTML 表单写进工作区，由本地表单服务渲染给用户。
3. **表单提交内容回传子 agent**：用户在浏览器提交表单 → 落盘为 JSON → 父 agent `send_message` 唤醒子 agent → 子 agent `read` 读取提交内容并汇总 → 结算通知带回父会话。

全程无 API key：两个 agent 由脚本化 mock LLM 驱动（`mock-llm.ts`），只跑真实的产品机制（委派、冷恢复、邻接消息、结算通知、fs 工具、沙箱）。

## 文件

| 文件 | 作用 |
|---|---|
| `demo.patch.yml` | 叠在官方 headless profile 上的 patch：mock 模型路由、工作区定位、插入两个演示插件 |
| `mock-llm.ts` | 脚本化 LLM 适配器，按对话形态分叉父/子两套剧本 |
| `form-server.ts` | 表单服务插件：`GET /form/<name>` 渲染表单、`POST /submit/<name>` 落盘提交；支持插件模式与独立模式 |

## 运行（headless 批处理版，无 key）

在仓库根目录、bash 下执行。`DSH_DEMO_DIR` 把工作区、会话日志、表单都钉在本示例目录；`DSH_HOME` 用独立 home，避免叠加你机器上的用户层 profile。

```sh
export DSH_DEMO_DIR="$PWD/examples/subagent-form-demo"
export DSH_HOME="$DSH_DEMO_DIR/.dsh-home"

# 1. 父 agent 委派子 agent 生成表单（打印新 session id，记下来）
pnpm dsh --profile headless --patch examples/subagent-form-demo/demo.patch.yml --json \
  "帮我通过表单收集一位新客户的定制开发需求" > examples/subagent-form-demo/run1.jsonl 2> examples/subagent-form-demo/run1.stderr.log

# 2. 起独立表单服务（headless 进程已退出；Web/Desktop 常驻进程无需此步）
DSH_DEMO_DIR="$DSH_DEMO_DIR" node --import tsx/esm examples/subagent-form-demo/form-server.ts &

# 3. 用户在浏览器打开 http://127.0.0.1:18787/form/order-form 填写提交；
#    批处理演示用 curl 代替浏览器：
curl -X POST http://127.0.0.1:18787/submit/order-form \
  -H "Content-Type: application/json" --data-binary @examples/subagent-form-demo/submission.json

# 4. 第二轮：父 agent 把提交通知转给子 agent，子 agent 读取并汇总
pnpm dsh --profile headless --patch examples/subagent-form-demo/demo.patch.yml \
  --session-id <第 1 步打印的 sessionId> --json \
  "表单已提交，请把客户提交的内容收上来并汇总给我" > examples/subagent-form-demo/run2.jsonl 2> examples/subagent-form-demo/run2.stderr.log

# 查看最终汇总（子 agent 读到的提交原文在其中）
node -e "for (const l of require('fs').readFileSync('examples/subagent-form-demo/run2.jsonl','utf8').trim().split('\n').filter(l=>l.startsWith('{'))) { const e=JSON.parse(l); if (e.type==='final') console.log(e.text) }"
```

一轮跑完后会看到：run 1 的 `final` 是父 agent 的表单指引；run 2 的 `final` 引用子 agent 读到的提交 JSON（姓名/邮箱/预算/需求）。

## 运行（真实模型 / Web 产品形态）

机制完全相同，把 mock 换成真实模型即可：

- patch 中删除 `demo-mock-llm` 与 `agent-default-model` 覆盖，用官方 `llm-deepseek`（配 `DEEPSEEK_API_KEY`）；建议同时给 `system-prompt` 一句中文工作指令，降低模型自由发挥空间。
- Web/Desktop 是常驻进程：把同一份 patch 挂到 web profile，表单服务随应用存活，用户在聊天里说“表单已提交”即可，不需要独立服务步骤。
- 要交付卡片渲染，给父 agent 的组合加 `@deepseek-ai/dsh-tool-present`（headless 未内置）：子 agent 写文件，**父 agent 自己调 `present`** 声明交付（交付归属调用会话）。

## 机制注解

- **子 agent 判定**：continuable 子 agent 的初始任务由 `SubagentManager` 投递（`source: user`），末尾附带“把结果 `send_message` 回父 agent”的指引文本——示例用这段文本区分父/子剧本。
- **冷恢复**：run 2 中子 agent 进程内已不存在，`send_message` 命中持久化目录（`DSH_DEMO_DIR/.sessions`）自动恢复；这要求 session 持久化 + Session 查询服务，headless 均已内置。
- **结算通知**：子 agent 每次回合结束，运行时把最终文本与停止原因打包成 `subagent-settled` 消息回父会话；headless runner 退出前会 `waitForChildren` 等待子 agent 安顿。
- **审批**：workspace-write 沙箱下工作区内写入不触发人工审批，headless 可无人值守。
- **`!!js`**：patch 中的 `!!js` 表达式（读取 `DSH_DEMO_DIR`）是 cordis.yml 允许的动态配置写法。

## 清理

```sh
rm -rf examples/subagent-form-demo/{.dsh-home,.sessions,forms,form-submissions,run1.jsonl,run1.stderr.log,run2.jsonl,run2.stderr.log,formserver.log}
```
