import { db, id, now, getSetting, token, inBusinessHours, localNow } from './db.js'
export { localNow }
import { emit, type AppEvent } from './bus.js'
import { addLabel, addNote, assignChat, autoReplyLimitReached, createTicket, getChat, getNumber, isPrivateNumber, removeLabel, sendMessage, setFlag, updateChat, updateTicket } from './core.js'
import { agentReply, generate } from './ai.js'

export const TRIGGERS = ['message.received', 'message.sent', 'message.reaction', 'chat.waiting', 'chat.quiet', 'chat.created', 'ticket.created', 'ticket.updated', 'webhook', 'schedule'] as const
export type Condition = { field: string; op: string; value?: string }
export type Action = { type: string; [k: string]: any }
export type Automation = {
  id: string; name: string; enabled: boolean; trigger: { type: string; time?: string; days?: number[]; minutes?: number; hours?: number }
  conditions: Condition[]; match: 'all' | 'any'; actions: Action[]; cooldown_minutes: number; hook_token: string; run_count: number; created_at: number
}

export function automationView(r: any): Automation {
  return { ...r, enabled: !!r.enabled, trigger: JSON.parse(r.trigger), conditions: JSON.parse(r.conditions), actions: JSON.parse(r.actions) }
}
export const listAutomations = () => (db.prepare('SELECT * FROM automations ORDER BY created_at DESC').all() as any[]).map(automationView)
export const getAutomation = (autoId: string) => {
  const r = db.prepare('SELECT * FROM automations WHERE id = ?').get(autoId)
  return r ? automationView(r) : null
}
export function saveAutomation(input: Partial<Automation> & { name: string }, autoId?: string) {
  const cur = autoId ? getAutomation(autoId) : null
  const a = {
    name: input.name, enabled: input.enabled ?? cur?.enabled ?? true, trigger: input.trigger ?? cur?.trigger ?? { type: 'message.received' },
    conditions: input.conditions ?? cur?.conditions ?? [], match: input.match ?? cur?.match ?? 'all', actions: input.actions ?? cur?.actions ?? [],
    cooldown_minutes: Number(input.cooldown_minutes ?? cur?.cooldown_minutes ?? 0) || 0,
  }
  if (cur) {
    db.prepare('UPDATE automations SET name=?, enabled=?, trigger=?, conditions=?, match=?, actions=?, cooldown_minutes=? WHERE id=?')
      .run(a.name, a.enabled ? 1 : 0, JSON.stringify(a.trigger), JSON.stringify(a.conditions), a.match, JSON.stringify(a.actions), a.cooldown_minutes, cur.id)
    return getAutomation(cur.id)!
  }
  const newId = id('aut')
  db.prepare('INSERT INTO automations(id, name, enabled, trigger, conditions, match, actions, cooldown_minutes, hook_token, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(newId, a.name, a.enabled ? 1 : 0, JSON.stringify(a.trigger), JSON.stringify(a.conditions), a.match, JSON.stringify(a.actions), a.cooldown_minutes, token(12), now())
  return getAutomation(newId)!
}

// ---------- templating & conditions ----------
const lookup = (ctx: any, path: string) => path.trim().split('.').reduce((o, k) => (o == null ? undefined : o[k]), ctx)
export function render(tpl: unknown, ctx: any): string {
  return String(tpl ?? '').replace(/\{\{([^}]+)\}\}/g, (_, p) => {
    const v = lookup(ctx, p)
    return v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
  })
}


function test(c: Condition, ctx: any) {
  const raw = c.field === 'time.business_hours' ? inBusinessHours() : c.field === 'chat.labels' ? (ctx.chat?.labels || []).map((l: any) => l.name).join(',') : lookup(ctx, c.field)
  const actual = String(raw ?? '').toLowerCase()
  const expected = render(c.value, ctx).toLowerCase().trim()
  const list = expected.split(',').map((s) => s.trim()).filter(Boolean)
  switch (c.op) {
    case 'contains': return list.some((v) => actual.includes(v))
    case 'not_contains': return !list.some((v) => actual.includes(v))
    case 'equals': return actual === expected
    case 'not_equals': return actual !== expected
    case 'starts_with': return actual.startsWith(expected)
    case 'matches': try { return new RegExp(render(c.value, ctx), 'i').test(String(raw ?? '')) } catch { return false }
    case 'is_empty': return actual === ''
    case 'is_not_empty': return actual !== ''
    case 'is_true': return raw === true || actual === 'true' || actual === '1'
    case 'is_false': return !(raw === true || actual === 'true' || actual === '1')
    default: return false
  }
}

// ---------- execution ----------
type Step = { action: string; ok: boolean; detail: string }

async function runAction(a: Action, ctx: any, auto: Automation, state: { replied: boolean }): Promise<string> {
  const chatId: string | undefined = a.chat_id || ctx.chat?.id
  // Team automations never act on a private number, whatever chat a step names.
  if (chatId && isPrivateNumber(getChat(chatId)?.number_id)) throw new Error('This step targets a private chat, which automations may not touch')
  const needChat = () => { if (!chatId) throw new Error('This action needs a chat, but the trigger has none. Pick a target chat.'); return chatId }
  switch (a.type) {
    case 'send_message': {
      if (ctx.message && autoReplyLimitReached(needChat())) throw new Error('Skipped: too many automatic replies in a row in this chat (possible bot loop)')
      const text = render(a.text, ctx)
      await sendMessage({ chatId: needChat(), text, sentBy: `automation:${auto.id}`, senderName: auto.name }).done
      state.replied = true
      return `Sent: ${text.slice(0, 80)}`
    }
    case 'ai_reply': {
      if (autoReplyLimitReached(needChat())) throw new Error('Skipped: too many automatic replies in a row in this chat (possible bot loop)')
      const { text } = await agentReply(needChat())
      if (text) await sendMessage({ chatId: needChat(), text, sentBy: 'ai', senderName: getSetting('ai').agentName }).done
      state.replied = true
      return `AI replied: ${text.slice(0, 80)}`
    }
    case 'ai_generate': {
      const out = await generate(render(a.prompt, ctx), { chatId: ctx.chat?.id, useKnowledge: !!a.use_knowledge })
      ctx.ai = { ...(ctx.ai || {}), output: out, [a.save_as || 'output']: out }
      return `AI output: ${out.slice(0, 120)}`
    }
    case 'add_label': addLabel(needChat(), render(a.label, ctx)); return `Label added: ${render(a.label, ctx)}`
    case 'remove_label': removeLabel(needChat(), render(a.label, ctx)); return `Label removed: ${render(a.label, ctx)}`
    case 'assign': assignChat(needChat(), a.user_id || 'round_robin'); return `Assigned to ${a.user_id || 'next available teammate'}`
    case 'set_chat_status': updateChat(needChat(), { status: a.status === 'closed' ? 'closed' : 'open' }); return `Chat marked ${a.status}`
    case 'set_ai_mode': updateChat(needChat(), { ai_mode: ['on', 'off', 'default'].includes(a.mode) ? a.mode : 'default' }); return `AI agent set to ${a.mode}`
    case 'add_note': addNote(needChat(), render(a.text, ctx), auto.name); return 'Note added'
    case 'create_ticket': {
      const t = createTicket({ chatId: chatId ?? null, messageId: ctx.message?.id, title: render(a.title || '{{message.text}}', ctx) || 'New ticket', description: render(a.description, ctx), priority: a.priority, createdBy: `automation:${auto.id}` })
      ctx.ticket = t
      return `Created ticket #${t.seq}`
    }
    case 'update_ticket': {
      const t = ctx.ticket || (chatId ? db.prepare('SELECT * FROM tickets WHERE chat_id = ? ORDER BY created_at DESC LIMIT 1').get(chatId) : null)
      if (!t) throw new Error('No ticket to update for this chat')
      const patch: any = {}
      if (['open', 'in_progress', 'resolved'].includes(a.status)) patch.status = a.status
      if (['low', 'medium', 'high', 'urgent'].includes(a.priority)) patch.priority = a.priority
      ctx.ticket = updateTicket(t.id, patch)
      return `Ticket #${t.seq} updated`
    }
    case 'flag_message': {
      if (!ctx.message?.id) throw new Error('There is no message to flag for this trigger')
      setFlag(ctx.message.id, a.flagged !== 'no')
      return a.flagged === 'no' ? 'Message unflagged' : 'Message flagged'
    }
    case 'set_property': {
      const key = render(a.key, ctx).trim()
      if (!key) throw new Error('Property name is required')
      updateChat(needChat(), { props: { ...(getChat(needChat())?.props || {}), [key]: render(a.value, ctx) } })
      return `Set ${key}`
    }
    case 'http_request': {
      const method = (a.method || 'POST').toUpperCase()
      let headers: Record<string, string> = { 'content-type': 'application/json' }
      try { headers = { ...headers, ...JSON.parse(render(a.headers || '{}', ctx)) } } catch { throw new Error('Headers must be valid JSON') }
      const body = method === 'GET' ? undefined : a.body ? render(a.body, ctx) : JSON.stringify({ automation: auto.name, message: ctx.message, chat: ctx.chat, ticket: ctx.ticket })
      const res = await fetch(render(a.url, ctx), { method, headers, body, signal: AbortSignal.timeout(20000) })
      const text = await res.text()
      let json: any
      try { json = JSON.parse(text) } catch { /* not JSON */ }
      ctx.http = { status: res.status, body: text.slice(0, 4000), json }
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return `HTTP ${res.status}`
    }
    case 'wait': await new Promise((r) => setTimeout(r, Math.min(Number(a.seconds) || 0, 300) * 1000)); return `Waited ${a.seconds}s`
    default: throw new Error(`Unknown action: ${a.type}`)
  }
}

export async function executeAutomation(auto: Automation, ctx: any, summary: string) {
  const steps: Step[] = []
  const state = { replied: false }
  let status = 'success'
  for (const a of auto.actions) {
    try { steps.push({ action: a.type, ok: true, detail: await runAction(a, ctx, auto, state) }) }
    catch (e: any) { steps.push({ action: a.type, ok: false, detail: String(e?.message || e) }); status = 'failed'; break }
  }
  const runId = id('run')
  db.prepare('INSERT INTO automation_runs(id, automation_id, chat_id, status, summary, log, created_at) VALUES(?,?,?,?,?,?,?)')
    .run(runId, auto.id, ctx.chat?.id ?? null, status, summary.slice(0, 200), JSON.stringify(steps), now())
  db.prepare('UPDATE automations SET run_count = run_count + 1 WHERE id = ?').run(auto.id)
  db.prepare('DELETE FROM automation_runs WHERE automation_id = ? AND id NOT IN (SELECT id FROM automation_runs WHERE automation_id = ? ORDER BY created_at DESC LIMIT 200)').run(auto.id, auto.id)
  emit('automation.run', { automation_id: auto.id, name: auto.name, status, steps })
  return { id: runId, status, steps, replied: state.replied }
}

export function buildContext(data: any) {
  const chat = data.chat || (data.message?.chat_id ? getChat(data.message.chat_id) : null)
  return {
    message: data.message, chat, ticket: data.ticket, webhook: data.webhook, reaction: data.reaction,
    // The contact is the customer: for a message we sent, that is the chat's name, not the teammate who wrote it.
    contact: { name: (data.message?.direction === 'in' && data.message.sender_name) || chat?.name, phone: chat?.phone },
    number: chat ? getNumber(chat.number_id) : undefined,
    workspace: getSetting('workspace'), now: new Date().toISOString(),
  }
}

const claimed = new Map<string, number>()

/** Run every enabled automation matching this event. Returns true when one of them replied in the chat. */
export async function runAutomations(evt: AppEvent) {
  if (!(TRIGGERS as readonly string[]).includes(evt.event)) return false
  if (evt.event === 'message.sent' && /^(automation|ai|broadcast|scheduled|manager)/.test(evt.meta?.sentBy || '')) return false
  // Tickets raised from a reaction attach to the chat's open ticket instead of piling up duplicates.
  if (evt.event === 'ticket.created' && /^automation:/.test(evt.data.ticket?.created_by || '')) return false
  // Team automations never act on a private (personal) number.
  const evtChat = evt.data.chat || (evt.data.message?.chat_id ? getChat(evt.data.message.chat_id) : evt.data.ticket?.chat_id ? getChat(evt.data.ticket.chat_id) : null)
  if (isPrivateNumber(evtChat?.number_id)) return false
  let replied = false
  for (const auto of listAutomations()) {
    if (!auto.enabled || auto.trigger.type !== evt.event) continue
    // One broken rule must never stop the others, or the AI agent, from running.
    try {
      const ctx = buildContext(evt.data)
      const results = auto.conditions.map((c) => test(c, ctx))
      const pass = !results.length || (auto.match === 'any' ? results.some(Boolean) : results.every(Boolean))
      if (!pass) continue
      if (auto.cooldown_minutes && ctx.chat) {
        const key = `${auto.id}:${ctx.chat.id}`
        const window = auto.cooldown_minutes * 60_000
        const last = db.prepare('SELECT created_at FROM automation_runs WHERE automation_id = ? AND chat_id = ? ORDER BY created_at DESC LIMIT 1').get(auto.id, ctx.chat.id) as any
        if ((last && now() - last.created_at < window) || now() - (claimed.get(key) || 0) < window) continue
        claimed.set(key, now()) // claim before the first await, so a burst of messages cannot slip through
      }
      const r = await executeAutomation(auto, ctx, `${evt.event}: ${ctx.message?.text || ctx.ticket?.title || ctx.chat?.name || ''}`)
      replied ||= r.replied
    } catch (e) {
      console.error(`[automation] "${auto.name}" crashed`, e)
    }
  }
  return replied
}

/**
 * Time-based triggers, checked by the scheduler:
 *  - chat.waiting: the customer wrote last and nobody has answered for N minutes.
 *  - chat.quiet:   we wrote last and the customer has been silent for N hours.
 * Each fires once per "last message", so nothing repeats until the conversation moves on.
 */
export async function runTimedAutomations() {
  for (const auto of listAutomations()) {
    if (!auto.enabled || (auto.trigger.type !== 'chat.waiting' && auto.trigger.type !== 'chat.quiet')) continue
    const waiting = auto.trigger.type === 'chat.waiting'
    const ms = waiting ? (Number(auto.trigger.minutes) || 30) * 60_000 : (Number(auto.trigger.hours) || 24) * 3_600_000
    const rows = db.prepare(`
      SELECT m.* FROM chats c JOIN numbers n ON n.id = c.number_id AND (n.owner_ids IS NULL OR n.owner_ids = '[]') JOIN messages m ON m.id = (SELECT id FROM messages WHERE chat_id = c.id AND direction != 'note' ORDER BY created_at DESC, rowid DESC LIMIT 1)
      WHERE c.status = 'open' AND c.internal = 0 AND m.direction = ? AND m.status != 'failed' AND m.created_at <= ? AND m.created_at >= ?
        AND COALESCE(m.sent_by, '') != ?
        AND NOT EXISTS (SELECT 1 FROM automation_runs r WHERE r.automation_id = ? AND r.chat_id = c.id AND r.created_at >= m.created_at)
      LIMIT 50`).all(waiting ? 'in' : 'out', now() - ms, Math.max(auto.created_at - ms, now() - 30 * 86_400_000), `automation:${auto.id}`, auto.id) as any[]
    for (const m of rows) {
      try {
        const ctx = buildContext({ message: m })
        const results = auto.conditions.map((c) => test(c, ctx))
        if (results.length && !(auto.match === 'any' ? results.some(Boolean) : results.every(Boolean))) continue
        await executeAutomation(auto, ctx, `${waiting ? 'waiting for a reply' : 'customer went quiet'}: ${ctx.chat?.name || ''}`)
      } catch (e) { console.error(`[automation] "${auto.name}" crashed`, e) }
    }
  }
}

/** Sensible defaults for a new workspace. Only the one that never messages a customer starts switched on. */
export function seedStarterAutomations() {
  const starters: (Partial<Automation> & { name: string })[] = [
    { name: 'Flag chats waiting over 30 minutes', enabled: true, trigger: { type: 'chat.waiting', minutes: 30 }, conditions: [{ field: 'chat.type', op: 'equals', value: 'dm' }], actions: [{ type: 'add_label', label: 'Waiting on us' }, { type: 'add_note', text: 'No reply for 30 minutes. Someone please pick this up.' }] },
    { name: 'Follow up when a customer goes quiet for a day', enabled: false, trigger: { type: 'chat.quiet', hours: 24 }, conditions: [{ field: 'chat.type', op: 'equals', value: 'dm' }], actions: [{ type: 'send_message', text: 'Hi {{contact.name}}, just checking in. Is there anything else we can help you with?' }] },
    { name: 'Away message outside business hours', enabled: false, cooldown_minutes: 480, trigger: { type: 'message.received' }, conditions: [{ field: 'time.business_hours', op: 'is_false' }, { field: 'chat.type', op: 'equals', value: 'dm' }], actions: [{ type: 'send_message', text: 'Thanks for your message! We are closed right now and will reply when we are back.' }] },
    { name: 'Close chats after 7 quiet days', enabled: false, trigger: { type: 'chat.quiet', hours: 168 }, actions: [{ type: 'set_chat_status', status: 'closed' }] },
  ]
  for (const a of starters.reverse()) saveAutomation(a)
}
