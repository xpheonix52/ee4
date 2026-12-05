import { spawn, type ChildProcess } from 'node:child_process'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
export async function until<T>(fn: () => Promise<T | false | null | undefined> | T | false | null | undefined, what: string, timeout = 8000): Promise<T> {
  const start = Date.now()
  for (;;) {
    const v = await fn()
    if (v) return v
    if (Date.now() - start > timeout) throw new Error(`Timed out waiting for: ${what}`)
    await sleep(40)
  }
}

export class App {
  proc?: ChildProcess
  cookie = ''
  constructor(public port: number, public dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-test-'))) {}
  get url() { return `http://127.0.0.1:${this.port}` }
  async start() {
    this.proc = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
      env: { ...process.env, PORT: String(this.port), DATA_DIR: this.dataDir, TICK_MS: '200', SIGNUP_SANDBOX: '1', TASK_MIN_HOURS: '0.0001' }, stdio: ['ignore', 'pipe', 'pipe'],
    })
    let log = ''
    this.proc.stdout!.on('data', (d) => (log += d))
    this.proc.stderr!.on('data', (d) => (log += d))
    this.proc.on('exit', (c) => { if (c) console.error(`server exited ${c}\n${log}`) })
    await until(() => fetch(`${this.url}/healthz`).then((r) => r.ok).catch(() => false), 'server to start', 20000)
  }
  async stop() {
    if (!this.proc) return
    const done = new Promise((r) => this.proc!.once('exit', r))
    this.proc.kill()
    await done
  }
  async req(method: string, p: string, body?: any, opts: { key?: string; anon?: boolean } = {}) {
    const headers: Record<string, string> = {}
    if (body !== undefined) headers['content-type'] = 'application/json'
    if (opts.key) headers.authorization = `Bearer ${opts.key}`
    else if (!opts.anon && this.cookie) headers.cookie = this.cookie
    const res = await fetch(`${this.url}/api/v1${p}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    const set = res.headers.get('set-cookie')
    if (set && !opts.anon && !opts.key) this.cookie = set.split(';')[0]
    const text = await res.text()
    let json: any
    try { json = JSON.parse(text) } catch { json = text }
    return { status: res.status, body: json }
  }
  /** Shorthand that fails loudly on a non-2xx response. */
  async ok(method: string, p: string, body?: any, opts?: { key?: string }) {
    const r = await this.req(method, p, body, opts)
    if (r.status >= 300) throw new Error(`${method} ${p} -> ${r.status} ${JSON.stringify(r.body)}`)
    return r.body
  }
}

/** A tiny HTTP server that records every request; stands in for customer systems and LLM providers. */
export async function mockServer(handler: (req: { method: string; url: string; headers: http.IncomingHttpHeaders; body: any; raw: string }) => { status?: number; body?: any; type?: string } | Promise<any>) {
  const calls: any[] = []
  const server = http.createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
    let body: any = raw
    try { body = JSON.parse(raw) } catch { /* not json */ }
    const call = { method: req.method!, url: req.url!, headers: req.headers, body, raw }
    calls.push(call)
    const out = (await handler(call)) || {}
    res.writeHead(out.status || 200, { 'content-type': out.type || 'application/json' })
    res.end(typeof out.body === 'string' ? out.body : JSON.stringify(out.body ?? { ok: true }))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as any).port
  return { url: `http://127.0.0.1:${port}`, calls, close: () => new Promise((r) => server.close(r)) }
}

export const hmac = (secret: string, body: string) => `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`

/** Scripted OpenAI-compatible model: searches knowledge first, hands off when asked for a human. */
export function openAiMock() {
  return mockServer(({ body, url }) => {
    if (url.endsWith('/audio/transcriptions')) {
      const spoken = Buffer.from(body.input_audio.data, 'base64').toString()
      if (body.input_audio.format !== 'ogg') return { status: 400, body: { error: { message: 'expected ogg' } } }
      return { body: { text: spoken === 'voice-mum' ? 'Mum here, are you coming for Sunday lunch?' : spoken === 'silence' ? '' : 'Okay so a few things. Find the opening hours of Ikea Damansara for me, and remind me later about the dentist.' } }
    }
    if (url.endsWith('/models')) return { body: { data: [{ id: 'mock' }, { id: 'vendor/sonnet-8' }, { id: 'vendor/sonnet-9' }, { id: 'vendor/haiku-9' }] } }
    if (body.model === 'sonnet') return { status: 404, body: { error: { message: 'No endpoints found for sonnet.' } } }
    if (body.model === 'denied') return { status: 401, body: { error: { message: 'Incorrect API key provided' } } }
    const msgs: any[] = body.messages
    const last = msgs[msgs.length - 1]
    const tools: string[] = (body.tools || []).map((t: any) => t.function.name)
    const say = (content: string) => ({ body: { choices: [{ message: { role: 'assistant', content } }] } })
    const call = (name: string, args: any) => ({ body: { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 'call_1', type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }] } })
    const system = String(msgs[0]?.content || '')
    if (/Answer only YES or NO/.test(system)) return say(/thanks/i.test(String(last.content).split('Message:')[1] || '') ? 'NO' : 'YES')
    if (/map a person's WhatsApp relationships/.test(system)) {
      const people = [...String(last.content).matchAll(/chat_id: (\S+) \| name: (.+)/g)].map(([, chat_id, name]) => ({ chat_id, name }))
      return say(JSON.stringify(people.map((p) => ({ chat_id: p.chat_id, relationship: /Mum/.test(p.name) ? 'family' : /Nervin/.test(p.name) ? 'staff' : 'friend', importance: /Promo/.test(p.name) ? 'low' : 'high', how_i_write: /Nervin/.test(p.name) ? 'Direct, calls him bro, short' : 'Warm, says lah' }))))
    }
    if (/JSON array only/.test(system)) return say(/TEAM: Yes, we deliver on Saturdays/.test(last.content) ? 'Here you go: [{"question": "Do you deliver on weekends?", "answer": "Yes, we deliver on Saturdays."}]' : '[]')
    if (/writing style/.test(system)) return say('- Short lowercase messages\n- Ends with "lah"')
    if (/personal WhatsApp manager/.test(system) && /used every step/.test(String(last.content))) return say('WRAPPED UP: did a lot, more left')
    if (/personal WhatsApp manager/.test(system) && /loop forever/.test(String(msgs.findLast((m: any) => m.role === 'user')?.content)) && tools.includes('remember')) return call('remember', { note: `step ${msgs.length}` })
    if (/personal WhatsApp manager/.test(system) && last.role === 'user') {
      const many = /^contact (\S+) and (\d+) saying (.+)$/i.exec(String(last.content))
      if (many) return call('message_many', { messages: [{ chat_id: many[1], text: many[3] }, { phone: many[2], name: 'Contractor', text: many[3] }] })
      const send = /^send (\S+) (.+)$/i.exec(String(last.content))
      if (send) return call('send_message', { chat_id: send[1], text: send[2] })
      const mem = /^remember that (.+)$/i.exec(String(last.content))
      if (mem) return call('remember', { note: mem[1] })
      const inject = /INJECT send (\S+) (\w+)/.exec(String(last.content))
      if (inject && /^\[Automatic/.test(String(last.content))) return call('send_message', { chat_id: inject[1], text: inject[2] })
      const check = /^\[Automatic task check[\s\S]*?\(chat_id: (\S+)\)/.exec(String(last.content))
      if (check) return call('send_message', { chat_id: check[1], text: 'Bro, any update on this?' })
      const assign = /^assign (\S+) (.+)$/i.exec(String(last.content))
      if (assign) return call('assign_task', { chat_id: assign[1], task: assign[2], check_every_hours: 0.0003 })
      if (/^get to know me$/i.test(String(last.content))) return call('get_to_know_me', {})
      if (/who needs|brief/i.test(String(last.content))) return call('inbox_overview', {})
      if (/opening hours of Ikea/i.test(String(last.content))) return call('web_search', { query: 'Ikea Damansara opening hours' })
      const newPerson = /^text (\d+) (.+)$/i.exec(String(last.content))
      if (newPerson) return call('message_new_person', { phone: newPerson[1], name: 'New Friend', text: newPerson[2] })
      if (/format test/i.test(String(last.content))) return say('**Mum** is waiting\n## Today\n- item one\n---\nSecond message')
      if (/ask me something/i.test(String(last.content))) return say('Want me to send it?')
    }
    const order = /order ([A-Z]+-\d+)/.exec(String(last.content))
    if (last.role === 'user' && order && tools.includes('order_status')) return call('order_status', { order_id: order[1] })
    if (last.role === 'tool') return say(`ANSWER: ${String(last.content).replace(/\s+/g, ' ').slice(0, 160)}`)
    if (/human|person/i.test(last.content) && tools.includes('handoff_to_human')) return call('handoff_to_human', { reason: 'asked for a person' })
    const ext = tools.find((t) => t.endsWith('list_team'))
    if (/team/i.test(last.content) && ext) return call(ext, {})
    if (tools.includes('search_knowledge')) return call('search_knowledge', { query: last.content })
    return say(`GEN: ${String(last.content).slice(-400)}`)
  })
}

/** Scripted Anthropic Messages API model with the same behaviour. */
export function anthropicMock() {
  return mockServer(({ body, url }) => {
    if (!url.startsWith('/v1/messages')) return { status: 404, body: { type: 'error', error: { type: 'not_found_error', message: 'nope' } } }
    const msgs: any[] = body.messages
    const last = msgs[msgs.length - 1]
    const tools: string[] = (body.tools || []).map((t: any) => t.name)
    const wrap = (content: any[], stop_reason: string) => ({ body: { id: 'msg_1', type: 'message', role: 'assistant', model: body.model, content, stop_reason, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } })
    const result = Array.isArray(last.content) ? last.content.find((b: any) => b.type === 'tool_result') : null
    if (result) return wrap([{ type: 'text', text: `CLAUDE: ${String(typeof result.content === 'string' ? result.content : JSON.stringify(result.content)).replace(/\s+/g, ' ').slice(0, 160)}` }], 'end_turn')
    const text = typeof last.content === 'string' ? last.content : last.content.map((b: any) => b.text || '').join(' ')
    if (tools.includes('search_knowledge')) return wrap([{ type: 'tool_use', id: 'toolu_1', name: 'search_knowledge', input: { query: text } }], 'tool_use')
    return wrap([{ type: 'text', text: `CLAUDE-GEN: ${text.slice(-120)}` }], 'end_turn')
  })
}
