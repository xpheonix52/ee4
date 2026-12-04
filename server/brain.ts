import { db, id, now } from './db.js'
import { getChat, updateChat } from './core.js'
import { runModel } from './ai.js'

/**
 * "Get to know me": read the owner's recent conversations, decide who each person is to them, and how the
 * owner writes to that person, so later drafts sound like the owner talking to *that* person.
 * Results are stored as chat properties (relationship, how_i_write, importance) the owner can correct.
 */
export const RELATIONSHIPS = ['family', 'partner', 'close friend', 'friend', 'colleague', 'staff', 'boss', 'client', 'supplier', 'service provider', 'community', 'other'] as const

export async function buildProfile(numberId: string, model?: string) {
  const chats = db.prepare(`
    SELECT c.id, c.name, c.props, COUNT(m.id) AS n, SUM(m.direction = 'out') AS mine FROM chats c JOIN messages m ON m.chat_id = c.id
    WHERE c.number_id = ? AND c.type = 'dm' AND c.internal = 0 AND m.direction != 'note' AND (m.text != '' OR m.transcript IS NOT NULL)
    GROUP BY c.id HAVING n >= 3 ORDER BY n DESC LIMIT 40`).all(numberId) as any[]
  const results: any[] = []
  for (let i = 0; i < chats.length; i += 8) {
    const batch = chats.slice(i, i + 8)
    const blocks = batch.map((c) => {
      const rows = (db.prepare(`SELECT direction, text, transcript, sent_by FROM messages WHERE chat_id = ? AND direction != 'note' AND (text != '' OR transcript IS NOT NULL) ORDER BY created_at DESC, rowid DESC LIMIT 30`).all(c.id) as any[]).reverse()
      // Only lines the owner actually wrote count as "Me": drafts sent by the manager would teach it its own style.
      const lines = rows.map((m) => `${m.direction === 'in' ? 'Them' : m.sent_by === 'phone' || String(m.sent_by).startsWith('user:') ? 'Me' : 'Assistant'}: ${(m.transcript || m.text).replace(/\s+/g, ' ').slice(0, 200)}`).join('\n')
      return `### chat_id: ${c.id} | name: ${c.name}\n${lines}`
    }).join('\n\n')
    const { text } = await runModel(
      'You map a person\'s WhatsApp relationships so an assistant can write to each contact the way the owner does. Reply with a JSON array only.',
      [{ role: 'user', text: `For each conversation below ("Me" is the owner), work out:
- relationship: one of ${RELATIONSHIPS.join(', ')}
- importance: high, normal or low (promotions, bots and one-off service chats are low)
- how_i_write: in at most 25 words, how the OWNER writes to this person: formality, language and language-mixing, nicknames, greetings, emoji, length. Base it only on "Me" lines; if there are none, write "unknown".
Reply exactly as: [{"chat_id": "...", "relationship": "...", "importance": "...", "how_i_write": "..."}]

${blocks}` }], [], model)
    let parsed: any[] = []
    try { parsed = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)) } catch { /* skip a batch the model garbled */ }
    for (const p of Array.isArray(parsed) ? parsed : []) {
      const c = batch.find((x) => x.id === p?.chat_id)
      if (!c) continue
      const chat = getChat(c.id)
      const props = { ...chat.props }
      // Anything the owner set by hand wins over a guess.
      if (!props.relationship_by_owner) props.relationship = (RELATIONSHIPS as readonly string[]).includes(p.relationship) ? p.relationship : 'other'
      props.importance = ['high', 'normal', 'low'].includes(p.importance) ? p.importance : 'normal'
      if (p.how_i_write && p.how_i_write !== 'unknown' && !props.how_i_write_by_owner) props.how_i_write = String(p.how_i_write).slice(0, 200)
      updateChat(c.id, { props })
      results.push({ name: c.name, relationship: props.relationship, importance: props.importance })
    }
  }
  return results
}

/** Plain summary of the scan for the owner, grouped by relationship. */
export function profileSummary(results: { name: string; relationship: string; importance: string }[]) {
  if (!results.length) return "I couldn't find enough conversations yet to learn who's who. Once a few more chats come in, ask me to *get to know me* again."
  const groups: Record<string, string[]> = {}
  for (const r of results) (groups[r.relationship] ||= []).push(r.importance === 'high' ? `*${r.name}*` : r.name)
  const order = [...RELATIONSHIPS]
  const lines = Object.entries(groups).sort((a, b) => order.indexOf(a[0] as any) - order.indexOf(b[0] as any)).map(([k, v]) => `• ${k[0].toUpperCase()}${k.slice(1)}: ${v.slice(0, 8).join(', ')}${v.length > 8 ? ` +${v.length - 8} more` : ''}`)
  return `I've read your recent chats and learned how you talk to ${results.length} people.\n\n${lines.join('\n')}\n---\nAnything wrong? Just tell me, e.g. "Nervin is staff" or "Aisha is my sister".`
}

// ---------- tasks you hand to someone, which the manager follows up ----------
export type Task = { id: string; number_id: string; chat_id: string; title: string; due_at: number | null; every_ms: number; next_check_at: number; status: string; followups: number; max_followups: number; created_at: number; updated_at: number }
db.exec(`CREATE TABLE IF NOT EXISTS manager_tasks (
  id TEXT PRIMARY KEY, number_id TEXT NOT NULL, chat_id TEXT NOT NULL, title TEXT NOT NULL, due_at INTEGER, every_ms INTEGER NOT NULL,
  next_check_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'open', followups INTEGER NOT NULL DEFAULT 0, max_followups INTEGER NOT NULL DEFAULT 3,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`)
export const taskView = (t: any) => t && ({ ...t, chat_name: getChat(t.chat_id)?.name || 'Unknown' })
export function addTask(numberId: string, chatId: string, title: string, opts: { dueAt?: number | null; everyHours?: number } = {}) {
  const floor = Number(process.env.TASK_MIN_HOURS || 1)
  const every = Math.min(168, Math.max(floor, Number(opts.everyHours) || 24)) * 3_600_000
  const t = { id: id('tsk'), first: opts.dueAt && opts.dueAt > now() ? Math.min(opts.dueAt, now() + every) : now() + every }
  db.prepare('INSERT INTO manager_tasks(id, number_id, chat_id, title, due_at, every_ms, next_check_at, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(t.id, numberId, chatId, title.slice(0, 300), opts.dueAt || null, every, t.first, now(), now())
  return getTask(t.id)
}
export const getTask = (taskId: string) => taskView(db.prepare('SELECT * FROM manager_tasks WHERE id = ?').get(taskId))
export const listTasks = (numberId: string, status = 'open') => (db.prepare('SELECT * FROM manager_tasks WHERE number_id = ? AND status = ? ORDER BY COALESCE(due_at, next_check_at)').all(numberId, status) as any[]).map(taskView)
export function setTaskStatus(taskId: string, status: 'open' | 'done' | 'cancelled') {
  db.prepare('UPDATE manager_tasks SET status = ?, updated_at = ? WHERE id = ?').run(status, now(), taskId)
  return getTask(taskId)
}
export const dueTasks = (numberId: string) => (db.prepare(`SELECT * FROM manager_tasks WHERE number_id = ? AND status = 'open' AND next_check_at <= ?`).all(numberId, now()) as any[]).map(taskView)
export function taskChecked(taskId: string, followedUp: boolean) {
  db.prepare('UPDATE manager_tasks SET followups = followups + ?, next_check_at = ? + every_ms, updated_at = ? WHERE id = ?').run(followedUp ? 1 : 0, now(), now(), taskId)
  return getTask(taskId)
}
