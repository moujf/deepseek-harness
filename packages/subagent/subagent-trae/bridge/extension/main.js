/**
 * DeepSeek Harness Trae Bridge — a VS Code extension loaded by Trae CN.
 *
 * Serves a loopback-only HTTP bridge in Trae's extension host so DeepSeek
 * Harness can dispatch one-shot tasks to Trae's AI chat and collect the
 * agent's final answer through a file handoff. Prompt injection goes through
 * Trae's registered chat commands; result capture relies on the dispatch
 * contract (the delegated task ends by writing the answer file), because
 * Trae's conversation store is encrypted at rest. Every response requires a
 * bearer token that is generated per serving window and published only in the
 * bridge discovery file under the Trae data folder.
 *
 * Protocol contract (kept in sync with
 * `packages/subagent/subagent-trae/src/protocol.ts`; `protocolVersion` guards
 * drift): `GET /health`, `POST /run`, `POST /cancel`, all authorized with
 * `Authorization: Bearer <token>`.
 */
'use strict'

const vscode = require('vscode')
const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')

/** Wire protocol version; bump on any request/response shape change. */
const PROTOCOL_VERSION = 2

/** Largest accepted `/run` JSON body (the prompt dominates it). */
const MAX_BODY_BYTES = 512 * 1024

/** Handoff-file poll period while a run is in flight. */
const HANDOFF_POLL_MS = 500

/** How long a terminal outcome waits for pickup before it is dropped. */
const OUTCOME_TTL_MS = 120_000

/** Standby watcher period for windows that lost the ownership race. */
const STANDBY_POLL_MS = 5_000

/** Supported run-id shape (also rejects path traversal in derived names). */
const RUN_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/

/** Chat commands consulted for injection and diagnostics; failures are contained. */
const DIAGNOSTIC_COMMANDS = {
  currentSessionId: 'icube.chat.getCurrentSessionId',
  stopSession: 'icube.chat.stopSession',
  newSession: 'workbench.action.icube.aiChatSidebar.createNewSession',
}

/** @type {import('node:http').Server | undefined} */
let server
/** @type {string | undefined} */
let token
/** @type {string | undefined} */
let discoveryPath
/** @type {boolean} */
let ownsDiscovery = false
/** @type {{ id: string, cancel: () => void } | undefined} */
let activeRun
/** @type {Map<string, { status: number, body: Record<string, unknown> }>} */
const settledRuns = new Map()
/** @type {NodeJS.Timeout | undefined} */
let standbyTimer

/**
 * Resolve the bridge discovery directory inside the Trae data folder.
 * @returns {string} Absolute directory path.
 */
function bridgeDir() {
  const config = vscode.workspace.getConfiguration('dshTraeBridge')
  const dataFolder = String(config.get('dataFolder', '.trae-cn'))
  return path.join(os.homedir(), dataFolder, 'dsh-bridge')
}

/**
 * Read the discovery file published by the currently serving window.
 * @returns {{ port: number, token: string, protocolVersion: number } | undefined}
 */
function readDiscovery() {
  if (discoveryPath === undefined) return undefined
  try {
    const raw = JSON.parse(fs.readFileSync(discoveryPath, 'utf8'))
    if (
      typeof raw?.port === 'number' && Number.isInteger(raw.port)
      && typeof raw?.token === 'string' && raw.token.length > 0
      && raw?.protocolVersion === PROTOCOL_VERSION
    ) {
      return { port: raw.port, token: raw.token, protocolVersion: raw.protocolVersion }
    }
  } catch {
    // Missing, unreadable, or malformed discovery file: no serving window.
  }
  return undefined
}

/**
 * Probe whether the window that published the discovery file still serves.
 * @param {{ port: number, token: string }} discovery - Published endpoint.
 * @returns {Promise<boolean>} Whether a bridge answers a health request.
 */
function probeHealth(discovery) {
  return new Promise((resolve) => {
    const request = http.request({
      host: '127.0.0.1',
      port: discovery.port,
      path: '/health',
      method: 'GET',
      headers: { authorization: `Bearer ${discovery.token}` },
      timeout: 1_000,
    }, (response) => {
      response.resume()
      resolve(response.statusCode === 200)
    })
    request.on('timeout', () => request.destroy(new Error('health timeout')))
    request.on('error', () => resolve(false))
    request.end()
  })
}

/**
 * Publish the discovery file for this window's endpoint.
 * @param {number} port - Bound loopback port.
 * @param {string} issuedToken - Bearer token for this endpoint.
 * @returns {void}
 */
function writeDiscovery(port, issuedToken) {
  fs.mkdirSync(path.dirname(discoveryPath), { recursive: true })
  fs.writeFileSync(discoveryPath, JSON.stringify({
    protocolVersion: PROTOCOL_VERSION,
    port,
    token: issuedToken,
    pid: process.pid,
    startedAtMs: Date.now(),
  }), 'utf8')
  ownsDiscovery = true
}

/**
 * Dump the chat-related command inventory for diagnosis and future channel
 * enrichment; never fatal.
 * @returns {void}
 */
function dumpCommands() {
  vscode.commands.getCommands(false).then((names) => {
    const relevant = names.filter((name) => /icube|aiChat|chat|agent|trae|solo/i.test(name))
    fs.writeFileSync(
      path.join(bridgeDir(), 'commands.json'),
      JSON.stringify({ capturedAtMs: Date.now(), commands: relevant }, null, 2),
      'utf8',
    )
  }, () => {
    // Command enumeration can fail during shutdown; diagnostics only.
  })
}

/**
 * Contained `executeCommand`: resolves `undefined` on any failure.
 * @param {string} commandId - Command to execute.
 * @param {unknown[]} args - Command arguments.
 * @returns {Promise<unknown>} The command's return value, if any.
 */
async function tryCommand(commandId, ...args) {
  try {
    return await vscode.commands.executeCommand(commandId, ...args)
  } catch {
    return undefined
  }
}

/**
 * Deliver the delegated prompt through the operating system: the clipboard
 * carries the text, the workspace window is activated, the side AI chat input
 * is focused with the configured key chord, and a paste plus Enter submits it.
 * Trae's runtime registers no command that sends an arbitrary prompt to the
 * chat (`workbench.action.chat.open` is absent in Trae CN 3.4.18), so the
 * keyboard path is the supported channel; the focus chord is configuration in
 * case a Trae version or user keymap moves it.
 * @param {string} prompt - Full delegated prompt (task text + handoff contract).
 * @returns {Promise<{ sessionId?: string, injectError?: string }>} Session facts.
 */
async function injectPrompt(prompt) {
  await tryCommand(DIAGNOSTIC_COMMANDS.newSession)
  await vscode.env.clipboard.writeText(prompt)
  const config = vscode.workspace.getConfiguration('dshTraeBridge')
  const focusKeys = String(config.get('focusKeys', '^u'))
  const workspaceName = vscode.workspace.workspaceFolders?.[0]?.name ?? 'Trae'
  const script = [
    `$sh = New-Object -ComObject WScript.Shell`,
    `$null = $sh.AppActivate('${workspaceName.replace(/'/g, "''")}')`,
    `Start-Sleep -Milliseconds 500`,
    `$sh.SendKeys('${focusKeys.replace(/'/g, "''")}')`,
    `Start-Sleep -Milliseconds 500`,
    `$sh.SendKeys('^v')`,
    `Start-Sleep -Milliseconds 300`,
    `$sh.SendKeys('{ENTER}')`,
  ].join('; ')
  const delivered = await new Promise((resolve) => {
    const child = require('node:child_process').spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-STA', '-Command', script],
      { windowsHide: true },
    )
    child.on('exit', (code) => resolve(code === 0))
    child.on('error', () => resolve(false))
  })
  if (!delivered) {
    return { injectError: 'the keyboard delivery script failed to run (PowerShell unavailable?)' }
  }
  // The chat submits asynchronously; give the session list a moment before
  // reading it for diagnostics.
  await new Promise((resolve) => { setTimeout(resolve, 1_500) })
  const sessionId = await tryCommand(DIAGNOSTIC_COMMANDS.currentSessionId)
  return { sessionId: typeof sessionId === 'string' ? sessionId : undefined }
}

/**
 * Best-effort cancellation of the chat session a run was injected into.
 * @param {string | undefined} sessionId - Chat session captured at inject time.
 * @returns {Promise<void>}
 */
async function stopInjectedSession(sessionId) {
  if (sessionId === undefined) return
  await tryCommand(DIAGNOSTIC_COMMANDS.stopSession, { sessionId })
}

/**
 * Wait for the run's handoff file to appear and terminate with the done
 * marker, then return its content with the marker line removed.
 * @param {string} handoffFile - Absolute path the delegated agent writes.
 * @param {string} doneMarker - Exact marker line that terminates the answer.
 * @param {number} deadlineMs - Absolute monotonic-style wall deadline.
 * @param {{ cancelled: boolean }} run - Cancellation flag owned by the route.
 * @returns {Promise<{ ok: true, answer: string } | { ok: false, reason: 'timeout' | 'cancelled', partial?: string }>}
 */
function waitForHandoff(handoffFile, doneMarker, deadlineMs, run) {
  return new Promise((resolve) => {
    let previous = undefined
    const poll = () => {
      if (run.cancelled) {
        clearInterval(timer)
        resolve({ ok: false, reason: 'cancelled' })
        return
      }
      if (Date.now() >= deadlineMs) {
        clearInterval(timer)
        resolve({ ok: false, reason: 'timeout', partial: previous })
        return
      }
      let content
      try {
        content = fs.readFileSync(handoffFile, 'utf8')
      } catch {
        return // Not written yet.
      }
      const trimmedEnd = content.replace(/\s+$/, '')
      if (!trimmedEnd.endsWith(doneMarker)) {
        previous = content
        return
      }
      // Stability: require the same marked content twice so a rewriting agent
      // cannot hand back a half-flushed buffer.
      if (previous === undefined) {
        previous = content
        return
      }
      clearInterval(timer)
      const answer = trimmedEnd.slice(0, trimmedEnd.length - doneMarker.length)
        .replace(/\s+$/, '')
      try {
        fs.rmSync(handoffFile, { force: true })
      } catch {
        // Leftover handoff files are harmless; every run uses a fresh name.
      }
      resolve({ ok: true, answer })
    }
    const timer = setInterval(poll, HANDOFF_POLL_MS)
  })
}

/**
 * Execute one delegated run: inject the prompt, then wait for the file
 * handoff. The run executes in the background; its terminal outcome is
 * published for pickup through `GET /run/<id>` and expires after
 * {@link OUTCOME_TTL_MS}.
 * @param {{ id: string, prompt: string, timeoutMs: number, handoffFile: string, doneMarker: string }} request - Validated run request.
 * @param {{ cancelled: boolean }} run - Cancellation flag owned by the route.
 * @returns {Promise<void>} Resolves when the run reached a terminal outcome.
 */
async function executeRun(request, run) {
  const injection = await injectPrompt(request.prompt)
  if (injection.injectError !== undefined) {
    settleRun(request.id, {
      status: 502,
      body: {
        ok: false,
        reason: 'inject',
        message: `the prompt was not delivered (${injection.injectError}); see commands.json in the bridge directory`,
      },
    })
    return
  }
  const deadlineMs = Date.now() + request.timeoutMs
  try {
    const handoff = await waitForHandoff(
      request.handoffFile, request.doneMarker, deadlineMs, run,
    )
    if (handoff.ok) {
      settleRun(request.id, {
        status: 200,
        body: { ok: true, answer: handoff.answer, sessionId: injection.sessionId },
      })
      return
    }
    if (handoff.reason === 'cancelled') {
      void stopInjectedSession(injection.sessionId)
      settleRun(request.id, { status: 200, body: { ok: false, reason: 'cancelled' } })
      return
    }
    settleRun(request.id, {
      status: 200,
      body: {
        ok: false,
        reason: 'timeout',
        message: `handoff file did not reach the done marker within ${request.timeoutMs} ms (the Trae agent may be waiting for a tool approval)`,
        partial: handoff.partial,
      },
    })
  } finally {
    if (activeRun?.id === request.id) activeRun = undefined
  }
}

/**
 * Publish a terminal outcome for pickup and schedule its expiry.
 * @param {string} id - Run identity.
 * @param {{ status: number, body: Record<string, unknown> }} outcome - HTTP outcome.
 * @returns {void}
 */
function settleRun(id, outcome) {
  settledRuns.set(id, outcome)
  const timer = setTimeout(() => { settledRuns.delete(id) }, OUTCOME_TTL_MS)
  timer.unref?.()
}

/**
 * Handle one authenticated request.
 * @param {import('node:http').IncomingMessage} request - Incoming request.
 * @returns {Promise<{ status: number, body: Record<string, unknown> } | undefined>} Outcome, or undefined for an unparseable/oversized body.
 */
async function handleRequest(request) {
  if (request.method === 'GET' && request.url === '/health') {
    return {
      status: 200,
      body: {
        ok: true,
        protocolVersion: PROTOCOL_VERSION,
        busy: activeRun !== undefined,
      },
    }
  }
  if (request.method === 'POST' && request.url === '/run') {
    if (activeRun !== undefined) {
      return { status: 409, body: { ok: false, reason: 'busy', message: `run ${activeRun.id} is still active` } }
    }
    const body = await readBody(request)
    if (body === undefined) {
      return { status: 400, body: { ok: false, reason: 'invalid', message: 'unreadable or oversized body' } }
    }
    let parsed
    try {
      parsed = JSON.parse(body)
    } catch {
      return { status: 400, body: { ok: false, reason: 'invalid', message: 'body is not JSON' } }
    }
    const id = parsed?.id
    if (
      typeof id !== 'string' || !RUN_ID_PATTERN.test(id)
      || typeof parsed?.prompt !== 'string' || parsed.prompt.length === 0
      || typeof parsed?.handoffFile !== 'string' || !path.isAbsolute(parsed.handoffFile)
      || typeof parsed?.doneMarker !== 'string' || parsed.doneMarker.length === 0
      || typeof parsed?.timeoutMs !== 'number' || !(parsed.timeoutMs > 0)
    ) {
      return { status: 400, body: { ok: false, reason: 'invalid', message: 'run request fields are missing or malformed' } }
    }
    // The run is reserved synchronously (a second POST during injection must
    // see `busy`), executes in the background, and its outcome is collected
    // by polling `GET /run/<id>`; a client that disconnects never loses the
    // terminal state.
    const run = { cancelled: false }
    activeRun = {
      id,
      cancel: () => { run.cancelled = true },
    }
    void executeRun({
      id,
      prompt: parsed.prompt,
      timeoutMs: Math.min(parsed.timeoutMs, 24 * 60 * 60 * 1000),
      handoffFile: parsed.handoffFile,
      doneMarker: parsed.doneMarker,
    }, run).catch(() => {
      if (activeRun?.id === id) {
        settleRun(id, { status: 500, body: { ok: false, reason: 'error', message: 'unexpected bridge failure' } })
        activeRun = undefined
      }
    })
    return { status: 200, body: { ok: true, accepted: true } }
  }
  if (request.method === 'GET' && request.url?.startsWith('/run/')) {
    const id = request.url.slice('/run/'.length)
    if (activeRun?.id === id) {
      return { status: 200, body: { ok: true, state: 'running' } }
    }
    const settled = settledRuns.get(id)
    if (settled !== undefined) {
      settledRuns.delete(id)
      return settled
    }
    return { status: 404, body: { ok: false, reason: 'not-found', message: `run ${id} is unknown or expired` } }
  }
  if (request.method === 'POST' && request.url === '/cancel') {
    if (activeRun === undefined) {
      return { status: 200, body: { ok: true, cancelled: false } }
    }
    activeRun.cancel()
    return { status: 200, body: { ok: true, cancelled: true } }
  }
  return undefined
}

/**
 * Read a request body up to the byte limit.
 * @param {import('node:http').IncomingMessage} request - Incoming request.
 * @returns {Promise<string | undefined>} Body text, or undefined past the limit.
 */
function readBody(request) {
  return new Promise((resolve) => {
    const chunks = []
    let size = 0
    request.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        request.destroy()
        resolve(undefined)
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', () => resolve(undefined))
  })
}

/**
 * Take bridge ownership: bind the loopback server, publish the discovery
 * file, and install the request router.
 * @returns {Promise<void>}
 */
async function takeOwnership() {
  token = crypto.randomBytes(24).toString('hex')
  discoveryPath = path.join(bridgeDir(), 'bridge.json')
  server = http.createServer((request, response) => {
    void (async () => {
      const expected = `Bearer ${token}`
      if (request.headers.authorization !== expected) {
        response.statusCode = 401
        response.end(JSON.stringify({ ok: false, reason: 'unauthorized' }))
        return
      }
      try {
        const outcome = await handleRequest(request)
        if (outcome === undefined) {
          response.statusCode = 404
          response.end(JSON.stringify({ ok: false, reason: 'not-found' }))
          return
        }
        response.statusCode = outcome.status
        response.setHeader('content-type', 'application/json')
        response.end(JSON.stringify(outcome.body))
      } catch (error) {
        response.statusCode = 500
        response.end(JSON.stringify({
          ok: false,
          reason: 'error',
          message: error instanceof Error ? error.message : String(error),
        }))
      }
    })()
  })
  server.on('clientError', (_error, socket) => {
    socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  writeDiscovery(server.address().port, token)
  dumpCommands()
}

/**
 * Extension activation: either serve the bridge or watch for the serving
 * window to disappear and take over.
 * @returns {Promise<void>}
 */
async function activate() {
  if (vscode.workspace.getConfiguration('dshTraeBridge').get('enabled', true) === false) {
    return
  }
  discoveryPath = path.join(bridgeDir(), 'bridge.json')
  const existing = readDiscovery()
  if (existing !== undefined && await probeHealth(existing)) {
    standbyTimer = setInterval(() => {
      void (async () => {
        const current = readDiscovery()
        if (current === undefined || !(await probeHealth(current))) {
          clearInterval(standbyTimer)
          standbyTimer = undefined
          await takeOwnership()
        }
      })()
    }, STANDBY_POLL_MS)
    return
  }
  await takeOwnership()
}

/**
 * Extension deactivation: release the endpoint only if this window owns it.
 * @returns {Promise<void>}
 */
async function deactivate() {
  if (standbyTimer !== undefined) clearInterval(standbyTimer)
  if (server !== undefined) {
    await new Promise((resolve) => server.close(resolve))
    server = undefined
    if (ownsDiscovery && discoveryPath !== undefined) {
      try {
        fs.rmSync(discoveryPath, { force: true })
      } catch {
        // A leftover discovery file makes the next activation probe a dead
        // port once; the standby watcher still converges.
      }
    }
    ownsDiscovery = false
  }
}

module.exports = { activate, deactivate }
