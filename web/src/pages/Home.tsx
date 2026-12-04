import { Link } from 'react-router-dom'
import { CheckCircle2, Circle } from 'lucide-react'
import { api, useData, useLive } from '../api'
import { useEffect, useRef, useState } from 'react'
import { Send } from 'lucide-react'
import { useAction } from '../ui'
import { Page } from '../ui'
import { useApp } from '../App'
import QuickStart from '../QuickStart'

export default function Home() {
  const { me, numbers, users, refresh } = useApp()
  const personal = me?.role === 'personal'
  const stats = useData(personal ? null : '/analytics').data
  const docs = useData<any[]>(personal ? null : '/knowledge').data
  const autos = useData<any[]>(personal ? null : '/automations').data
  const ai = useData(personal ? null : '/ai/settings').data
  const myManager = numbers.find((n) => n.private && n.owner_ids.includes(me?.id) && n.manager.enabled)

  const steps = [
    { done: numbers.length > 0, to: '/numbers', title: 'Connect a WhatsApp number', hint: 'Scan a QR code, or add a sandbox number to try things without a phone.' },
    { done: !!docs?.length, to: '/knowledge', title: 'Add knowledge', hint: 'Paste FAQs or import a web page so the AI agent can answer from it.' },
    { done: !!ai?.has_key, to: '/agent', title: 'Switch on the AI agent', hint: 'Add your model provider key and choose where the agent replies.' },
    { done: !!autos?.length, to: '/automations', title: 'Create an automation', hint: 'Start from a template: auto-replies, ticketing, routing, CRM sync.' },
    { done: users.length > 1, to: '/settings', title: 'Invite your team', hint: 'Give teammates their own login to the shared inbox.' },
  ]
  const remaining = steps.filter((s) => !s.done).length
  const max = Math.max(1, ...(stats?.by_day || []).map((d: any) => d.in + d.out))
  const fmt = (s: number | null) => (s == null ? '–' : s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)}m` : `${(s / 3600).toFixed(1)}h`)

  return (
    <Page title={`Hi ${me?.name?.split(' ')[0] || 'there'}`} subtitle={personal ? 'Your WhatsApp, with an assistant that helps you keep up.' : 'Here is what is happening across your WhatsApp numbers.'}>
      <div className="card mb-6 p-5" data-testid="manager-card">
        <div className="mb-1 font-medium">🤖 Your personal WhatsApp Manager</div>
        {myManager?.status === 'connected' ? (
          <>
            <p className="text-sm text-slate-600">Linked and running on <b>{myManager.name}</b>. Talk to it here, or in WhatsApp in the chat with yourself. It's the same conversation in both places.</p>
            <ManagerChat numberId={myManager.id} />
            <Tasks numberId={myManager.id} />
          </>
        ) : (
          <div className="max-w-md">
            <p className="mb-3 text-sm text-slate-600">Link your own WhatsApp in one step. It stays private to you. Then text your own "Message yourself" chat to ask who needs a reply and have it answer for you.</p>
            <QuickStart onDone={refresh} />
          </div>
        )}
      </div>
      {personal ? null : <>
      {remaining > 0 && (
        <div className="card mb-6 p-5">
          <div className="mb-3 font-medium">Get set up · {steps.length - remaining} of {steps.length} done</div>
          <div className="space-y-1">
            {steps.map((s) => (
              <Link key={s.to + s.title} to={s.to} className="flex items-start gap-3 rounded-lg p-2 hover:bg-slate-50">
                {s.done ? <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-brand-600" /> : <Circle size={20} className="mt-0.5 shrink-0 text-slate-300" />}
                <div>
                  <div className={`text-sm font-medium ${s.done ? 'text-slate-400 line-through' : ''}`}>{s.title}</div>
                  {!s.done && <div className="text-sm text-slate-500">{s.hint}</div>}
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ['Open chats', stats?.open_chats, '/inbox'], ['Unread', stats?.unread_chats, '/inbox'], ['Unassigned', stats?.unassigned_chats, '/inbox'], ['Open tickets', stats?.open_tickets, '/tickets'],
          ['Received (7d)', stats?.messages_in], ['Sent (7d)', stats?.messages_out], ['Median reply time', stats ? fmt(stats.median_response_seconds) : undefined], ['Automation runs (7d)', stats?.automations_run, '/automations'],
        ].map(([label, value, to]) => {
          const body = (<><div className="text-xs text-slate-500">{label}</div><div className="mt-1 text-2xl font-semibold tabular-nums">{value ?? '–'}</div></>)
          return to ? <Link key={label as string} to={to as string} className="card p-4 hover:border-brand-500">{body}</Link> : <div key={label as string} className="card p-4">{body}</div>
        })}
      </div>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <div className="card p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="font-medium">Messages, last 7 days</div>
            <div className="flex gap-3 text-xs text-slate-500"><span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-slate-400" />Received</span><span><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-brand-600" />Sent</span></div>
          </div>
          <div className="flex h-36 items-end gap-2">
            {(stats?.by_day || []).map((d: any) => (
              <div key={d.date} className="flex flex-1 flex-col items-center gap-1" title={`${d.date}: ${d.in} received, ${d.out} sent`}>
                <div className="flex h-28 w-full items-end justify-center gap-0.5">
                  <div className="w-1/2 max-w-5 rounded-t bg-slate-400" style={{ height: `${(d.in / max) * 100}%` }} />
                  <div className="w-1/2 max-w-5 rounded-t bg-brand-600" style={{ height: `${(d.out / max) * 100}%` }} />
                </div>
                <div className="text-xs text-slate-400">{new Date(d.date).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="card p-5">
          <div className="mb-3 font-medium">Who replied (7 days)</div>
          {stats?.by_sender?.length ? stats.by_sender.map((s: any) => (
            <div key={s.name} className="flex items-center justify-between border-b border-slate-100 py-2 text-sm last:border-0"><span>{s.name}</span><span className="font-medium tabular-nums">{s.count}</span></div>
          )) : <div className="text-sm text-slate-500">No replies yet.</div>}
        </div>
      </div>
      </>}
    </Page>
  )
}

/** A window onto the owner's notes-to-self chat, where the manager lives. */
function ManagerChat({ numberId }: { numberId: string }) {
  const run = useAction()
  const [chatId, setChatId] = useState<string | null>(null)
  const [msgs, setMsgs] = useState<any[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const load = async (id = chatId) => {
    if (!id) {
      const chats: any[] = await api('GET', `/chats?number_id=${numberId}&limit=200`).catch(() => [])
      id = chats.find((c) => c.internal && c.name === 'Notes to self')?.id || null
      if (id) setChatId(id)
    }
    if (id) setMsgs(((await api('GET', `/chats/${id}/messages?limit=30`).catch(() => [])) as any[]).filter((m) => m.direction === 'out' && m.text))
  }
  useEffect(() => { load() }, [numberId])
  useLive((_e, d) => { if (chatId && (d.chat?.id === chatId || d.message?.chat_id === chatId)) load() })
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }) }, [msgs.length])
  const ask = async (q: string) => {
    if (!q.trim() || busy) return
    setText(''); setBusy(true)
    setMsgs((m) => [...m, { id: `tmp${Date.now()}`, text: q, sent_by: 'me' }])
    const r = await run(() => api('POST', `/numbers/${numberId}/manager/ask`, { text: q }))
    setBusy(false)
    if (r) await load(r.chat_id)
  }
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-slate-200" data-testid="manager-chat">
      <div ref={box} className="max-h-80 space-y-2 overflow-y-auto bg-[#f4f1ea] p-3">
        {msgs.length === 0 && <p className="text-sm text-slate-500">Ask it something, for example "who needs a reply?"</p>}
        {msgs.map((m) => {
          const bot = m.sent_by === 'manager'
          return (
            <div key={m.id} className={`flex ${bot ? 'justify-start' : 'justify-end'}`}>
              <div className={`max-w-[85%] rounded-xl px-3 py-1.5 text-sm whitespace-pre-wrap shadow-sm ${bot ? 'bg-white' : 'bg-[#d9fdd3]'}`}>{m.text}</div>
            </div>
          )
        })}
        {busy && <div className="text-sm text-slate-500">🤖 Reading your chats…</div>}
      </div>
      {(
        <div className="flex flex-wrap gap-1.5 border-t border-slate-200 bg-white p-2">
          {['who needs a reply?', 'what did I miss today?', 'anything I promised and haven\'t done?'].map((q) => <button key={q} className="chip cursor-pointer bg-slate-100 !py-1 text-slate-700 hover:bg-brand-100" onClick={() => ask(q)}>{q}</button>)}
        </div>
      )}
      <form className="flex gap-2 border-t border-slate-200 bg-white p-2" onSubmit={(e) => { e.preventDefault(); ask(text) }}>
        <input className="input" placeholder='Ask your manager, e.g. "tell Aisha I will call at 3"' aria-label="Ask your manager" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn btn-primary !p-2" disabled={busy || !text.trim()} aria-label="Send to your manager"><Send size={16} /></button>
      </form>
    </div>
  )
}

/** Things the owner asked someone to do, which the manager is chasing. */
function Tasks({ numberId }: { numberId: string }) {
  const run = useAction()
  const tasks = useData<any[]>(`/numbers/${numberId}/manager/tasks`)
  useLive((e) => { if (e === 'message.created' || e === 'message.sent') tasks.reload() })
  if (!tasks.data?.length) return <p className="mt-3 text-xs text-slate-500">Tip: say "ask Nervin to send the sales report by Friday and chase him", and it will follow up until it's done.</p>
  return (
    <div className="mt-4" data-testid="manager-tasks">
      <div className="label">Following up for you</div>
      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {tasks.data.map((t) => (
          <div key={t.id} className="flex items-center gap-3 px-3 py-2 text-sm">
            <div className="min-w-0 flex-1"><span className="font-medium">{t.chat_name}</span>: {t.title}<div className="text-xs text-slate-500">{t.due_at ? `Due ${new Date(t.due_at).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · ` : ''}{t.followups ? `chased ${t.followups}×` : 'not chased yet'}</div></div>
            <button className="btn btn-outline !py-1 !text-xs" onClick={() => run(() => api('PATCH', `/numbers/${numberId}/manager/tasks/${t.id}`, { status: 'done' }), 'Marked done').then(tasks.reload)}>Done</button>
            <button className="btn btn-ghost !py-1 !text-xs" onClick={() => run(() => api('PATCH', `/numbers/${numberId}/manager/tasks/${t.id}`, { status: 'cancelled' })).then(tasks.reload)}>Drop</button>
          </div>
        ))}
      </div>
    </div>
  )
}
