/**
 * Demo-only local form server: serves the child-written form and records
 * submissions into the workspace so the child agent can read them back.
 *
 * Routes:
 * - `GET /form/<name>` — serves `<workspace>/forms/<name>.html`.
 * - `POST /submit/<name>` — records the JSON body as
 *   `<workspace>/form-submissions/<name>.json` and returns a confirmation page.
 *
 * Configuration comes from the environment (a demo asset, not a shipped
 * plugin): `DSH_DEMO_DIR` selects the workspace (default: process cwd) and
 * `DSH_DEMO_PORT` the listen port (default: 18787).
 *
 * @module demo-form-server
 */

import type { Context } from '@deepseek-ai/cordis'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const name = 'demo-form-server'

const demoDir = process.env.DSH_DEMO_DIR ?? process.cwd()
const formsDir = join(demoDir, 'forms')
const submissionsDir = join(demoDir, 'form-submissions')
const port = Number(process.env.DSH_DEMO_PORT ?? '18787')
/** Request-body ceiling; a demo form never approaches this. */
const MAX_BODY_BYTES = 64 * 1024

/** Read one request body, rejecting oversized bodies with 413. */
function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolveBody, rejectBody) => {
    let size = 0
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        rejectBody(new Error('body too large'))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => { resolveBody(Buffer.concat(chunks).toString('utf8')) })
    request.on('error', rejectBody)
  })
}

/** Answer one routed request; unmatched routes get 404. */
async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? '/', `http://127.0.0.1:${port}`)
  if (request.method === 'GET' && url.pathname.startsWith('/form/')) {
    const name = url.pathname.slice('/form/'.length).replace(/\.html$/, '')
    const html = readFileSync(join(formsDir, `${name}.html`), 'utf8')
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    response.end(html)
    return
  }
  if (request.method === 'POST' && url.pathname.startsWith('/submit/')) {
    const name = url.pathname.slice('/submit/'.length).replace(/[^a-z0-9-]/gi, '')
    if (name === '') {
      response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('bad form name')
      return
    }
    const body = await readBody(request)
    const submission = { receivedAt: new Date().toISOString(), data: JSON.parse(body) }
    const target = join(submissionsDir, `${name}.json`)
    writeFileSync(target, `${JSON.stringify(submission, null, 2)}\n`, 'utf8')
    console.info(`[demo-form-server] submission recorded: ${target}`)
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    response.end('<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;max-width:480px;margin:60px auto">'
      + '<h2>✅ 已收到提交</h2><p>请回到对话里告诉 agent：“表单已提交”。</p></body>')
    return
  }
  response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
  response.end('not found')
}

/** Build the server, prepare the workspace directories, and start listening. */
function startServer(): ReturnType<typeof createServer> {
  mkdirSync(formsDir, { recursive: true })
  mkdirSync(submissionsDir, { recursive: true })
  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      if (!response.headersSent) response.writeHead(message.includes('too large') ? 413 : 400, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end(`demo form server error: ${message}`)
    })
  })
  server.on('error', (error: NodeJS.ErrnoException) => {
    // The composition mounts once per process; an occupied port means another
    // instance already serves the same workspace.
    if (error.code === 'EADDRINUSE') {
      console.info(`[demo-form-server] port ${port} already serving, reusing it`)
      return
    }
    throw error
  })
  server.listen(port, '127.0.0.1', () => {
    console.info(`[demo-form-server] serving forms at http://127.0.0.1:${port}/form/order-form`)
  })
  return server
}

/**
 * Start the form server as a disposable effect: the disposer closes the
 * listener, so the one-shot runner's tree disposal can release the process.
 * @param ctx - the plugin context whose effect scope owns the server.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => {
    const server = startServer()
    return () => {
      server.close()
    }
  }, 'demo-form-server/listen')
}

// Standalone mode: run this file directly (`node --import tsx/esm
// form-server.ts`) to serve forms between one-shot headless runs, where no
// live harness process exists to host the plugin.
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer()
}
