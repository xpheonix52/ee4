import fs from 'node:fs'
import { db, getSetting } from './db.js'
import { emit } from './bus.js'
import { aiConfig, aiConfigured } from './ai.js'
import { getChat, getMessage, messageView } from './core.js'

/**
 * Voice notes to text. With an OpenRouter key this uses Whisper through OpenRouter (handles WhatsApp's
 * ogg/opus audio and 99 languages, including mixed ones); with an OpenAI key, OpenAI's own Whisper.
 */
export async function transcribe(buffer: Buffer, mime: string): Promise<string> {
  if (!aiConfigured()) throw new Error('No AI key set up')
  const cfg = aiConfig()
  if (cfg.provider !== 'openai') throw new Error('Voice notes need an OpenRouter or OpenAI key (Anthropic has no speech-to-text)')
  const format = /ogg|opus/.test(mime) ? 'ogg' : /mpeg|mp3/.test(mime) ? 'mp3' : /mp4|m4a|aac/.test(mime) ? 'm4a' : /wav/.test(mime) ? 'wav' : /webm/.test(mime) ? 'webm' : 'ogg'
  let res: Response
  if (/api\.openai\.com/.test(cfg.baseUrl)) {
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(buffer)], { type: mime.split(';')[0] }), `voice.${format}`)
    form.append('model', 'whisper-1')
    res = await fetch(`${cfg.baseUrl}/audio/transcriptions`, { method: 'POST', headers: { authorization: `Bearer ${cfg.apiKey}` }, body: form, signal: AbortSignal.timeout(120_000) })
  } else {
    res = await fetch(`${cfg.baseUrl}/audio/transcriptions`, {
      method: 'POST', headers: { authorization: `Bearer ${cfg.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: getSetting('web').transcriptionModel || 'openai/whisper-large-v3-turbo', input_audio: { data: buffer.toString('base64'), format } }),
      signal: AbortSignal.timeout(120_000),
    })
  }
  const body = await res.text()
  if (!res.ok) throw new Error(`Transcription failed (HTTP ${res.status}): ${body.slice(0, 200)}`)
  const text = String(JSON.parse(body).text || '').trim()
  if (!text) throw new Error('The voice note had no speech in it')
  return text
}

/** Transcribe a stored voice note once, keep the text with the message, and tell the app. */
export async function transcribeMessage(messageId: string): Promise<string | null> {
  const m = getMessage(messageId)
  if (!m || m.type !== 'audio' || !m.media_path || !fs.existsSync(m.media_path)) return null
  if (m.transcript) return m.transcript
  if (fs.statSync(m.media_path).size > 25 * 1024 * 1024) throw new Error('that voice note is too long for me to listen to')
  const text = await transcribe(fs.readFileSync(m.media_path), m.media_mime || 'audio/ogg')
  db.prepare('UPDATE messages SET transcript = ? WHERE id = ?').run(text, m.id)
  emit('message.updated', { message: messageView(getMessage(m.id)), chat: getChat(m.chat_id) })
  return text
}

// ---------- the web: search and read pages (Firecrawl; works without a key, a key raises the limits) ----------
function firecrawl(path: string, body: any) {
  const w = getSetting('web')
  return fetch(`${(w.firecrawlUrl || 'https://api.firecrawl.dev').replace(/\/+$/, '')}${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(w.firecrawlKey ? { authorization: `Bearer ${w.firecrawlKey}` } : {}) },
    body: JSON.stringify(body), signal: AbortSignal.timeout(45_000),
  })
}
export async function webSearch(query: string, limit = 5): Promise<string> {
  const res = await firecrawl('/v2/search', { query, limit: Math.min(Math.max(limit, 1), 20) })
  const body: any = await res.json().catch(() => ({}))
  if (!res.ok || body.success === false) throw new Error(`Web search failed: ${body.error || `HTTP ${res.status}`}`)
  const hits: any[] = Array.isArray(body.data) ? body.data : body.data?.web || []
  if (!hits.length) return 'No results.'
  return hits.map((h, i) => `${i + 1}. ${h.title || h.url}\n${h.url}\n${String(h.description || h.markdown || '').replace(/\s+/g, ' ').slice(0, 500)}`).join('\n\n')
}
export async function readPage(url: string): Promise<string> {
  if (!/^https?:\/\//i.test(url)) throw new Error('Give a full web address starting with http')
  const res = await firecrawl('/v2/scrape', { url, formats: ['markdown'], onlyMainContent: true })
  const body: any = await res.json().catch(() => ({}))
  if (!res.ok || body.success === false) throw new Error(`Could not read that page: ${body.error || `HTTP ${res.status}`}`)
  return String(body.data?.markdown || '').slice(0, 12_000) || 'The page had no readable text.'
}
