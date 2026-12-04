import { useEffect, useState } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { api } from './api'

/**
 * The whole setup in one place: name and phone in, a code out, type the code into WhatsApp, done.
 * With `invite` it also creates the person's account; without it, it works for whoever is signed in.
 */
export default function QuickStart({ invite, defaultName = '', onDone }: { invite?: string; defaultName?: string; onDone?: () => void }) {
  const [name, setName] = useState(defaultName)
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [started, setStarted] = useState<{ number_id: string; code: string | null } | null>(null)
  const [number, setNumber] = useState<any>(null)
  const done = number?.status === 'connected'

  useEffect(() => {
    if (!started || done) return
    const poll = () => api('GET', '/numbers').then((ns: any[]) => setNumber(ns.find((n) => n.id === started.number_id) || null)).catch(() => {})
    poll()
    const t = setInterval(poll, 2000)
    return () => clearInterval(t)
  }, [started, done])
  useEffect(() => { if (done) onDone?.() }, [done])

  const go = async () => {
    setBusy(true); setError('')
    // The server answers within about 40 seconds at worst; never leave the button spinning longer than that.
    const slow = new Promise((_, reject) => setTimeout(() => reject(new Error('WhatsApp is taking too long to answer. Press the button again.')), 60_000))
    try { setStarted((await Promise.race([api('POST', invite ? '/start' : '/manager/start', { invite, name, phone }), slow])) as any) } catch (e: any) { setError(e.message) }
    setBusy(false)
  }

  if (done) return (
    <div className="text-center" data-testid="quickstart-done">
      <CheckCircle2 size={44} className="mx-auto text-brand-600" />
      <h2 className="mt-3 text-lg font-semibold">You're connected</h2>
      <p className="mt-2 text-sm text-slate-600">Open WhatsApp on your phone and find the chat with <b>yourself</b> (your own name, marked "You"). Your manager just said hello there.</p>
      <div className="mx-auto mt-4 max-w-xs rounded-xl bg-[#d9fdd3] px-4 py-3 text-left text-sm">Try sending it:<br /><b>who needs a reply?</b></div>
    </div>
  )
  if (started && number?.manager?.linkError) return (
    <div data-testid="quickstart-wrong-phone">
      <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{number.manager.linkError}</div>
      <button className="btn btn-primary mt-4 w-full" onClick={() => { setStarted(null); setNumber(null) }}>Start again</button>
    </div>
  )
  if (started) return (
    <div data-testid="quickstart-code">
      <h2 className="text-lg font-semibold">Now link your WhatsApp</h2>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-700">
        <li>On your phone open <b>WhatsApp</b>.</li>
        <li>Go to <b>Settings</b> (iPhone) or the <b>three dots</b> (Android), then <b>Linked devices</b>.</li>
        <li>Tap <b>Link a device</b>, then <b>Link with phone number instead</b>.</li>
        <li>Enter this code:</li>
      </ol>
      {started.code
        ? <div className="my-4 rounded-xl border-2 border-dashed border-brand-600 bg-brand-50 py-4 text-center font-mono text-3xl font-bold tracking-[0.3em]" aria-label="Pairing code">{started.code}</div>
        : <div className="my-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">WhatsApp didn't give us a code this time. Instead, on your phone tap <b>Link a device</b> (skip "with phone number") and scan the QR code below with your camera.</div>}
      {number?.qr ? (
        <details className="text-sm" open={!started.code}>
          <summary className="cursor-pointer text-slate-600">{started.code ? 'Or scan a QR code instead' : 'QR code'}</summary>
          <img src={number.qr} alt="WhatsApp QR code" className="mx-auto mt-2 h-56 w-56" />
        </details>
      ) : !started.code && <p className="text-sm text-slate-500">Getting a QR code from WhatsApp…</p>}
      <p className="mt-3 flex items-center gap-2 text-sm text-slate-500"><span className="inline-block h-2 w-2 animate-pulse rounded-full bg-amber-500" />Waiting for your phone… this page updates by itself.</p>
      <button className="btn btn-ghost mt-2 !px-0 !text-xs" onClick={() => { setStarted(null); setNumber(null) }}>Wrong number? Start again</button>
    </div>
  )
  return (
    <form onSubmit={(e) => { e.preventDefault(); go() }} className="space-y-3">
      {invite !== undefined && <label className="block"><span className="label">Your name</span><input className="input !py-2" value={name} onChange={(e) => setName(e.target.value)} required autoFocus /></label>}
      <label className="block"><span className="label">Your WhatsApp number, with country code</span><input className="input !py-2" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="60123456789" required aria-label="Your WhatsApp number" /></label>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
      <button className="btn btn-primary w-full !py-2.5" disabled={busy}>{busy ? 'Getting your code… (about 10 seconds)' : 'Get my code'}</button>
      <p className="text-xs text-slate-500">Your chats stay private to you. The manager only sends a message after showing it to you first.</p>
    </form>
  )
}

/** Public page behind an invite link: /start?invite=… */
export function StartPage() {
  const invite = new URLSearchParams(location.search).get('invite') || ''
  const [info, setInfo] = useState<any>(null)
  const [bad, setBad] = useState('')
  useEffect(() => { api('GET', `/start/${encodeURIComponent(invite || 'none')}`).then(setInfo).catch((e) => setBad(e.message)) }, [invite])
  return (
    <div className="flex min-h-full items-center justify-center p-4">
      <div className="card w-full max-w-md p-6 shadow-sm">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-700 text-xl text-white">🤖</div>
          <div><h1 className="text-lg font-semibold">Your WhatsApp Manager</h1><p className="text-sm text-slate-500">Tells you who needs a reply and answers for you, in your own words.</p></div>
        </div>
        {bad ? <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{bad}</p>
          : !info ? <p className="text-sm text-slate-400">Loading…</p>
          : <>{!info.ai_ready && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Almost ready: {info.workspace} still has to switch on its AI. You can link your WhatsApp now and it will start working once that is done.</p>}<QuickStart invite={invite} /></>}
      </div>
    </div>
  )
}
