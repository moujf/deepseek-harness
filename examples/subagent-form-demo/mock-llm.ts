/**
 * Demo-only scripted LLM adapter driving the whole form loop without an API
 * key. One adapter serves both the parent agent and its in-process child; the
 * script branches on each conversation's shape:
 *
 * - parent, first run    — delegates form creation through the `subagent` tool,
 *                          then announces the form URL when the child settles.
 * - child, first turn    — writes `forms/order-form.html` through the `write`
 *                          tool, then reports the form URL.
 * - parent, second run   — forwards the submission notice to the child through
 *                          `send_message`, then echoes the child's summary.
 * - child, second turn   — reads `form-submissions/order-form.json` through
 *                          the `read` tool, then summarizes the submission.
 *
 * Parent and child are distinguished by message source: a delegated child's
 * first user message carries an `agent-message` source, while the parent only
 * sees `user` and `subagent-settled` sources.
 *
 * @module demo-form-mock-llm
 */

import type { Context } from '@deepseek-ai/cordis'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import { ToolCallId, LlmAdapter } from '@deepseek-ai/dsh-llm'

/** The workspace-relative form file the child writes. */
const FORM_PATH = 'forms/order-form.html'
/** The workspace-relative submission file the form server writes. */
const SUBMISSION_PATH = 'form-submissions/order-form.json'
/** The URL path the served form posts to. */
const SUBMIT_PATH = '/submit/order-form'

/** The HTML form the child writes: it posts JSON to the demo form server. */
const FORM_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>定制开发需求收集</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 520px; margin: 40px auto; padding: 0 16px; color: #222; }
  label { display: block; margin: 16px 0 4px; font-weight: 600; }
  input, select, textarea { width: 100%; padding: 8px; box-sizing: border-box; font-size: 14px; }
  button { margin-top: 20px; padding: 10px 28px; font-size: 15px; cursor: pointer; }
  #done { display: none; color: #080; margin-top: 16px; font-weight: 600; }
</style>
</head>
<body>
<h2>定制开发需求收集</h2>
<p>由子 agent 生成的表单，提交后会写入工作区并回传给子 agent。</p>
<form onsubmit="return submitForm(event)">
  <label>姓名<input name="name" required></label>
  <label>邮箱<input name="email" type="email" required></label>
  <label>预算<select name="budget"><option>1万以内</option><option>1-5万</option><option>5万以上</option></select></label>
  <label>需求描述<textarea name="requirement" rows="5" required></textarea></label>
  <button type="submit">提交</button>
  <div id="done">✅ 已收到提交。请回到对话里告诉 agent：“表单已提交”。</div>
</form>
<script>
async function submitForm(event) {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.target));
  const response = await fetch('${SUBMIT_PATH}', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!response.ok) { alert('提交失败：' + response.status); return false; }
  document.getElementById('done').style.display = 'block';
  event.target.querySelector('button').disabled = true;
  return false;
}
</script>
</body>
</html>
`

/** Structural view of one conversation message used by the script. */
interface DemoMessage {
  role: string
  content: readonly { type: string; text?: string; name?: string }[]
  source?: { kind?: string }
}

/** Join one message's text blocks. */
function textOf(message: DemoMessage): string {
  return message.content
    .filter(block => block.type === 'text')
    .map(block => block.text ?? '')
    .join('')
}

/** Join one message's tool-call names. */
function toolCallNames(message: DemoMessage): string[] {
  return message.content
    .filter(block => block.type === 'tool-call')
    .map(block => block.name ?? '')
}

/** Whether any assistant message already called the named tool. */
function hasToolCall(messages: readonly DemoMessage[], name: string): boolean {
  return messages.some(message => message.role === 'assistant' && toolCallNames(message).includes(name))
}

/**
 * Whether this conversation belongs to a delegated child. The continuation
 * manager stamps every continuable child's initial task with the return
 * guidance naming `send_message`, which the parent never sees.
 */
function isChildConversation(messages: readonly DemoMessage[]): boolean {
  return messages.some(message =>
    message.role === 'user' && textOf(message).includes('Your parent agent id'))
}

/** The most recent message authored by the actual user (never notices or relays). */
function lastRealUserText(messages: readonly DemoMessage[]): string {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message.role === 'user' && message.source?.kind === 'user') return textOf(message)
  }
  return ''
}

/** Join every tool-result text in the conversation. */
function toolResults(messages: readonly DemoMessage[]): string {
  return messages
    .filter(message => message.role === 'tool')
    .map(textOf)
    .join('\n')
}

/** The last user-plane message text (user task, relay, or settlement notice). */
function lastUserText(messages: readonly DemoMessage[]): string {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message.role === 'user') return textOf(message)
  }
  return ''
}

/** Whether a settlement notice arrived after the message at `afterIndex`. */
function settledAfter(messages: readonly DemoMessage[], afterIndex: number): boolean {
  return messages.some((message, index) =>
    index > afterIndex && message.source?.kind === 'subagent-settled')
}

/** Script both roles by conversation shape; see the module doc. */
class MockFormLoopAdapter extends LlmAdapter {
  async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const messages = options.messages as readonly DemoMessage[]
    const isChild = isChildConversation(messages)
    const yieldText = async function* (text: string): AsyncIterable<StreamChunk> {
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text }
      yield { type: 'block-end', index: 0, block: { type: 'text', text } }
      yield { type: 'usage', usage: { inputTokens: 10, outputTokens: text.length } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
    const yieldToolCall = async function* (name: string, args: Record<string, string>): AsyncIterable<StreamChunk> {
      const id = ToolCallId(`call-${name}-${Math.random().toString(36).slice(2, 8)}`)
      const argsJson = JSON.stringify(args)
      yield { type: 'block-start', index: 0, blockType: 'tool-call' }
      yield { type: 'tool-call-delta', index: 0, id, name, argumentsDelta: argsJson }
      yield { type: 'block-end', index: 0, block: { type: 'tool-call', id, name, arguments: argsJson } }
      yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 5 } }
      yield { type: 'finish', reason: { kind: 'tool-calls' } }
    }

    if (isChild) {
      if (!hasToolCall(messages, 'write')) {
        yield* yieldToolCall('write', { file_path: FORM_PATH, content: FORM_HTML })
        return
      }
      if (!hasToolCall(messages, 'read')) {
        if (lastUserText(messages).includes(SUBMISSION_PATH)) {
          yield* yieldToolCall('read', { file_path: SUBMISSION_PATH })
          return
        }
        yield* yieldText(
          `表单已生成：${FORM_PATH}。\n`
          + `在浏览器打开表单服务地址填写并提交（提交会写入 ${SUBMISSION_PATH}）；`
          + '用户提交后，父 agent 会通过 send_message 把我唤醒继续处理。',
        )
        return
      }
      yield* yieldText(`已收到表单提交，原文如下：\n${toolResults(messages).trim()}\n—— 以上即客户提交内容，可进入后续处理。`)
      return
    }

    const subagentResult = toolResults(messages)
    const childId = /started subagent (\S+)/.exec(subagentResult)?.[1]
    if (!hasToolCall(messages, 'subagent') || childId === undefined) {
      yield* yieldToolCall('subagent', {
        description: '收集客户定制开发需求',
        prompt: `你是表单专员。用 write 工具创建 ${FORM_PATH}：一个可提交的 HTML 表单，`
          + `包含姓名、邮箱、预算、需求描述字段，提交到 ${SUBMIT_PATH}。创建后简要说明表单内容与用法。`,
      })
      return
    }

    const sentIndex = messages.findIndex(message => message.role === 'tool' && textOf(message).includes('message delivered'))
    if (!hasToolCall(messages, 'send_message')) {
      // Only the user's own task text selects the continuation run; a
      // settlement notice quotes the child, whose wording may contain 提交.
      if (lastRealUserText(messages).includes('提交')) {
        if (childId === undefined) {
          yield* yieldText('找不到子 agent id，无法继续。')
          return
        }
        yield* yieldToolCall('send_message', {
          agent_id: childId,
          message: `表单已提交。请用 read 工具读取 ${SUBMISSION_PATH}，并把提交内容汇总给用户。`,
        })
        return
      }
      if (settledAfter(messages, 0)) {
        yield* yieldText(
          `表单已就绪（子 agent ${childId}）。在浏览器打开表单服务地址填写并提交，`
          + '提交完成后运行第二步：再次启动并告知“表单已提交”，父 agent 会把提交内容转给子 agent 汇总。',
        )
        return
      }
      yield* yieldText(`已把表单任务委派给子 agent ${childId}，等待它生成表单…`)
      return
    }

    if (settledAfter(messages, sentIndex)) {
      const notice = [...messages].reverse().find(message => message.source?.kind === 'subagent-settled')
      yield* yieldText(`子 agent 已汇总客户提交：\n${notice === undefined ? '' : textOf(notice)}`)
      return
    }
    yield* yieldText('已把提交通知转给子 agent，等待它读取并汇总…')
  }
}

export const name = 'demo-mock-llm'
export const inject = ['llm']

/**
 * Register the scripted adapter under the `mock` provider.
 * @param ctx - the plugin context supplying `ctx.llm`.
 */
export function apply(ctx: Context): void {
  ctx.llm.registerAdapter(['mock'], new MockFormLoopAdapter())
}
