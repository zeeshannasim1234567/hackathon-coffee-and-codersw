import { useEffect, useRef, useState } from 'react'
import { Phone, PhoneOff, Send, Volume2, Bot, User, Mic, MicOff, CheckCircle2, XCircle, HelpCircle, Ear, ShieldAlert, PhoneIncoming } from 'lucide-react'
import { api, rs, type Message, type Order } from '../api'
import { VoiceNoteButton, RiskBadge, toast } from '../components'
import { dtmf, hasUrduVoice, type VoiceKind, startRingtone, stopRingtone, listen, recordAndTranscribe, recordAnswer, speak, stopSpeaking, sttSupported, useMicLevel, prefetchVoice } from '../voice'

type Line = { who: 'bot' | 'human' | 'echo' | 'machine' | 'system'; text: string; note?: string }
type Stage = 'ringing' | 'menu' | 'bot' | 'listening' | 'thinking' | 'done'
type Call = { order: Order; script: string; scripts: { en: string; ur: string; roman: string }; menu: { ur: string; roman: string }; reprompts?: { en: string; ur: string; roman: string }; closings?: Record<string, { en: string; ur: string; roman: string }> }
type Mode = { variant: 'en' | 'ur' | 'roman'; kind: VoiceKind; lang: string }
const QUICK = ['Where is my parcel?', 'Parcel kahan hai?', 'Please cancel my order', '2 lawn suits chahiye lahore, 5000 cod, house 12 street 4 gulberg']
const MIC_BLOCKED = ['not-allowed', 'audio-capture', 'NotAllowedError', 'NotFoundError']
const NO_SERVICE = ['network', 'service-not-allowed', 'unsupported', 'start-failed', 'language-not-supported']
const MACHINE_MSGS = [
  'The number you have dialed is not available at the moment. Please try again later.',
  "Hi, you've reached my voicemail. Please leave a message after the beep.",
  'Aap ka matlooba number is waqt band hai. Bara-e-meherbani kuch der baad koshish karein.',
  'Thank you for calling. This call may be recorded. Press 1 for English, press 2 for Urdu.',
]
const RING_TIMEOUT = 30000

// The island at the top of the phone: a small pill that grows to show the call and new messages.
function Island({ call, stage, level, msgs, phone }: { call: Call | null; stage: Stage; level: number; msgs: Message[]; phone: string }) {
  const [secs, setSecs] = useState(0)
  const [peek, setPeek] = useState<Message | null>(null)
  const [clock, setClock] = useState(() => new Date())
  const seen = useRef<{ phone: string; id: number }>({ phone: '', id: -1 })
  const live = !!call && stage !== 'ringing'
  useEffect(() => { const i = setInterval(() => setClock(new Date()), 20000); return () => clearInterval(i) }, [])
  useEffect(() => {
    if (!live || stage === 'done') return
    const i = setInterval(() => setSecs(x => x + 1), 1000)
    return () => clearInterval(i)
  }, [live, stage])
  useEffect(() => { if (!call) setSecs(0) }, [call])
  useEffect(() => {   // a new message from the shop pops out of the island for a moment
    const last = msgs[msgs.length - 1]
    if (!last) return
    if (seen.current.phone !== phone) { seen.current = { phone, id: last.id }; return }
    if (last.id > seen.current.id) {
      seen.current.id = last.id
      if (last.sender !== 'customer') { setPeek(last); const t = setTimeout(() => setPeek(null), 3500); return () => clearTimeout(t) }
    }
  }, [msgs, phone])

  const mode = call ? (stage === 'ringing' ? 'ring' : 'call') : peek ? 'peek' : 'idle'
  const size = { idle: 'w-[96px] h-[28px]', call: 'w-[210px] h-[34px]', ring: 'w-[300px] h-[64px]', peek: 'w-[300px] h-[64px]' }[mode]
  const mm = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`
  const talking = stage === 'bot' || stage === 'menu' || (stage === 'listening' && level > 0.05)
  const bars = (
    <span className="flex items-end gap-[2px] h-3.5">
      {[0, 1, 2, 3, 4].map(i => <span key={i} className={`w-[3px] rounded-full ${stage === 'listening' ? 'bg-green-400' : 'bg-brand-400'} ${talking ? 'island-bar' : ''}`}
        style={{ height: talking ? undefined : 3, animationDelay: `${i * 0.12}s` }} />)}
    </span>
  )
  return (
    <>
      <div className="absolute top-[22px] left-8 right-8 z-30 flex justify-between text-[11px] font-semibold text-white pointer-events-none">
        <span>{clock.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M/i, '')}</span><span className="tracking-tighter">▂▄▆ 4G</span>
      </div>
      <div className={`absolute top-[18px] left-1/2 -translate-x-1/2 z-30 bg-black text-white overflow-hidden island ${size} ${mode === 'ring' || mode === 'peek' ? 'rounded-[24px]' : 'rounded-full'}`}>
        {mode === 'ring' && call && (
          <div className="h-full flex items-center gap-3 px-3 fade-in">
            <span className="h-10 w-10 shrink-0 rounded-full bg-brand-500 grid place-items-center text-xs font-bold">RB</span>
            <span className="flex-1 min-w-0 leading-tight"><span className="block text-[10px] text-stone-400">Incoming call</span><span className="block text-sm font-semibold truncate">Rang Bazaar</span></span>
            <span className="h-9 w-9 rounded-full bg-green-500 grid place-items-center ring-pulse"><Phone size={16} className="wiggle" /></span>
          </div>
        )}
        {mode === 'call' && (
          <div className="h-full flex items-center justify-between px-3 fade-in">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-green-400">
              {stage === 'done' ? <CheckCircle2 size={13} /> : stage === 'listening' ? <Mic size={13} /> : <Phone size={12} />}
              {stage === 'done' ? 'Ended' : mm}
            </span>
            {stage === 'thinking' ? <span className="h-3 w-3 rounded-full border-2 border-stone-500 border-t-white animate-spin" /> : bars}
          </div>
        )}
        {mode === 'peek' && peek && (
          <div className="h-full flex items-center gap-3 px-3 fade-in">
            <span className="h-10 w-10 shrink-0 rounded-full bg-brand-500 grid place-items-center text-xs font-bold">RB</span>
            <span className="flex-1 min-w-0 leading-tight"><span className="block text-[10px] text-stone-400">Rang Bazaar · now</span><span className="block text-[13px] truncate">{peek.channel === 'voice' ? '🎤 Voice message' : peek.text}</span></span>
          </div>
        )}
      </div>
    </>
  )
}

export default function CustomerSim() {
  const [custs, setCusts] = useState<any[]>([])
  const [queue, setQueue] = useState<Call[]>([])
  const [waiting, setWaiting] = useState<Awaited<ReturnType<typeof api.callsWaiting>>>([])
  const [phone, setPhone] = useState('03000000101')
  const [msgs, setMsgs] = useState<Message[]>([])
  const [text, setText] = useState('')
  const [call, setCall] = useState<Call | null>(null)
  const [stage, setStage] = useState<Stage>('ringing')
  const [lines, setLines] = useState<Line[]>([])
  const [sent, setSent] = useState<{ i: number; parts: string[] }>({ i: -1, parts: [] })
  const [interim, setInterim] = useState('')
  const [lang, setLang] = useState('en-US')
  const [hint, setHint] = useState('')
  const [stuck, setStuck] = useState(false)       // no usable answer after retries + re-ask
  const [typed, setTyped] = useState('')
  const [result, setResult] = useState<any>(null)
  const stopRef = useRef<() => void>(() => {})
  const callRef = useRef<Call | null>(null)
  const langRef = useRef('en-US')
  const tries = useRef({ listen: 0, reask: 0, echo: 0, menu: 0 })
  const modeRef = useRef<Mode>({ variant: 'ur', kind: 'ur-female', lang: 'ur-PK' })
  const menuTimer = useRef<number | undefined>(undefined)
  const [chatErr, setChatErr] = useState('')
  const ringTimer = useRef<number | undefined>(undefined)
  const busyRef = useRef(false)
  const fastStt = useRef(false)   // the server has Groq Whisper: use the quick record-until-quiet path
  useEffect(() => { api.config().then(c => { fastStt.current = c.server_stt === 'groq' }).catch(() => {}) }, [])
  const chatRef = useRef<HTMLDivElement>(null)
  const level = useMicLevel(stage === 'listening')

  useEffect(() => { langRef.current = lang }, [lang])
  useEffect(() => { api.customers().then(setCusts) }, [])
  useEffect(() => {
    const f = async () => {
      try {
        const [m, q, w] = await Promise.all([api.messages(phone), api.callQueue(), api.callsWaiting()])
        setMsgs(m); setQueue(q); setWaiting(w)
        if (!callRef.current) { const mine = q.find(x => x.order.phone === phone); if (mine) ring(mine) }
      } catch { /* server briefly unavailable: keep polling */ }
    }
    f(); const t = setInterval(f, 2500); return () => clearInterval(t)
  }, [phone])
  useEffect(() => { chatRef.current?.scrollTo(0, 99999) }, [msgs.length])
  useEffect(() => () => { stopSpeaking(); stopRef.current(); stopRingtone(); clearTimeout(ringTimer.current) }, [])
  useEffect(() => { if (call && stage === 'ringing') { startRingtone(); return () => stopRingtone() } }, [call?.order.id, stage])

  const add = (l: Line) => setLines(ls => [...ls, l])
  const send = async (t = text) => { if (!t.trim()) return; setText(''); await api.send(t, 'customer', phone); setMsgs(await api.messages(phone)) }

  // ---------- call state machine ----------
  const ring = (c: Call) => {
    callRef.current = c; busyRef.current = false
    tries.current = { listen: 0, reask: 0, echo: 0, menu: 0 }
    // warm the neural voice cache while the phone rings, so the bot answers with no delay
    const v = hasUrduVoice() ? 'ur' : 'roman'
    // ...including the "sorry, say again" line and the goodbyes, so nothing waits on the voice service mid-call
    prefetchVoice([{ text: c.menu[v], kind: 'ur-female' }, { text: c.scripts[v], kind: 'ur-female' }, { text: c.scripts.en, kind: 'en-male' },
      ...(c.reprompts ? [{ text: c.reprompts[v], kind: 'ur-female' as const }, { text: c.reprompts.en, kind: 'en-male' as const }] : []),
      ...Object.values(c.closings || {}).flatMap(x => [{ text: x[v], kind: 'ur-female' as const }, { text: x.en, kind: 'en-male' as const }])])
    setCall(c); setStage('ringing'); setResult(null); setInterim(''); setHint(''); setStuck(false); setTyped('')
    setLang('ur-PK'); langRef.current = 'ur-PK'; clearTimeout(menuTimer.current)
    setLines([{ who: 'system', text: `Calling ${c.order.customer_name} (${c.order.phone}) about order #${c.order.id}` }])
    clearTimeout(ringTimer.current)
    ringTimer.current = window.setTimeout(() => { if (callRef.current?.order.id === c.order.id) commit('', 'Missed call: no one picked up in 30 seconds') }, RING_TIMEOUT)
  }
  const botSay = (t: string, then?: () => void) => {
    stopRef.current(); setStage('bot'); add({ who: 'bot', text: t, note: 'AI voice' })
    speak(t, then && (() => window.setTimeout(() => callRef.current && then(), 700)), (i, parts) => setSent({ i, parts }), { kind: modeRef.current.kind })
  }
  // ---- IVR language menu: "Urdu ke liye 1 dabaein, for English press 2" ----
  const pickUp = () => { clearTimeout(ringTimer.current); stopRingtone(); playMenu() }
  const playMenu = () => {
    const c = callRef.current!; clearTimeout(menuTimer.current)
    modeRef.current = { variant: 'ur', kind: 'ur-female', lang: 'ur-PK' }
    const t = hasUrduVoice() ? c.menu.ur : c.menu.roman
    setStage('menu'); add({ who: 'bot', text: t, note: 'Language menu' })
    speak(t, () => {
      menuTimer.current = window.setTimeout(() => {
        if (++tries.current.menu < 2) { add({ who: 'system', text: 'No key pressed, repeating the menu' }); playMenu() }
        else { add({ who: 'system', text: 'No key pressed: continuing in Urdu' }); choose('1', true) }
      }, 7000)
    }, (i, parts) => setSent({ i, parts }), { kind: 'ur-female' })
  }
  const pressKey = (k: string) => {
    dtmf(k)
    if (stage !== 'menu') return
    if (k === '1' || k === '2') return choose(k)
    clearTimeout(menuTimer.current); stopSpeaking()
    add({ who: 'system', text: `Pressed ${k}: not an option` })
    const t = hasUrduVoice() ? 'غلط انتخاب۔' : 'Ghalat intikhab.'
    speak(t, () => playMenu(), undefined, { kind: 'ur-female' })
  }
  const choose = (k: string, auto = false) => {
    clearTimeout(menuTimer.current); stopSpeaking()
    const c = callRef.current!
    const m: Mode = k === '1' ? { variant: hasUrduVoice() ? 'ur' : 'roman', kind: 'ur-female', lang: 'ur-PK' } : { variant: 'en', kind: 'en-male', lang: 'en-IN' }
    modeRef.current = m; setLang(m.lang); langRef.current = m.lang
    c.script = c.scripts[m.variant]
    if (!auto) add({ who: 'system', text: k === '1' ? 'Customer pressed 1: Urdu (female voice continues)' : 'Customer pressed 2: English (male voice)' })
    setTimeout(() => botSay(c.script, () => startListening()), 350)
  }

  const startListening = () => {
    if (!callRef.current || busyRef.current) return
    stopSpeaking(); stopRef.current()
    setStage('listening'); setInterim(''); setHint(''); setStuck(false)
    if (fastStt.current) return quickListen()
    if (!sttSupported) return serverListen()
    let final = '', alts: string[] = []
    stopRef.current = listen(langRef.current, (t, isFinal, a) => { setInterim(t); if (isFinal) { final = t; alts = a || [] } }, (err) => {
      if (final.trim()) return heard(final, 'voice', alts)
      if (err && MIC_BLOCKED.includes(err)) return micBlocked()
      if (err && NO_SERVICE.includes(err)) { setHint(`Browser speech service unavailable (${err}). Recording on the device instead…`); return serverListen() }
      silence()
    })
  }
  // Groq on: record until the customer stops talking, then Whisper on Groq (Urdu + English together, ~0.6 s)
  const quickListen = () => {
    const lg = langRef.current.startsWith('ur') ? 'ur' : ''
    const q = recordAnswer(lg, { onSpeech: () => setInterim('…'), onUpload: () => setInterim('Understanding…') })
    stopRef.current = q.cancel
    q.result.then(t => {
      if (!callRef.current || busyRef.current) return
      t.trim() ? heard(t) : silence()
    }).catch((e: any) => {
      if (MIC_BLOCKED.includes(e?.name)) return micBlocked()
      setHint(`Couldn't hear that (${e.message}). Trying the browser instead…`); fastStt.current = false; startListening()
    })
  }
  const serverListen = async () => {
    setStage('listening'); setInterim('')
    setHint(h => h || 'Recording your answer for 4 seconds…')
    try {
      // Urdu mode: transcribe as Urdu. English mode: auto-detect, because people often answer in Urdu anyway.
      const t = await recordAndTranscribe(5000, langRef.current.startsWith('ur') ? 'ur' : '')
      if (!callRef.current) return
      t.trim() ? heard(t) : silence()
    } catch (e: any) {
      if (MIC_BLOCKED.includes(e?.name)) return micBlocked()
      setHint(`Voice could not be transcribed (${e.message}). Use the buttons or type the answer.`); setStuck(true)
    }
  }
  const micBlocked = () => { setHint('Microphone is blocked or not found. Click the lock icon in the address bar to allow it, or use the buttons / type the answer.'); setStuck(true) }
  const silence = () => {
    tries.current.listen++
    if (tries.current.listen < 2) { setHint('Didn’t hear anything. Listening again…'); return setTimeout(startListening, 400) }
    if (tries.current.reask < 1) return reask()
    setHint('Still no response from the customer.'); setStuck(true)
  }
  const reask = async () => {
    tries.current.reask++; tries.current.listen = 0
    let t = "Sorry, I didn't catch that. Please say yes to confirm, or no to cancel."
    try { const r = await api.reprompt(callRef.current!.order.id); t = r.texts?.[modeRef.current.variant] || r.text || t } catch { /* use default */ }
    botSay(t, () => startListening())
  }

  /** Something was heard: decide WHO spoke (echo / machine / human) and WHAT they meant before saving. */
  const heard = async (t: string, source: 'voice' | 'typed' | 'button' = 'voice', alts: string[] = []) => {
    if (!callRef.current || busyRef.current) return
    stopRef.current(); setInterim('')
    let p: any = null
    try { p = await api.classifyAnswer(t, callRef.current.script, alts) } catch { /* offline: commit directly */ }
    if (p?.text && p.text !== t) t = p.text  // a better alternative guess had a clear meaning
    if (p?.echo && source === 'voice') {
      add({ who: 'echo', text: t, note: `${Math.round(p.echo_score * 100)}% of these words match what the bot just said, so it was ignored` })
      if (++tries.current.echo < 3) { setHint('That was the bot’s own voice through the speakers. Listening again… (lower the volume or use headphones)'); return setTimeout(startListening, 600) }
      setHint('The mic keeps hearing the bot. Lower the speaker volume, or use the buttons.'); return setStuck(true)
    }
    if (p?.machine) {
      add({ who: 'machine', text: t, note: `Detected automated voice: “${p.machine_signals.join('”, “')}”` })
      return commit(t)
    }
    add({ who: 'human', text: t, note: (source === 'typed' ? 'Typed by customer' : source === 'button' ? 'Tapped by customer' : 'Customer') + (p ? ` · understood as: ${label(p.outcome)}${p.matched?.length ? ` (${p.matched.slice(0, 4).join(', ')})` : ''}` : '') })
    if (p?.outcome === 'unclear' && tries.current.reask < 2) return reask()
    commit(t)
  }

  const commit = async (a: string, systemNote?: string) => {
    const c = callRef.current
    if (!c || busyRef.current) return
    busyRef.current = true
    clearTimeout(ringTimer.current); clearTimeout(menuTimer.current); stopRingtone(); stopSpeaking(); stopRef.current()
    if (systemNote) add({ who: 'system', text: systemNote })
    setStage('thinking'); setStuck(false); setHint('')
    try {
      const r = await api.answerCall(c.order.id, a, c.script)
      setResult(r)
      add({ who: 'system', text: `Result: ${label(r.outcome)}`, note: r.matched?.length ? `Key words: ${r.matched.join(', ')}` : undefined })
      setStage('done')
      const bye = r.closings?.[modeRef.current.variant] || r.closing
      if (a && !['no_answer', 'machine'].includes(r.outcome) && a !== 'hung_up') { add({ who: 'bot', text: bye, note: 'AI voice' }); speak(bye, undefined, undefined, { kind: modeRef.current.kind }) }
    } catch (e: any) {
      add({ who: 'system', text: /No active call/.test(e.message) ? 'This call was already handled.' : `Could not save the result: ${e.message}` })
      setResult({ outcome: 'error', risk_score: c.order.risk_score }); setStage('done')
    }
  }
  const hangUp = () => commit('hung_up', 'Customer hung up')
  const answerAsBot = () => {
    if (!callRef.current) return
    stopRef.current(); stopSpeaking()
    const msg = MACHINE_MSGS[Math.floor(Math.random() * MACHINE_MSGS.length)]
    setStage('thinking'); setHint('An automated voice is answering…')
    speak(msg, () => heard(msg, 'button'), undefined, { robot: true })
  }
  const endCall = () => { stopSpeaking(); stopRef.current(); stopRingtone(); clearTimeout(ringTimer.current); clearTimeout(menuTimer.current); callRef.current = null; busyRef.current = false; setCall(null) }
  const yes = () => heard(lang.startsWith('ur') ? 'Ji haan, bhej dein' : 'Yes, please send it', 'button')
  const no = () => heard(lang.startsWith('ur') ? 'Nahi, cancel kar dein' : 'No, cancel it', 'button')
  const later = () => heard(lang.startsWith('ur') ? 'Abhi busy hoon, baad mein call karein' : "I'm busy, call me later", 'button')

  const cust = custs.find(c => c.phone === phone)

  return (
    <div className="space-y-6">
    <div>
      <h1 className="font-display text-4xl font-extrabold tracking-tight">Customer's phone</h1>
      <p className="text-stone-500 mt-1">See exactly what your customer experiences: the confirmation call with the Urdu / English menu, and WhatsApp-style chat.</p>
    </div>
    <div className="grid grid-cols-1 xl:grid-cols-[360px_minmax(0,1fr)] gap-10 items-start">
      {/* ---------- phone ---------- */}
      <div className="mx-auto w-[350px] h-[700px] rounded-[46px] bg-stone-900 phone-bezel p-3 shadow-2xl relative">
        <Island call={call} stage={stage} level={level} msgs={msgs} phone={phone} />
        <div className="keep-light h-full w-full rounded-[36px] overflow-hidden bg-[#fff7f0] flex flex-col relative">
          <div className="bg-brand-500 text-white px-4 pt-9 pb-3 flex items-center gap-3">
            <div className="h-9 w-9 rounded-full bg-white text-brand-600 grid place-items-center text-xs font-bold">RB</div>
            <div className="leading-tight"><div className="font-semibold text-sm">Rang Bazaar</div><div className="text-[11px] text-orange-100">You are {cust?.name || phone}</div></div>
          </div>
          <div ref={chatRef} className="flex-1 overflow-y-auto px-3 py-4 space-y-2.5">
            {msgs.map(m => (
              <div key={m.id} className={`flex ${m.direction === 'in' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[82%] rounded-2xl px-3 py-2 text-sm leading-snug shadow-sm ${m.direction === 'in' ? 'bg-brand-500 text-white rounded-br-md' : 'bg-white rounded-bl-md'}`}>
                  {m.direction === 'out' && <div className={`text-[10px] font-semibold mb-0.5 flex items-center gap-1 ${m.auto ? 'text-violet-500' : 'text-green-600'}`}>{m.auto ? <><Bot size={11} /> Bot reply</> : <><User size={11} /> Approved by owner</>}</div>}
                  {m.audio_url ? <>
                    <audio controls src={m.audio_url} className="h-8 w-52 max-w-full" />
                    <div className={`text-xs mt-1 italic ${m.direction === 'in' ? 'text-orange-100' : 'text-stone-500'}`}>“{m.text}”</div>
                  </> : m.text}
                  <div className={`text-[10px] mt-1 flex items-center gap-1.5 ${m.direction === 'in' ? 'text-orange-100' : 'text-stone-400'}`}>
                    {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    {m.direction === 'out' && <button onClick={() => speak(m.text)} title="Listen"><Volume2 size={11} /></button>}
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="px-3 pb-2 flex gap-1.5 overflow-x-auto">{QUICK.map(q => <button key={q} onClick={() => send(q)} className="chip bg-white text-stone-600 whitespace-nowrap border border-orange-100">{q}</button>)}</div>
          {chatErr && <div className="px-3 py-1.5 bg-red-50 text-red-600 text-[11px]">{chatErr}</div>}
          <div className="px-3 pt-2.5 pb-4 bg-white flex gap-2 items-center">
            {text.trim() ? <>
              <input className="input !rounded-full text-sm" placeholder="Type a message" value={text} onChange={e => setText(e.target.value)} onKeyDown={e => e.key === 'Enter' && send()} autoFocus />
              <button className="h-10 w-10 shrink-0 rounded-full bg-brand-500 text-white grid place-items-center" onClick={() => send()}><Send size={16} /></button>
            </> : <>
              <input className="input !rounded-full text-sm" placeholder="Message, or tap the mic for a voice note" value={text} onChange={e => setText(e.target.value)} />
              <VoiceNoteButton sender="customer" phone={phone} onSent={async () => { setChatErr(''); setMsgs(await api.messages(phone)) }} onError={m => { setChatErr(m); setTimeout(() => setChatErr(''), 6000) }} />
            </>}
          </div>

          {call && (
            <div className="absolute inset-0 z-10 bg-gradient-to-b from-brand-600 via-brand-700 to-stone-900 text-white flex flex-col items-center px-6 pt-14 pb-8 pop">
              <div className="text-xs text-orange-100 uppercase tracking-widest">{({ ringing: 'Incoming call', menu: 'Choose a language', bot: 'Bot is speaking', listening: 'Your turn: speak now', thinking: 'Working…', done: 'Call finished' } as const)[stage]}</div>
              <div className={`mt-5 h-20 w-20 rounded-full grid place-items-center transition ${stage === 'listening' ? 'bg-green-400 text-white' : 'bg-white text-brand-600'} ${stage === 'ringing' ? 'ring-pulse' : ''}`}
                style={stage === 'listening' && level > 0 ? { boxShadow: `0 0 0 ${6 + level * 30}px rgba(74,222,128,.25)` } : undefined}>
                {stage === 'bot' || stage === 'menu' ? <Bot size={34} /> : stage === 'listening' ? <Mic size={32} /> : <Phone size={32} className={stage === 'ringing' ? 'wiggle' : ''} />}
              </div>
              <div className="text-[11px] text-orange-100 mt-4">Rang Bazaar is calling</div>
              <div className="font-display text-2xl font-extrabold leading-tight">{call.order.customer_name || 'Customer'}</div>
              <div className="text-sm text-orange-100">{call.order.phone} · {call.order.city}</div>
              <div className="mt-2 chip bg-white/15 text-white">Order #{call.order.id} · {call.order.items} · {rs(call.order.cod_amount)}</div>

              {(stage === 'bot' || stage === 'menu') && <Wave />}
              {stage === 'menu' && <Keypad onKey={pressKey} />}
              {stage === 'menu' && <button className="mt-auto h-12 w-12 rounded-full bg-red-500 grid place-items-center" onClick={hangUp} title="Hang up"><PhoneOff size={20} /></button>}
              {stage === 'listening' && (
                <div className="mt-6 w-full text-center">
                  <LevelBar level={level} />
                  <div className="mt-3 min-h-10 text-sm">{interim ? <>“{interim}”</> : <span className="text-orange-100/80">{level < 0 ? 'Microphone blocked: allow it in the address bar' : 'Listening…'}</span>}</div>
                </div>
              )}
              {hint && <div className="mt-2 text-xs text-amber-200 text-center">{hint}</div>}

              {['bot', 'listening'].includes(stage) && (
                <div className="mt-auto w-full space-y-2">
                  {stuck && <button className="btn bg-white text-stone-800 w-full !py-2 text-sm" onClick={() => commit('', 'Marked as no answer')}>Mark as no answer</button>}
                  <form className="flex gap-1.5" onSubmit={e => { e.preventDefault(); if (typed.trim()) { heard(typed.trim(), 'typed'); setTyped('') } }}>
                    <input className="flex-1 min-w-0 rounded-full bg-white/15 px-3 py-1.5 text-sm placeholder:text-orange-100/70 outline-none focus:bg-white/25" placeholder="Or type the answer…" value={typed} onChange={e => setTyped(e.target.value)} />
                    <button className="h-8 w-8 rounded-full bg-white/20 grid place-items-center"><Send size={14} /></button>
                  </form>
                  <div className="grid grid-cols-3 gap-2">
                    <button className="btn bg-green-500 text-white !px-2 !py-2 text-sm" onClick={yes}>Yes</button>
                    <button className="btn bg-red-500 text-white !px-2 !py-2 text-sm" onClick={no}>No</button>
                    <button className="btn bg-white/15 text-white !px-2 !py-2 text-sm" onClick={later}>Later</button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <button className="btn bg-white/15 text-white !px-2 !py-1.5 text-xs" onClick={() => (stage === 'listening' ? (stopRef.current(), setStage('bot'), setHint('Mic paused.')) : startListening())}>{stage === 'listening' ? <><MicOff size={13} /> Mute</> : <><Mic size={13} /> Talk</>}</button>
                    <button className="btn bg-violet-500/80 text-white !px-2 !py-1.5 text-xs" onClick={answerAsBot} title="Let an answering machine / voicemail respond, to show bot detection"><Bot size={13} /> As bot</button>
                    <button className="btn bg-red-600/80 text-white !px-2 !py-1.5 text-xs" onClick={hangUp}><PhoneOff size={13} /> Hang up</button>
                  </div>
                </div>
              )}
              {stage === 'done' && result && <Outcome r={result} onClose={endCall} />}
              {stage === 'thinking' && <div className="mt-8 h-8 w-8 rounded-full border-2 border-white/30 border-t-white animate-spin" />}
              {stage === 'ringing' && <div className="mt-auto w-full">
                <div className="flex justify-center gap-16">
                  <button className="h-16 w-16 rounded-full bg-red-500 grid place-items-center" onClick={() => commit('', 'Customer declined the call')} title="Decline"><PhoneOff /></button>
                  <button className="h-16 w-16 rounded-full bg-green-500 grid place-items-center ring-pulse" onClick={pickUp} title="Answer"><Phone /></button>
                </div>
                <button className="mt-5 mx-auto flex items-center gap-1.5 text-xs text-orange-100 hover:text-white" onClick={() => { clearTimeout(ringTimer.current); stopRingtone(); answerAsBot() }}><Bot size={13} /> Let voicemail answer (bot)</button>
              </div>}
            </div>
          )}
        </div>
      </div>

      {/* ---------- live analysis ---------- */}
      <div className="space-y-6 min-w-0">
        <div className="card p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div><div className="font-semibold">Live call view</div><div className="text-sm text-stone-500">Every line is labelled, so you can see what the bot said and what the customer said.</div></div>
            {call && <div className="flex rounded-full bg-stone-100 p-0.5 text-xs font-semibold">{[['en-US', 'English'], ['ur-PK', 'Urdu']].map(([v, l]) => <button key={v} onClick={() => setLang(v)} className={`px-3 py-1 rounded-full ${lang === v ? 'bg-white text-brand-600 shadow-sm' : 'text-stone-500'}`}>Listen in {l}</button>)}</div>}
          </div>
          {call && (
            <div className="mb-5 rounded-2xl border border-orange-200 bg-brand-50 p-4 flex flex-wrap items-center gap-4">
              <span className={`h-11 w-11 rounded-xl grid place-items-center text-white ${stage === 'ringing' ? 'bg-brand-500 ring-pulse' : stage === 'done' ? 'bg-stone-400' : 'bg-green-500'}`}><PhoneIncoming size={20} /></span>
              <div className="min-w-0 flex-1">
                <div className="label">{stage === 'ringing' ? 'Ringing' : stage === 'done' ? 'Call ended' : 'On call with'}</div>
                <div className="font-display text-lg font-extrabold leading-tight">{call.order.customer_name} <span className="text-sm font-sans font-medium text-stone-500">· {call.order.phone} · {call.order.city}</span></div>
                <div className="text-sm text-stone-600">Order #{call.order.id}: {call.order.items} · {rs(call.order.cod_amount)} COD · {call.order.courier}</div>
              </div>
              <RiskBadge score={result?.risk_score ?? call.order.risk_score} />
            </div>
          )}
          {lines.length === 0 ? (
            <div className="text-center py-10 text-stone-400 text-sm"><PhoneIncoming className="mx-auto mb-3 text-brand-300" size={32} />No call yet. Start calls below, then answer on the phone.</div>
          ) : (
            <div className="space-y-3">
              {lines.map((l, i) => <TranscriptLine key={i} l={l} speaking={stage === 'bot' && i === lines.length - 1} sent={sent} />)}
              {stage === 'listening' && <div className="flex items-center gap-3 text-sm text-stone-400 pl-1"><Ear size={16} className="text-green-500" /> {interim ? <>Hearing: “{interim}”</> : 'Waiting for the customer to speak…'}</div>}
            </div>
          )}
        </div>

        <div className="max-w-xl">
          <div className="card p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="font-semibold">Call queue</div>
              <button className="btn-primary !py-1.5 !px-3 text-sm" onClick={async () => {
                const r = await api.runCalls(); setQueue(await api.callQueue()); setWaiting(await api.callsWaiting())
                if (r.skipped?.length) toast(`${r.skipped.map(x => x.name).join(', ')} can't be called: no phone number. Open the order to add one.`, 'err')
                else if (!r.queued) toast('No orders are waiting for a call.')
              }}><Phone size={14} /> Start calls</button>
            </div>
            {queue.length === 0 && !waiting.length && <div className="text-sm text-stone-400">No calls waiting.</div>}
            {queue.length === 0 && waiting.length > 0 && (
              <div className="space-y-1 mb-1">
                <div className="text-xs text-stone-500 mb-1">{waiting.filter(w => w.has_phone).length ? 'Waiting for a call. Press Start calls to ring them.' : 'Waiting, but they need a phone number first.'}</div>
                {waiting.map(w => (
                  <div key={w.order_id} className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm bg-stone-50">
                    <Phone size={14} className="text-stone-400" />
                    <span className="flex-1 min-w-0"><span className="block truncate font-medium">{w.name}</span><span className="block text-xs text-stone-400">{w.has_phone ? `${w.phone} · ${w.city}` : 'No phone number: open the order to add it'}</span></span>
                    {w.has_phone ? <span className="text-stone-400">{rs(w.cod_amount)}</span> : <span className="chip !py-0.5 bg-red-50 text-red-600">No number</span>}
                  </div>
                ))}
              </div>
            )}
            <div className="space-y-1 max-h-60 overflow-y-auto">
              {queue.map(q => (
                <button key={q.order.id} onClick={() => { setPhone(q.order.phone); if (call?.order.id !== q.order.id) { endCall(); setTimeout(() => ring(q), 50) } }}
                  className={`w-full flex items-center gap-3 rounded-xl px-3 py-2 text-left text-sm ${call?.order.id === q.order.id ? 'bg-brand-50' : 'hover:bg-stone-50'}`}>
                  <PhoneIncoming size={15} className="text-brand-500" />
                  <span className="flex-1 min-w-0"><span className="block truncate font-medium">{q.order.customer_name}</span><span className="block text-xs text-stone-400">{q.order.phone} · {q.order.city}</span></span>
                  {call?.order.id === q.order.id ? <span className="chip bg-green-500 text-white">On call</span> : <span className="text-stone-400">{rs(q.order.cod_amount)}</span>}
                </button>
              ))}
            </div>
            <div className="mt-5">
              <div className="label mb-1">Or chat as</div>
              <select className="input text-sm" value={phone} onChange={e => { setPhone(e.target.value); endCall() }}>
                {custs.map(c => <option key={c.id} value={c.phone}>{c.name} · {c.city} · {c.delivered} delivered, {c.refused} refused</option>)}
                <option value="03000000199">New customer</option>
              </select>
            </div>
          </div>
        </div>
      </div>
    </div>
    </div>
  )
}

const label = (o: string) => ({ confirmed: 'Order confirmed', cancel_requested: 'Wants to cancel', no_answer: 'No answer', unclear: 'Unclear answer', machine: 'Machine answered (bot detected)', error: 'Call not saved' } as any)[o] || o

function TranscriptLine({ l, speaking, sent }: { l: Line; speaking: boolean; sent: { i: number; parts: string[] } }) {
  if (l.who === 'system') return (
    <div className="flex items-center gap-3 text-xs text-stone-500 py-1"><div className="h-px flex-1 bg-orange-100" /><span className="font-semibold">{l.text}</span>{l.note && <span className="text-stone-400">{l.note}</span>}<div className="h-px flex-1 bg-orange-100" /></div>
  )
  const S = {
    bot: { icon: Bot, name: 'Bot', tag: 'AI voice', box: 'bg-violet-50 border-violet-100', badge: 'bg-violet-500 text-white' },
    human: { icon: User, name: 'Customer', tag: 'Human', box: 'bg-green-50 border-green-100', badge: 'bg-green-600 text-white' },
    machine: { icon: Bot, name: 'Bot detected', tag: 'Answering machine', box: 'bg-stone-100 border-stone-300', badge: 'bg-stone-700 text-white' },
    echo: { icon: ShieldAlert, name: 'Echo detected', tag: 'Bot heard itself', box: 'bg-amber-50 border-amber-200 line-through decoration-amber-400/60', badge: 'bg-amber-500 text-white' },
  }[l.who]
  const parts = speaking && sent.parts.length ? sent.parts : null
  return (
    <div className={`flex gap-3 ${l.who === 'human' ? 'flex-row-reverse text-right' : ''}`}>
      <span className={`h-9 w-9 shrink-0 rounded-xl grid place-items-center ${S.badge}`}><S.icon size={17} /></span>
      <div className={`rounded-2xl border px-4 py-3 max-w-[80%] ${S.box}`}>
        <div className={`flex items-center gap-2 text-[11px] font-semibold mb-1 ${l.who === 'human' ? 'justify-end' : ''}`}>
          <span>{S.name}</span><span className="chip !py-0 !px-2 bg-white/70 text-stone-500">{S.tag}</span>{speaking && <span className="text-violet-500">speaking…</span>}
        </div>
        <div className="text-sm text-stone-700 leading-relaxed">
          {parts ? parts.map((p, i) => <span key={i} className={i === sent.i ? 'bg-violet-200/70 rounded px-0.5' : i < sent.i ? '' : 'text-stone-400'}>{p} </span>) : l.text}
        </div>
        {l.note && (l.who === 'echo' || l.who === 'machine') && <div className={`text-[11px] mt-1 ${l.who === 'echo' ? 'text-amber-700' : 'text-stone-500'}`}>{l.note}</div>}
      </div>
    </div>
  )
}

function Wave() {
  return <div className="mt-6 flex items-end gap-1 h-10">{Array.from({ length: 14 }).map((_, i) => <span key={i} className="w-1.5 rounded-full bg-white/80 wave" style={{ animationDelay: `${i * 70}ms` }} />)}</div>
}
function LevelBar({ level }: { level: number }) {
  return <div className="flex items-end justify-center gap-1 h-8">{Array.from({ length: 16 }).map((_, i) => <span key={i} className="w-1.5 rounded-full transition-all duration-75" style={{ height: `${Math.max(12, Math.min(100, (level * 140) - Math.abs(i - 7.5) * 6))}%`, background: level * 16 > Math.abs(i - 7.5) ? '#4ade80' : 'rgba(255,255,255,.25)' }} />)}</div>
}
function Outcome({ r, onClose }: { r: any; onClose: () => void }) {
  const [Icon, color] = r.outcome === 'confirmed' ? [CheckCircle2, 'text-green-400'] : r.outcome === 'cancel_requested' ? [XCircle, 'text-red-400'] : r.outcome === 'machine' ? [Bot, 'text-violet-300'] : [HelpCircle, 'text-amber-300']
  return (
    <div className="mt-8 text-center pop w-full">
      <Icon size={46} className={`mx-auto ${color}`} />
      <div className="font-display text-xl font-extrabold mt-3">{label(r.outcome)}</div>
      <div className="text-sm text-orange-100 mt-1">{r.outcome === 'error' ? 'Nothing was changed' : `New risk score: ${r.risk_score}%`}</div>
      {r.outcome === 'machine' && <div className="text-xs text-orange-100 mt-1">Will be called again later</div>}
      {r.matched?.length > 0 && <div className="mt-3 flex flex-wrap justify-center gap-1">{r.matched.map((m: string) => <span key={m} className="chip bg-white/15">{m}</span>)}</div>}
      <button className="btn bg-white/15 text-white mt-6 !py-2 text-sm" onClick={onClose}>Close</button>
    </div>
  )
}

function Keypad({ onKey }: { onKey: (k: string) => void }) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#']
  const sub: Record<string, string> = { '1': 'اردو', '2': 'English' }
  return (
    <div className="mt-5 grid grid-cols-3 gap-2.5">
      {keys.map(k => (
        <button key={k} onClick={() => onKey(k)} className={`h-14 w-14 rounded-full grid place-items-center leading-none transition active:scale-90 ${sub[k] ? 'bg-white text-brand-600 ring-pulse' : 'bg-white/15 text-white'}`}>
          <span className="text-xl font-semibold">{k}</span>{sub[k] && <span className="text-[9px] font-bold -mt-2">{sub[k]}</span>}
        </button>
      ))}
    </div>
  )
}
