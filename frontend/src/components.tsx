import { useEffect, useRef, useState } from 'react'
import { Mic, Square, Upload, Check, X, Pencil, MapPin, Volume2, AlertTriangle, Loader2, Play, Pause, Send, MessageSquare, ShieldCheck, Truck, Ban, FileDown, ClipboardList, type LucideIcon } from 'lucide-react'
import confetti from 'canvas-confetti'
import { api, rs, type Address, type Draft, type Reason } from './api'
import { listen, speak, stopSpeaking, sttSupported, Recorder } from './voice'

export const celebrate = () => confetti({ particleCount: 60, spread: 65, origin: { y: 0.75 }, colors: ['#f97316', '#fb923c', '#fed7aa', '#ffffff'] })

const bandOf = (s: number) => (s <= 30 ? { name: 'Safe', c: '#16a34a', bg: 'bg-green-50 text-green-700' } : s <= 60 ? { name: 'Check', c: '#d97706', bg: 'bg-amber-50 text-amber-700' } : { name: 'Risky', c: '#dc2626', bg: 'bg-red-50 text-red-700' })

export function RiskBadge({ score, size = 'sm' }: { score: number; size?: 'sm' | 'lg' }) {
  const b = bandOf(score)
  if (size === 'sm') return <span className={`chip ${b.bg}`}>{score}% · {b.name}</span>
  return (
    <div className="flex items-center gap-3 shrink-0">
      <div className="h-16 w-16 rounded-full grid place-items-center" style={{ background: `conic-gradient(${b.c} ${score * 3.6}deg, #f5f5f4 0)` }}>
        <div className="h-12 w-12 rounded-full bg-white grid place-items-center font-display font-extrabold" style={{ color: b.c }}>{score}</div>
      </div>
      <div><div className="label">COD risk</div><div className="font-display text-lg font-extrabold" style={{ color: b.c }}>{b.name}</div></div>
    </div>
  )
}

export function Reasons({ reasons }: { reasons: Reason[] }) {
  if (!reasons.length) return <div className="text-sm text-stone-400">No risk signals found.</div>
  return (
    <ul className="space-y-2">
      {reasons.slice(0, 5).map((r, i) => (
        <li key={i} className="flex items-start gap-3 text-sm">
          <span className={`w-10 shrink-0 text-right font-semibold tabular-nums ${r.points > 0 ? 'text-red-500' : r.points < 0 ? 'text-green-600' : 'text-stone-400'}`}>{r.points > 0 ? `+${r.points}` : r.points || 'AI'}</span>
          <span className="text-stone-600">{r.text}</span>
        </li>
      ))}
    </ul>
  )
}

const NO_SERVICE = ['network', 'service-not-allowed', 'language-not-supported', 'unsupported', 'start-failed']

/** Dictation button: browser speech first; if the browser's speech service is missing/broken, it records and the server transcribes. */
export function MicButton({ onText, lang = 'ur-PK', label = 'Speak', compact, hint = '' }: { onText: (t: string, final: boolean) => void; lang?: string; label?: string; compact?: boolean; hint?: string }) {
  const [state, setState] = useState<'idle' | 'speech' | 'record' | 'busy'>('idle')
  const [err, setErr] = useState('')
  const stop = useRef<() => void>(() => {})
  const rec = useRef<Recorder | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const transcribe = async (b: Blob, name = 'voice.webm') => {
    setState('busy')
    const fd = new FormData(); fd.append('file', b, name)
    try {
      const r = await fetch(`/api/stt?hint=${hint}`, { method: 'POST', body: fd })
      const j = await r.json()
      if (r.ok && j.text) onText(j.text, true); else setErr(j.detail || "Couldn't hear any words. Try again.")
    } catch { setErr('Server not reachable.') }
    setState('idle')
  }
  const startRecording = async () => {
    try { rec.current = new Recorder(); await rec.current.start(); setState('record') }
    catch { setErr('Microphone is blocked. Allow it from the lock icon in the address bar.'); setState('idle') }
  }
  const toggle = async () => {
    setErr('')
    if (state === 'speech') { stop.current(); setState('idle'); return }
    if (state === 'record') { const b = await rec.current!.stop(); return b.size > 1500 ? transcribe(b) : (setErr('Too short. Speak for at least a second.'), setState('idle')) }
    if (!sttSupported || hint === 'order') return startRecording()  // orders: server writes Roman Urdu / English, never Urdu script
    setState('speech')
    let got = false
    stop.current = listen(lang, (t, f) => { got = true; onText(t, f) }, (e) => {
      if (e && NO_SERVICE.includes(e)) { setErr('Browser speech unavailable, recording instead. Tap Stop when done.'); return startRecording() }
      if (e && ['not-allowed', 'audio-capture'].includes(e)) setErr('Microphone is blocked. Allow it from the lock icon in the address bar.')
      else if (!got && e) setErr("Didn't hear anything. Tap and try again.")
      setState(st => (st === 'speech' ? 'idle' : st))
    })
  }
  const on = state === 'speech' || state === 'record'
  useEffect(() => { if (compact && err) { toast(err, 'err'); setErr('') } }, [err])
  if (compact) return (  // round icon for chat composers: tap to dictate, tap again to stop
    <button type="button" onClick={toggle} disabled={state === 'busy'} title={on ? 'Stop dictating' : 'Dictate'}
      className={`h-10 w-10 shrink-0 rounded-full grid place-items-center transition ${on ? 'bg-red-500 text-white ring-pulse' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'}`}>
      {state === 'busy' ? <Loader2 size={16} className="animate-spin" /> : on ? <Square size={14} /> : <Mic size={16} />}
    </button>
  )
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <button type="button" onClick={toggle} disabled={state === 'busy'} className={`btn !py-2 text-sm ${on ? 'bg-red-500 text-white ring-pulse' : 'btn-ghost'}`}>
        {state === 'busy' ? <><Loader2 size={15} className="animate-spin" /> Writing it down…</> : on ? <><Square size={15} /> {state === 'record' ? 'Listening… tap to finish' : 'Stop'}</> : <><Mic size={15} /> {label}</>}
      </button>
      <button type="button" className="btn-ghost !p-2.5" title="Upload a voice note" onClick={() => fileRef.current?.click()}><Upload size={15} /></button>
      <input ref={fileRef} type="file" accept="audio/*" hidden onChange={e => e.target.files?.[0] && transcribe(e.target.files[0], e.target.files[0].name)} />
      {err && <span className="text-xs text-red-500 w-full">{err}</span>}
    </div>
  )
}

// Only one thing plays at a time: starting anything resets whichever Listen button was playing.
let resetActive: (() => void) | null = null
export function stopAllVoice() { resetActive?.(); resetActive = null; stopSpeaking() }

/** WhatsApp-style player for a recorded voice note. Recorded webm files report no length until read through,
 *  which breaks the browser's own player, so the length is found first and the bar is drawn by hand. */
const report = (what: string, src: string, el?: HTMLAudioElement | null, e?: any) => {
  // send playback problems to the server log, so they can be fixed without guessing
  fetch('/api/client-log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
    what, src, err: e ? `${e.name}: ${e.message}` : '', media: el?.error ? `${el.error.code} ${el.error.message}` : '', ready: el?.readyState, net: el?.networkState, ua: navigator.userAgent,
  }) }).catch(() => {})
}
export function VoicePlayer({ src, tone = 'brand' }: { src: string; tone?: 'brand' | 'stone' }) {
  const a = useRef<HTMLAudioElement | null>(null)
  const [on, setOn] = useState(false)
  const [t, setT] = useState(0)
  const [dur, setDur] = useState(0)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    // a plain audio element on the server's MP3 copy: has its own length, plays in every browser
    const el = new Audio(); a.current = el
    el.preload = 'metadata'
    el.onloadedmetadata = () => { if (isFinite(el.duration)) setDur(el.duration) }
    el.ontimeupdate = () => setT(el.currentTime)
    el.onended = () => { setOn(false); setT(0) }
    el.onpause = () => setOn(false)
    el.onplaying = () => { setOn(true); setFailed(false) }
    el.onerror = () => { setFailed(true); setOn(false); report('media-error', src, el) }
    el.src = src
    return () => { el.pause(); el.removeAttribute('src'); el.load(); a.current = null }
  }, [src])
  const toggle = async () => {
    const el = a.current; if (!el) return
    if (on) { el.pause(); return }
    stopAllVoice()
    if (failed || el.error) { setFailed(false); el.src = src + (src.includes('?') ? '&' : '?') + 'r=' + Date.now(); el.load() }
    try { await el.play() } catch (e: any) { setFailed(true); report('play-rejected', src, el, e) }
  }
  const seek = (e: React.MouseEvent<HTMLDivElement>) => { const el = a.current; if (!el || !dur) return; const r = e.currentTarget.getBoundingClientRect(); el.currentTime = ((e.clientX - r.left) / r.width) * dur; setT(el.currentTime) }
  const pct = dur ? Math.min(100, (t / dur) * 100) : 0
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
  const bars = [5, 9, 13, 7, 15, 10, 6, 12, 16, 8, 11, 14, 6, 10, 13, 7, 9, 15, 11, 6, 12, 8, 14, 9]
  return (
    <div className="flex items-center gap-2.5 min-w-[210px]">
      <button type="button" onClick={toggle} className={`h-9 w-9 shrink-0 rounded-full grid place-items-center text-white ${tone === 'brand' ? 'bg-brand-500 hover:bg-brand-600' : 'bg-stone-700'}`} title={on ? 'Pause' : 'Play voice note'}>
        {on ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />}
      </button>
      <div className="flex-1 min-w-0">
        <div className="relative h-5 cursor-pointer flex items-center gap-[3px]" onClick={seek}>
          {bars.map((h, i) => <span key={i} className={`w-[3px] rounded-full transition-colors ${(i + 0.5) / bars.length * 100 <= pct ? 'bg-brand-500' : 'bg-stone-300'}`} style={{ height: h + 'px' }} />)}
        </div>
        <div className={`text-[10px] mt-0.5 ${failed ? 'text-red-500' : 'text-stone-400'}`}>{failed ? "Couldn't play. Tap to try again" : fmt(on || t ? t : dur)}</div>
      </div>
    </div>
  )
}

/** Read a chat message aloud in its own language: Urdu (script or Roman) with Uzma, English with the English voice. */
export function ListenButton({ text, className = '' }: { text: string; className?: string }) {
  const [state, setState] = useState<'idle' | 'loading' | 'on'>('idle')
  const mine = useRef<() => void>(() => setState('idle'))
  useEffect(() => () => { if (resetActive === mine.current) stopAllVoice() }, [])
  const go = () => {
    if (state !== 'idle') return stopAllVoice()
    stopAllVoice()
    resetActive = mine.current
    setState('loading')
    const done = () => { if (resetActive === mine.current) resetActive = null; setState('idle') }
    speak(text, done, (i, parts) => { if (resetActive === mine.current) setState(i >= parts.length ? 'idle' : 'on') }, { kind: 'message' })
  }
  return (
    <button type="button" onClick={go} title={state === 'idle' ? 'Listen' : 'Stop'} className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold transition ${state === 'idle' ? 'text-stone-400 hover:text-brand-600 hover:bg-brand-50' : 'text-brand-700 bg-brand-100'} ${className}`}>
      {state === 'loading' ? <Loader2 size={11} className="animate-spin" /> : state === 'on' ? <Square size={10} /> : <Volume2 size={11} />}
      {state === 'on' ? 'Stop' : 'Listen'}
    </button>
  )
}

/** WhatsApp-style voice note: tap to record, tap to send. The server keeps the audio, transcribes it and processes it. */
export function VoiceNoteButton({ sender, phone, onSent, onError }: { sender: string; phone?: string; onSent: (r: any) => void; onError: (m: string) => void }) {
  const [state, setState] = useState<'idle' | 'rec' | 'sending'>('idle')
  const [secs, setSecs] = useState(0)
  const rec = useRef<Recorder | null>(null)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => { clearInterval(timer.current); rec.current?.cancel() }, [])
  const start = async () => {
    try { rec.current = new Recorder(); await rec.current.start() } catch { return onError('Microphone is blocked. Allow it from the lock icon in the address bar.') }
    setSecs(0); setState('rec')
    timer.current = window.setInterval(() => setSecs(x => { if (x >= 59) { send(); return x } return x + 1 }), 1000)
  }
  const send = async () => {
    clearInterval(timer.current)
    const b = await rec.current!.stop()
    setState('sending')
    try { onSent(await api.sendVoice(b, sender, phone)) } catch (e: any) { onError(e.message) }
    setState('idle')
  }
  const cancel = () => { clearInterval(timer.current); rec.current?.cancel(); setState('idle') }
  if (state === 'rec') return (
    <div className="flex items-center gap-2 flex-1">
      <button type="button" onClick={cancel} className="h-10 w-10 shrink-0 rounded-full bg-stone-100 text-stone-500 grid place-items-center" title="Discard"><X size={16} /></button>
      <div className="flex-1 flex items-center gap-2 text-sm text-red-500 font-semibold"><span className="h-2.5 w-2.5 rounded-full bg-red-500 animate-pulse" /> Recording 0:{String(secs).padStart(2, '0')}</div>
      <button type="button" onClick={send} className="h-10 w-10 shrink-0 rounded-full bg-brand-500 text-white grid place-items-center" title="Send voice note"><Send size={16} /></button>
    </div>
  )
  return (
    <button type="button" onClick={start} disabled={state === 'sending'} title="Record a voice note" className="h-10 w-10 shrink-0 rounded-full bg-brand-500 text-white grid place-items-center disabled:opacity-60">
      {state === 'sending' ? <Loader2 size={16} className="animate-spin" /> : <Mic size={17} />}
    </button>
  )
}

const FIELDS: [keyof Address, string][] = [['house', 'House'], ['street', 'Street'], ['area', 'Area / block'], ['landmark', 'Landmark'], ['city', 'City'], ['province', 'Province']]

export function AddressEditor({ value, editing, onChange }: { value: Address; editing: boolean; onChange: (a: Address) => void }) {
  const pct = Math.round((value.confidence || 0) * 100)
  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <SectionTitle icon={MapPin}>Cleaned address</SectionTitle>
        <div className="flex items-center gap-2 text-xs font-semibold text-stone-500">
          <div className="h-1.5 w-20 rounded-full bg-stone-100 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: pct >= 70 ? '#16a34a' : pct >= 45 ? '#d97706' : '#dc2626' }} /></div>{pct}% complete
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3">
        {FIELDS.map(([k, label]) => (
          <Field key={k} label={label} value={value[k] as string} editing={editing} onChange={v => onChange({ ...value, [k]: v })} />
        ))}
      </div>
      {value.missing?.length > 0 && (
        <div className="mt-3 flex items-center gap-2 text-xs text-amber-700"><AlertTriangle size={14} /> {value.missing.map(m => m.replace(' missing', '')).join(', ')} missing</div>
      )}
    </div>
  )
}

function Field({ label, value, editing, onChange, money }: { label: string; value: any; editing: boolean; onChange: (v: string) => void; money?: boolean }) {
  return (
    <label className="block min-w-0">
      <div className="label mb-1">{label}</div>
      {editing ? <input className="input !py-1.5 text-sm" value={value ?? ''} onChange={e => onChange(e.target.value)} />
        : <div className={`text-sm font-medium truncate ${value ? 'text-stone-800' : 'text-stone-300'}`} title={String(value || '')}>{value ? (money ? rs(value) : value) : 'Not given'}</div>}
    </label>
  )
}

export function SectionTitle({ icon: Icon, children }: { icon: LucideIcon; children: React.ReactNode }) {
  return <div className="flex items-center gap-2 text-sm font-semibold text-stone-700"><Icon size={16} className="text-brand-500" />{children}</div>
}

export const ACTION_META: Record<string, { label: string; icon: LucideIcon; tone: string }> = {
  book_order: { label: 'New order', icon: ClipboardList, tone: 'bg-brand-50 text-brand-700' },
  dispatch: { label: 'Ready to ship', icon: Truck, tone: 'bg-green-50 text-green-700' },
  cancel_order: { label: 'Cancellation', icon: Ban, tone: 'bg-red-50 text-red-600' },
  return_parcel: { label: 'Cancel after shipping', icon: Truck, tone: 'bg-red-50 text-red-600' },
  send_reply: { label: 'Customer reply', icon: MessageSquare, tone: 'bg-sky-50 text-sky-700' },
  export_manifest: { label: 'Courier manifest', icon: FileDown, tone: 'bg-stone-100 text-stone-700' },
}

export const timeAgo = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`
}

const AVATAR = ['bg-orange-100 text-orange-700', 'bg-amber-100 text-amber-800', 'bg-rose-100 text-rose-700', 'bg-teal-100 text-teal-700', 'bg-sky-100 text-sky-700', 'bg-violet-100 text-violet-700']
export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const ini = (name || '?').split(/\s+/).filter(w => /[A-Za-z؀-ۿ]/.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '#'
  const c = AVATAR[[...(name || '')].reduce((a, ch) => a + ch.charCodeAt(0), 0) % AVATAR.length]
  return <span className={`grid place-items-center rounded-full font-bold shrink-0 ${c}`} style={{ width: size, height: size, fontSize: size * 0.36 }}>{ini}</span>
}

// ---- tiny toast bus ----
type Toast = { id: number; text: string; tone?: 'ok' | 'err' }
let pushToast: (t: Toast) => void = () => {}
export const toast = (text: string, tone: 'ok' | 'err' = 'ok') => pushToast({ id: Date.now() + Math.random(), text, tone })
export function Toaster() {
  const [ts, setTs] = useState<Toast[]>([])
  useEffect(() => { pushToast = t => { setTs(x => [...x, t]); setTimeout(() => setTs(x => x.filter(y => y.id !== t.id)), 5200) } }, [])
  return (
    <div className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-[60] space-y-2 w-[min(92vw,440px)]">
      {ts.map(t => <div key={t.id} className={`pop rounded-2xl px-4 py-3 text-sm font-medium shadow-xl ${t.tone === 'err' ? 'bg-red-600 text-white' : 'bg-stone-900 text-white'}`}>{t.text}</div>)}
    </div>
  )
}

export function Modal({ open, onClose, children, wide }: { open: boolean; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [open])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm grid place-items-center p-4" onClick={onClose}>
      <div className={`theme-dark popup w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} max-h-[92vh] overflow-y-auto pop`} onClick={e => e.stopPropagation()}>{children}</div>
    </div>
  )
}

/** Plain-language headline and "what happens if you approve" for each kind of decision. */
export function describe(d: Draft) {
  const o = d.order || undefined, p = d.payload || {}, who = d.who || o?.customer_name || 'the customer'
  const intent = p.intent as string | undefined
  switch (d.action) {
    case 'book_order': return { head: `New order from ${o?.customer_name || p.order?.customer_name || 'a customer'}`, sub: [p.order?.items || o?.items, rs(p.order?.cod_amount ?? o?.cod_amount ?? 0) + ' COD', p.order?.city || o?.city].filter(Boolean).join(' · '),
      then: `The order is saved and ${who} gets an automated confirmation call before anything ships. They also get this message:` }
    case 'dispatch': return { head: `${who} confirmed on the call. Ship it?`, sub: [o?.items, o && rs(o.cod_amount) + ' COD', o?.city].filter(Boolean).join(' · '),
      then: `The parcel is booked with ${o?.courier || 'the courier'} and ${who} gets the tracking number on WhatsApp.` }
    case 'cancel_order': return { head: `${who} wants to cancel`, sub: [o?.items, o && rs(o.cod_amount) + ' COD', o?.city].filter(Boolean).join(' · '),
      then: `The order is cancelled before it ships, which saves about Rs. 450 in two-way shipping on a refused parcel. ${who} is told:` }
    case 'return_parcel': return { head: `${who} wants to cancel, but it has already shipped`, sub: [o?.items, o && rs(o.cod_amount) + ' COD', o?.tracking_id].filter(Boolean).join(' · '),
      then: '' }
    case 'send_reply': return { head: intent === 'complaint' ? `${who} has a complaint` : intent === 'cancel' ? `${who} asked to cancel` : `${who} needs a reply`, sub: o ? `Order #${o.id} · ${o.items}` : 'No matching order found',
      then: `This reply is sent to ${who}. You can change the wording first.` }
    case 'export_manifest': return { head: 'Courier manifest is ready', sub: `${p.count ?? 0} shipped orders`,
      then: 'A CSV for the courier is created and saved to storage (Amazon S3 when it is switched on).' }
    default: return { head: d.title, sub: '', then: '' }
  }
}

const advice = (s: number) => s > 60 ? 'High risk. Confirm by call first, or ask for a small advance before shipping.' : s > 30 ? 'Some risk. The confirmation call will settle it.' : 'Looks safe.'

export function ApprovalCard({ draft, onDone, hotkeys, compact }: { draft: Draft; onDone: () => void; hotkeys?: boolean; compact?: boolean }) {
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [why, setWhy] = useState(false)
  const p = draft.payload
  const isReply = draft.action === 'send_reply'
  const o = isReply ? undefined : draft.order || undefined
  const msg = draft.message
  const quote = msg?.text || (draft.action === 'book_order' ? o?.raw_text : '')
  const [form, setForm] = useState<any>(p.order || {})
  const [addr, setAddr] = useState<Address>(p.order?.address || o?.address)
  const isReturn = draft.action === 'return_parcel'
  const [choice, setChoice] = useState<'return' | 'keep'>(p.recommend || 'return')
  const textFor = (c: string) => isReturn && c === 'keep' ? p.keep_reply || '' : p.reply || p.text || ''
  const [reply, setReply] = useState<string>(textFor(p.recommend || 'return'))
  useEffect(() => { setForm(p.order || {}); setAddr(p.order?.address || o?.address); setChoice(p.recommend || 'return'); setReply(textFor(p.recommend || 'return')); setEditing(false); setErr(''); setWhy(false) }, [draft.id])
  const pickChoice = (c: 'return' | 'keep') => { setChoice(c); setReply(textFor(c)) }
  const meta = ACTION_META[draft.action] || { label: draft.action, icon: ShieldCheck, tone: 'bg-stone-100 text-stone-700' }
  const D = describe(draft)
  const showMsg = !!reply || ['send_reply', 'book_order', 'cancel_order', 'return_parcel'].includes(draft.action)

  const act = async (approve: boolean) => {
    if (busy) return
    setBusy(true); setErr('')
    try {
      if (approve) {
        const edits: any = {}
        if (editing && draft.action === 'book_order') edits.order = { ...form, qty: +form.qty, cod_amount: +form.cod_amount, address: addr }
        if (isReturn) { edits.choice = choice; if (reply !== textFor(choice)) edits[choice === 'keep' ? 'keep_reply' : 'reply'] = reply }
        else if (reply !== (p.reply || p.text || '')) edits[draft.action === 'send_reply' ? 'text' : 'reply'] = reply
        await api.approve(draft.id, Object.keys(edits).length ? edits : undefined)
        celebrate(); toast(isReturn ? (choice === 'return' ? 'Done: the courier is bringing the parcel back.' : 'Done: delivery goes ahead and the customer got your message.') : `Done: ${meta.label.toLowerCase()} approved`)
      } else { await api.reject(draft.id, 'Owner rejected'); toast('Rejected. Nothing was sent.') }
      onDone()
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  useEffect(() => {
    if (!hotkeys) return
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select')) return
      if (e.key === 'a' || e.key === 'A') act(true)
      if (e.key === 'r' || e.key === 'R') act(false)
    }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  })

  return (
    <div className="card overflow-hidden" key={draft.id}>
      <div className="p-6 pb-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <span className={`chip ${meta.tone}`}><meta.icon size={13} /> {meta.label}</span>
              <span className="text-stone-400">{timeAgo(draft.created_at)}{msg?.channel === 'voice' ? ' · voice note' : ''}</span>
            </div>
            <h2 className="font-display text-2xl font-extrabold leading-tight mt-3">{D.head}</h2>
            {D.sub && <p className="text-stone-500 mt-1">{D.sub}</p>}
          </div>
          {o && <RiskBadge score={o.risk_score} size="lg" />}
        </div>

        {quote && (
          <div className="mt-5">
            <div className="label mb-2">What {msg?.sender === 'owner' ? 'you said' : 'the customer wrote'}</div>
            <div className="rounded-2xl rounded-tl-md bg-stone-100/80 px-4 py-3 text-[15px] text-stone-700 leading-relaxed">
              {msg?.channel === 'voice' && <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 mr-2"><Mic size={12} /> voice</span>}
              {quote}
              {msg?.audio_url && <div className="mt-2"><VoicePlayer src={msg.audio_url} /></div>}
              {!msg?.audio_url && quote && <div className="mt-1.5 -ml-1.5"><ListenButton text={String(quote)} /></div>}
            </div>
          </div>
        )}

        {o && !compact && (
          <div className="mt-4 rounded-2xl border border-stone-200/80 px-4 py-3">
            <button className="w-full flex items-center gap-2 text-sm text-left" onClick={() => setWhy(!why)}>
              <ShieldCheck size={16} className={o.risk_score > 60 ? 'text-red-500' : o.risk_score > 30 ? 'text-amber-500' : 'text-green-600'} />
              <span className="flex-1 font-medium text-stone-700">{advice(o.risk_score)}</span>
              <span className="text-xs font-semibold text-brand-600 shrink-0">{why ? 'Hide' : 'Why?'}</span>
            </button>
            {why && <div className="mt-3 pt-3 border-t border-stone-100"><Reasons reasons={o.risk_reasons} /></div>}
          </div>
        )}
      </div>

      {draft.action === 'book_order' && (editing || !compact) && (
        <div className="px-6 pb-5 space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-4">
            {[['customer_name', 'Name'], ['phone', 'Phone'], ['items', 'Items'], ['cod_amount', 'COD amount'], ['city', 'City'], ['qty', 'Qty'], ['courier', 'Courier']].map(([k, l]) =>
              k === 'courier' && editing
                ? <label key={k}><div className="label mb-1">{l}</div><select className="input !py-1.5 text-sm" value={form[k]} onChange={e => setForm({ ...form, [k]: e.target.value })}>{['TCS', 'Leopards', 'PostEx', 'Trax', 'M&P'].map(c => <option key={c}>{c}</option>)}</select></label>
                : <Field key={k} label={l} value={form[k]} editing={editing} money={k === 'cod_amount'} onChange={v => setForm({ ...form, [k]: v })} />)}
          </div>
          {addr && <AddressEditor value={addr} editing={editing} onChange={setAddr} />}
        </div>
      )}

      {isReturn && (
        <div className="mx-4 mb-3 grid sm:grid-cols-2 gap-2">
          {([['return', 'Send it back', `The courier stops and returns the parcel. You pay about ${rs(p.return_cost ?? 450)} return shipping, but it comes back quickly and undamaged.`],
             ['keep', 'Try to keep the sale', `Delivery goes ahead. You get ${rs(p.cod_amount ?? o?.cod_amount ?? 0)} if they accept. If they refuse at the door you still pay ${rs(p.return_cost ?? 450)} and wait days for the parcel.`]] as const).map(([c, title, body]) => (
            <button key={c} onClick={() => pickChoice(c)} className={`text-left rounded-2xl border-2 p-3 transition ${choice === c ? 'border-brand-500 bg-brand-50/60' : 'border-stone-200 hover:border-stone-300'}`}>
              <div className="flex items-center gap-2 text-sm font-bold">{title}{p.recommend === c && <span className="chip !py-0 !px-1.5 !text-[10px] bg-green-50 text-green-700">Suggested</span>}</div>
              <div className="text-xs text-stone-500 mt-1 leading-relaxed">{body}</div>
            </button>
          ))}
          <div className="sm:col-span-2 text-[11px] text-stone-400 px-1">Suggested because the risk is {o?.risk_score ?? 0}%: {(o?.risk_score ?? 0) >= 50 ? 'a risky buyer who has said no will most likely refuse at the door.' : 'a trusted buyer may still accept it.'}</div>
        </div>
      )}

      <div className="mx-4 mb-4 rounded-2xl bg-brand-50/70 border border-brand-100 p-4 space-y-3">
        <div className="flex items-start gap-2 text-sm text-stone-700"><Check size={16} className="text-brand-600 mt-0.5 shrink-0" /><span><b>If you approve:</b> {isReturn ? (choice === 'return' ? 'the courier is asked to bring the parcel back, the order is cancelled, and the customer is told:' : 'delivery continues and the customer gets this message:') : D.then}</span></div>
        {showMsg && (
          <div className="relative">
            <textarea className="input text-sm min-h-[72px] !bg-white !border-brand-100 pr-10" value={reply} onChange={e => setReply(e.target.value)} placeholder="No message" />
            {reply && <button className="absolute right-2.5 top-2.5 text-brand-600 hover:text-brand-700" title="Listen" onClick={() => speak(reply, undefined, undefined, { kind: 'message' })}><Volume2 size={16} /></button>}
          </div>
        )}
      </div>

      <div className="px-4 pb-4">
        {err && <div className="text-sm text-red-600 mb-2 px-2">{err}</div>}
        <div className="flex gap-2">
          <button className="btn-primary flex-1 !py-3 text-base" disabled={busy} onClick={() => act(true)}>{busy ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />} {isReturn ? (choice === 'return' ? 'Approve: send it back' : 'Approve: keep the sale') : 'Approve'}{hotkeys && <kbd className="ml-1 hidden sm:inline text-[10px] font-bold bg-white/20 rounded px-1.5 py-0.5">A</kbd>}</button>
          {draft.action === 'book_order' && <button className="btn-ghost" onClick={() => setEditing(!editing)}><Pencil size={15} /> {editing ? 'Done' : 'Edit'}</button>}
          <button className="btn-danger" disabled={busy} onClick={() => act(false)}><X size={15} /> Reject{hotkeys && <kbd className="ml-1 hidden sm:inline text-[10px] font-bold bg-red-50 rounded px-1.5 py-0.5">R</kbd>}</button>
        </div>
        <p className="text-[11px] text-stone-400 mt-2 px-1">Nothing reaches a customer or courier until you approve. Every decision is logged.</p>
      </div>
    </div>
  )
}

export function Empty({ icon: Icon, title, sub }: { icon: LucideIcon; title: string; sub?: string }) {
  return (
    <div className="card p-12 text-center">
      <div className="icon-tile h-14 w-14 mx-auto mb-4"><Icon size={26} /></div>
      <div className="font-display text-lg font-extrabold">{title}</div>
      {sub && <div className="text-stone-500 text-sm mt-1">{sub}</div>}
    </div>
  )
}

export const STATUS_STYLE: Record<string, string> = {
  draft: 'bg-stone-100 text-stone-600', call_pending: 'bg-blue-50 text-blue-600', calling: 'bg-blue-100 text-blue-700',
  confirmed: 'bg-green-50 text-green-700', cancel_requested: 'bg-red-50 text-red-600', no_answer: 'bg-amber-50 text-amber-700',
  unclear: 'bg-amber-50 text-amber-700', booked: 'bg-brand-100 text-brand-700', cancelled: 'bg-stone-100 text-stone-400', rejected: 'bg-stone-100 text-stone-400',
}
export const STATUS_LABEL: Record<string, string> = {
  draft: 'Needs approval', call_pending: 'Call pending', calling: 'Calling', confirmed: 'Confirmed', cancel_requested: 'Wants to cancel',
  no_answer: 'No answer', machine: 'Machine answered', unclear: 'Unclear', booked: 'Shipped', cancelled: 'Cancelled', rejected: 'Rejected',
}
