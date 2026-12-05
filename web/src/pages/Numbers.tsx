import { useEffect, useState } from 'react'
import { FlaskConical, Lock, Plus, QrCode, Smartphone, Sparkles, Trash2, Users } from 'lucide-react'
import { api, useLive } from '../api'
import { CopyText, Empty, Field, Modal, Page, StatusDot, Toggle, useAction } from '../ui'
import { useApp } from '../App'

const STATUS: Record<string, string> = { connected: 'Connected', connecting: 'Connecting…', qr: 'Waiting for you to scan', disconnected: 'Disconnected' }

export default function Numbers() {
  const { numbers, refresh, me, users } = useApp()
  const [sharing, setSharing] = useState<any>(null)
  const [managing, setManaging] = useState<string | null>(null)
  const [invite, setInvite] = useState<string | null>(null)
  useEffect(() => { if (me.role === 'admin') api('GET', '/signup-link').then((r) => setInvite(r.token)).catch(() => {}) }, [me.role])
  const can = (n: any) => (n.private ? n.owner_ids.includes(me.id) : me.role === 'admin')
  const run = useAction()
  const [adding, setAdding] = useState(false)
  const [linking, setLinking] = useState<string | null>(null)
  useLive((e) => { if (e === 'number.status') refresh() })
  const isAdmin = me.role === 'admin'
  const active = numbers.find((n) => n.id === linking)

  return (
    <Page title="Numbers" subtitle="Link any regular WhatsApp or WhatsApp Business app number as a companion device. No Meta Business API or template approval needed."
      actions={<button className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={16} />Add number</button>}>
      {numbers.length === 0 ? (
        <Empty icon={<Smartphone size={22} />} title="No numbers yet" hint="Connect your first WhatsApp number, or add a sandbox number to explore the product without a phone."
          action={<button className="btn btn-primary" onClick={() => setAdding(true)}>Add number</button>} />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {numbers.map((n) => (
            <div key={n.id} className="card p-4" data-testid="number-card">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 font-medium">{n.kind === 'sandbox' ? <FlaskConical size={16} className="text-violet-600" /> : <Smartphone size={16} className="text-brand-700" />}<span className="truncate">{n.name}</span></div>
                  <button type="button" disabled={!can(n)} onClick={() => setSharing(n)} className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${can(n) ? 'cursor-pointer' : ''} ${n.private ? 'bg-violet-100 text-violet-800' : 'bg-slate-100 text-slate-600'}`} aria-label={`Who can see ${n.name}`}>
                    {n.private ? <><Lock size={11} />Private · {n.owner_ids.length === 1 ? 'only you' : `${n.owner_ids.length} people`}</> : <><Users size={11} />Whole team</>}
                  </button>
                  <div className="mt-1 flex items-center gap-1.5 text-sm text-slate-500"><StatusDot status={n.status} />{STATUS[n.status] || n.status}{n.kind === 'sandbox' ? ' · Sandbox (simulated)' : n.phone ? ` · +${n.phone}` : ''}</div>
                </div>
                {can(n) && <button className="btn btn-danger !p-1.5" aria-label={`Remove ${n.name}`} onClick={() => confirm(`Remove "${n.name}" and all of its chats? This cannot be undone.`) && run(() => api('DELETE', `/numbers/${n.id}`), 'Number removed').then(refresh)}><Trash2 size={15} /></button>}
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                <div className="flex items-center gap-2 text-sm"><Toggle label={`AI agent replies on ${n.name}`} checked={n.ai_enabled} onChange={(v) => can(n) && run(() => api('PATCH', `/numbers/${n.id}`, { ai_enabled: v })).then(refresh)} />AI agent replies</div>
                {n.kind === 'whatsapp' && can(n) && (n.status === 'connected'
                  ? <button className="btn btn-outline" onClick={() => confirm('Unlink this number from Switchboard?') && run(() => api('POST', `/numbers/${n.id}/logout`)).then(refresh)}>Unlink</button>
                  : <button className="btn btn-primary" onClick={async () => { if (n.status === 'disconnected') await run(() => api('POST', `/numbers/${n.id}/connect`)); await refresh(); setLinking(n.id) }}><QrCode size={15} />Link device</button>)}
              </div>
              {can(n) && (
                <button className="mt-3 flex w-full cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-left text-sm hover:border-brand-600 hover:bg-brand-50" onClick={() => setManaging(n.id)}>
                  <Sparkles size={16} className="shrink-0 text-brand-700" />
                  <span className="flex-1"><span className="font-medium">WhatsApp Manager</span><span className="block text-xs text-slate-500">{n.manager.enabled ? 'On. Text your own "Message yourself" chat to talk to it.' : 'A personal assistant for this number: who needs a reply, drafts in your style, sends on your word.'}</span></span>
                  <span className={`chip ${n.manager.enabled ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{n.manager.enabled ? 'On' : 'Off'}</span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {managing && numbers.find((n) => n.id === managing) && (
        <Modal title="WhatsApp Manager" onClose={() => setManaging(null)} wide>
          <Manager number={numbers.find((n) => n.id === managing)} onSaved={refresh} />
        </Modal>
      )}
      {isAdmin && (
        <div className="card mt-6 p-5" data-testid="invite-card">
          <div className="font-medium">Invite someone to get their own WhatsApp Manager</div>
          <p className="mt-1 text-sm text-slate-500">Send them a link. They enter their name and number, type a code into WhatsApp, and they are set. Their chats are private to them, and they see nothing of your team's.</p>
          {invite ? (
            <div className="mt-3 space-y-2">
              <CopyText text={`${location.origin}/start?invite=${invite}`} label="Copy invite link" />
              <button className="btn btn-danger !px-0" onClick={() => confirm('Turn this link off? People who already joined keep working.') && run(() => api('DELETE', '/signup-link'), 'Invite link turned off').then(() => setInvite(''))}>Turn this link off</button>
            </div>
          ) : <button className="btn btn-outline mt-3" onClick={() => run(() => api('POST', '/signup-link', {})).then((r) => r && setInvite(r.token))}>Create invite link</button>}
        </div>
      )}
      {adding && <AddNumber onClose={() => setAdding(false)} onCreated={async (n) => { setAdding(false); await refresh(); if (n.kind === 'whatsapp') setLinking(n.id) }} />}
      {sharing && (
        <Modal title={`Who can see ${sharing.name}?`} onClose={() => setSharing(null)}>
          <Sharing number={sharing} users={users} me={me} onDone={() => { setSharing(null); refresh() }} />
        </Modal>
      )}
      {active && active.status !== 'connected' && <LinkDevice number={active} onClose={() => setLinking(null)} />}
    </Page>
  )
}

function AddNumber({ onClose, onCreated }: { onClose: () => void; onCreated: (n: any) => void }) {
  const run = useAction()
  const [kind, setKind] = useState<'whatsapp' | 'sandbox'>('whatsapp')
  const [name, setName] = useState('')
  const [onlyMe, setOnlyMe] = useState(false)
  const { me } = useApp()
  const admin = me.role === 'admin'
  return (
    <Modal title="Add a number" onClose={onClose}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          {([['whatsapp', 'WhatsApp number', 'Link a real phone by QR code.', Smartphone], ['sandbox', 'Sandbox number', 'Simulated chats for testing.', FlaskConical]] as const).map(([k, title, hint, Icon]) => (
            <button key={k} type="button" onClick={() => setKind(k)} className={`cursor-pointer rounded-xl border p-3 text-left ${kind === k ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:bg-slate-50'}`}>
              <Icon size={18} className="mb-1 text-brand-700" /><div className="text-sm font-medium">{title}</div><div className="text-xs text-slate-500">{hint}</div>
            </button>
          ))}
        </div>
        <Field label="Name" hint="Shown to your team, for example Sales or Support."><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === 'sandbox' ? 'Sandbox' : 'Support line'} autoFocus /></Field>
        {!admin && <p className="rounded-lg bg-violet-50 px-3 py-2 text-xs text-violet-900"><Lock size={12} className="mr-1 inline" />This number will be private: only you can see its chats.</p>}
        <div className={admin ? '' : 'hidden'}>
          <div className="label">Who can see its chats?</div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" aria-pressed={!onlyMe} onClick={() => setOnlyMe(false)} className={`cursor-pointer rounded-xl border p-3 text-left ${!onlyMe ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:bg-slate-50'}`}><Users size={16} className="mb-1 text-brand-700" /><div className="text-sm font-medium">The whole team</div><div className="text-xs text-slate-500">A shared work number.</div></button>
            <button type="button" aria-pressed={onlyMe} onClick={() => setOnlyMe(true)} className={`cursor-pointer rounded-xl border p-3 text-left ${onlyMe ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:bg-slate-50'}`}><Lock size={16} className="mb-1 text-brand-700" /><div className="text-sm font-medium">Only me</div><div className="text-xs text-slate-500">Private. Hidden from everyone else, admins included.</div></button>
          </div>
        </div>
        <button className="btn btn-primary w-full" onClick={async () => { const n = await run(() => api('POST', '/numbers', { name: name.trim() || (kind === 'sandbox' ? 'Sandbox' : 'WhatsApp'), kind, owner_ids: onlyMe || !admin ? [me.id] : [] })); if (n) onCreated(n) }}>{kind === 'sandbox' ? 'Create sandbox number' : 'Continue to link device'}</button>
      </div>
    </Modal>
  )
}

function LinkDevice({ number, onClose }: { number: any; onClose: () => void }) {
  const run = useAction()
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  return (
    <Modal title={`Link ${number.name}`} onClose={onClose}>
      <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-slate-600">
        <li>Open WhatsApp on the phone.</li>
        <li>Go to Settings, then Linked devices, then Link a device.</li>
        <li>Scan this code.</li>
      </ol>
      <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Brand-new number? Use it normally on the phone for one to two weeks before linking it, and start slowly. WhatsApp is quick to restrict new numbers that suddenly send a lot.</p>
      <div className="flex min-h-64 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-4">
        {number.qr ? <img src={number.qr} alt="WhatsApp QR code" className="h-64 w-64" /> : <span className="text-sm text-slate-500">{number.status === 'disconnected' ? 'Disconnected. Close this and press Link device again.' : 'Getting a QR code from WhatsApp…'}</span>}
      </div>
      <details className="mt-4 text-sm">
        <summary className="cursor-pointer text-slate-600">Cannot scan? Link with a code instead</summary>
        <div className="mt-2 flex gap-2">
          <input className="input" placeholder="Phone with country code, e.g. 14155550123" aria-label="Phone number" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <button className="btn btn-outline" onClick={async () => { const r = await run(() => api('POST', `/numbers/${number.id}/pairing-code`, { phone })); if (r) setCode(r.code) }}>Get code</button>
        </div>
        {code && <p className="mt-2">On the phone choose <b>Link with phone number instead</b> and enter <b className="font-mono text-base tracking-widest">{code}</b></p>}
      </details>
    </Modal>
  )
}

function Sharing({ number, users, me, onDone }: { number: any; users: any[]; me: any; onDone: () => void }) {
  const run = useAction()
  const [priv, setPriv] = useState<boolean>(number.private)
  const [ids, setIds] = useState<string[]>(number.private ? number.owner_ids : [me.id])
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" aria-pressed={!priv} onClick={() => setPriv(false)} className={`cursor-pointer rounded-xl border p-3 text-left text-sm font-medium ${!priv ? 'border-brand-600 bg-brand-50' : 'border-slate-200'}`}>The whole team</button>
        <button type="button" aria-pressed={priv} onClick={() => setPriv(true)} className={`cursor-pointer rounded-xl border p-3 text-left text-sm font-medium ${priv ? 'border-brand-600 bg-brand-50' : 'border-slate-200'}`}>Only chosen people</button>
      </div>
      {priv && (
        <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {users.map((u) => (
            <label key={u.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <input type="checkbox" disabled={u.id === me.id} checked={u.id === me.id || ids.includes(u.id)} onChange={(e) => setIds(e.target.checked ? [...ids, u.id] : ids.filter((x) => x !== u.id))} />
              {u.name}{u.id === me.id && <span className="text-slate-400">(you)</span>}
            </label>
          ))}
        </div>
      )}
      <p className="text-xs text-slate-500">{priv ? 'For everyone else this number and its chats do not exist: not in the inbox, search, exports, API keys or the assistant. Team automations and self-training skip it too.' : 'Everyone who can sign in will see this number and its chats.'}</p>
      <button className="btn btn-primary w-full" onClick={async () => { if (await run(() => api('PATCH', `/numbers/${number.id}`, { owner_ids: priv ? [...new Set([me.id, ...ids])] : [] }), 'Saved')) onDone() }}>Save</button>
    </div>
  )
}

function Manager({ number, onSaved }: { number: any; onSaved: () => void }) {
  const run = useAction()
  const [m, setM] = useState<any>({ ...number.manager, morning: number.manager.digestTimes[0] || '', evening: number.manager.digestTimes[1] || '' })
  const [busy, setBusy] = useState(false)
  const [say, setSay] = useState('')
  const [models, setModels] = useState<string[]>([])
  useEffect(() => { api('GET', '/ai/models').then((r) => setModels(r.models)).catch(() => {}) }, [])
  const set = (p: any) => setM({ ...m, ...p })
  const save = async (extra: any = {}) => {
    const { morning, evening, digestTimes: _d, ...rest } = { ...m, ...extra }
    const r = await run(() => api('PATCH', `/numbers/${number.id}`, { manager: { ...rest, digestTimes: [morning, evening].filter(Boolean) } }), 'Saved')
    if (r) { setM({ ...r.manager, morning: r.manager.digestTimes[0] || '', evening: r.manager.digestTimes[1] || '' }); onSaved() }
  }
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <div className="space-y-4">
        <label className="flex items-start gap-3 text-sm"><Toggle label="WhatsApp Manager on" checked={m.enabled} onChange={(v) => save({ enabled: v })} /><span><span className="font-medium">Switch the manager on for {number.name}</span><span className="block text-xs text-slate-500">It reads this number's chats and nothing else.</span></span></label>
        <Field label="Your name"><input className="input" value={m.ownerName} onChange={(e) => set({ ownerName: e.target.value })} placeholder="How it should think of you" /></Field>
        <label className="flex items-start gap-3 text-sm"><Toggle label="Check in on me" checked={m.proactive} onChange={(v) => set({ proactive: v })} /><span><span className="font-medium">Message me first when it matters</span><span className="block text-xs text-slate-500">A heads-up when someone has waited too long, and one reminder if I don't answer its question.</span></span></label>
        {m.proactive && (
          <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-sm">
            <Field label="Heads-up after (minutes waiting)"><input type="number" min={5} className="input" aria-label="Heads-up after minutes" value={m.nudgeAfterMinutes} onChange={(e) => set({ nudgeAfterMinutes: Number(e.target.value) })} /></Field>
            <Field label="Remind me after (minutes)"><input type="number" min={15} className="input" aria-label="Remind me after minutes" value={m.chaseAfterMinutes} onChange={(e) => set({ chaseAfterMinutes: Number(e.target.value) })} /></Field>
            <Field label="Quiet from"><input type="time" className="input" aria-label="Quiet from" value={m.quietStart} onChange={(e) => set({ quietStart: e.target.value })} /></Field>
            <Field label="Quiet until"><input type="time" className="input" aria-label="Quiet until" value={m.quietEnd} onChange={(e) => set({ quietEnd: e.target.value })} /></Field>
          </div>
        )}
        <label className="flex items-start gap-3 text-sm"><Toggle label="Ask before sending" checked={m.confirm} onChange={(v) => set({ confirm: v })} /><span><span className="font-medium">Ask me before sending</span><span className="block text-xs text-slate-500">It shows you the exact message and waits for your yes. Recommended.</span></span></label>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Morning brief"><input type="time" className="input" aria-label="Morning brief" value={m.morning} onChange={(e) => set({ morning: e.target.value })} /></Field>
          <Field label="Evening brief (optional)"><input type="time" className="input" aria-label="Evening brief" value={m.evening} onChange={(e) => set({ evening: e.target.value })} /></Field>
        </div>
        <Field label="How it should talk to you (optional)" hint="Its default is a warm, direct PA. Add anything you want different."><textarea className="input" rows={2} value={m.tone} onChange={(e) => set({ tone: e.target.value })} placeholder="More casual, mix in Manglish. Keep briefs to 5 people max." /></Field>
        <Field label="AI model for your manager (optional)" hint="Leave empty to use the workspace model. A stronger model (for example a Claude Sonnet) sounds more like you and judges better.">
          <input className="input" list="manager-models" aria-label="Manager model" value={m.model} onChange={(e) => set({ model: e.target.value })} placeholder="Same as the workspace" />
          <datalist id="manager-models">{models.filter((x) => /claude|gpt|gemini/i.test(x)).slice(0, 200).map((x) => <option key={x} value={x} />)}</datalist>
        </Field>
        <Field label="What it should know about you" hint='It adds to this when you text it "remember that …".'><textarea className="input" rows={4} value={m.memory} onChange={(e) => set({ memory: e.target.value })} placeholder={'Aisha is my sister.\nNever reply to anything about money without asking me.\nI do not answer work messages after 8pm.'} /></Field>
        <Field label="How you write" hint="Learned from the messages you send. You can edit it.">
          <textarea className="input !text-xs" rows={5} value={m.style} onChange={(e) => set({ style: e.target.value })} placeholder="Not learned yet." />
        </Field>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary" onClick={() => save()}>Save</button>
          <button className="btn btn-outline" disabled={busy} onClick={async () => { setBusy(true); const r = await run(() => api('POST', `/numbers/${number.id}/manager/learn-style`, {}), 'Learned your style'); setBusy(false); if (r) { set({ style: r.style }); onSaved() } }}>{busy ? 'Reading your messages…' : 'Learn my style from my messages'}</button>
          <button className="btn btn-outline" disabled={busy} onClick={async () => { setBusy(true); const r = await run(() => api('POST', `/numbers/${number.id}/manager/profile`, {})); setBusy(false); if (r) alert(r.summary.replace(/\*/g, '').replace('---', '')) }}>{busy ? 'Reading your chats…' : 'Get to know who everyone is'}</button>
        </div>
      </div>
      <div className="space-y-3">
        <div className="rounded-xl bg-brand-50 p-4 text-sm">
          <div className="mb-2 font-medium">How to use it</div>
          <ol className="list-decimal space-y-1.5 pl-5 text-slate-700">
            <li>On your phone, open WhatsApp and find the chat with <b>yourself</b> ("Message yourself", shown as your own name with "(You)").</li>
            <li>Text it like you would your PA. It answers right there, in your own style.</li>
          </ol>
          <div className="mt-3 space-y-1 text-slate-600">
            <div className="rounded-lg bg-white px-3 py-1.5">who needs a reply?</div>
            <div className="rounded-lg bg-white px-3 py-1.5">what did I miss today?</div>
            <div className="rounded-lg bg-white px-3 py-1.5">tell Aisha I'll call her at 3</div>
            <div className="rounded-lg bg-white px-3 py-1.5">1 yes, 2 skip, 3 say I'm busy this week</div>
            <div className="rounded-lg bg-white px-3 py-1.5">remember that Mum prefers calls</div>
            <div className="rounded-lg bg-white px-3 py-1.5">remind me about the plumber tomorrow 9am</div>
            <div className="rounded-lg bg-white px-3 py-1.5">ask Nervin to send the sales report by Friday and chase him</div>
            <div className="rounded-lg bg-white px-3 py-1.5">Nervin is my staff · Aisha is my sister</div>
            <div className="rounded-lg bg-white px-3 py-1.5">🎤 or just send a voice note, even a long one with several things in it</div>
            <div className="rounded-lg bg-white px-3 py-1.5">find a good dentist near Bangsar and text me 3 options</div>
            <div className="rounded-lg bg-white px-3 py-1.5">text 60123456789: hi, it's Hatim, are you free Friday?</div>
          </div>
        </div>
        <p className="text-xs text-slate-500">It uses the AI model set under AI Agent &gt; Model. Voice notes need an OpenRouter or OpenAI key there. Team automations and the team AI agent never touch a private number.</p>
        {number.kind === 'sandbox' && (
          <div className="rounded-lg border border-dashed border-slate-300 p-3">
            <div className="label">Sandbox: pretend to text yourself</div>
            <div className="flex gap-2">
              <input className="input" aria-label="Text your manager" placeholder="who needs a reply?" value={say} onChange={(e) => setSay(e.target.value)} />
              <button className="btn btn-outline" disabled={!say.trim()} onClick={async () => { if (await run(() => api('POST', `/numbers/${number.id}/simulate`, { self: true, text: say }), 'Sent. Open the "Notes to self" chat in the inbox to see the answer.')) setSay('') }}>Send</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
