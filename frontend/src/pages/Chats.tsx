import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Send, Sparkles, Mic, Plus, Search, NotebookPen, Package, Check, X, Pencil, Loader2, UserRound, Store } from 'lucide-react'
import { prefetchVoice } from '../voice'
import { api, type Draft, type Message, type Thread } from '../api'
import { Avatar, ListenButton, stopAllVoice, MicButton, VoiceNoteButton, VoicePlayer, toast, timeAgo } from '../components'
import { rs } from '../api'
import type { Go } from '../App'

const CUSTOMER_SAMPLES = [
  'bhai mera parcel kahan hai? 3 din ho gaye',
  'Hi, when will my parcel arrive?',
  'shoes ka size chhota aaya hai aur aik toota hua bhi hai, exchange karwa dein',
  'bhai mera order cancel kar dein, ab nahi chahiye',
  'mujhe 2 lawn suit chahiye, gali 5 masjid ke samne, rawalpindi, 5500 cod',
]
const OWNER_SAMPLES = [
  'Sana ko Islamabad bhejna hai teen kurtiyan aur ek dupatta, total 6200 COD, number 0300 0000103, G-11/2 street 41 house 221',
  'Kamran bhai ko 1 perfume bhej do COD',
]
const INTENT: Record<string, string> = { order: 'Order', tracking: 'Where is my parcel', complaint: 'Complaint', cancel: 'Cancel request', other: 'Question' }

export default function Chats({ arg, go }: { arg?: string; go: Go }) {
  const [threads, setThreads] = useState<Thread[]>([])
  const [sel, setSel] = useState<string>(arg || '')
  const [msgs, setMsgs] = useState<Message[]>([])
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [customers, setCustomers] = useState<any[]>([])
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [newPhone, setNewPhone] = useState<string | null>(null)
  const [asCustomer, setAsCustomer] = useState(false)  // demo only: type a message as if the customer sent it
  const scroller = useRef<HTMLDivElement>(null)

  const loadList = async () => {
    const [t, d] = await Promise.all([api.threads(), api.drafts()])
    setThreads(t); setDrafts(d)
    setSel(s => s || (innerWidth >= 768 ? t[0]?.key || '' : ''))
  }
  const loadThread = async (key = sel) => { if (key) setMsgs(await api.messages(key)) }
  useEffect(() => { loadList(); api.customers().then(setCustomers); const t = setInterval(loadList, 4000); return () => clearInterval(t) }, [])
  useEffect(() => { loadThread(); const t = setInterval(() => loadThread(), 4000); return () => { clearInterval(t); stopAllVoice() } }, [sel])
  useEffect(() => { const el = scroller.current; if (el) el.scrollTop = el.scrollHeight }, [msgs.length, sel, drafts.length])
  // get the newest messages' audio ready, so Listen plays at once
  useEffect(() => { prefetchVoice(msgs.filter(m => m.text && !m.audio_url).slice(-8).map(m => ({ text: m.text, kind: 'message' as const }))) }, [msgs.length, sel])

  const isMe = sel === 'me'
  const thread = threads.find(t => t.key === sel)
  const cust = customers.find(c => c.phone === sel)
  const name = thread?.name || cust?.name || sel
  const ids = new Set(msgs.map(m => m.id))
  const pending = useMemo(() => drafts.filter(d => d.message_id && ids.has(d.message_id)), [drafts, msgs])
  const list = threads.filter(t => !q || (t.name + t.phone + t.last).toLowerCase().includes(q.toLowerCase()))

  const send = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    try {
      if (isMe) after(await api.send(text, 'owner'))
      else if (asCustomer) after(await api.send(text, 'customer', sel))
      else { await api.reply(sel, text.trim()); loadList(); loadThread() }   // the owner's own reply: goes out from the shop's side
      setText('')
    } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) }
  }
  const after = (r: any) => {
    toast(r.auto_reply ? 'Answered instantly from your records.' : r.draft_id ? `Read as “${INTENT[r.intent] || r.intent}”. A suggested reply is waiting for you.` : 'Received.')
    loadList(); loadThread()
  }
  const startNew = () => {
    const p = (newPhone || '').replace(/\D/g, '')
    if (p.length < 10) return toast('Enter an 11-digit phone, e.g. 03000000120', 'err')
    setNewPhone(null); setSel(p.startsWith('0') ? p : '0' + p); setMsgs([])
  }

  return (
    <div className="card !rounded-[28px] overflow-hidden grid md:grid-cols-[320px_minmax(0,1fr)] h-[calc(100vh-170px)] min-h-[560px]">
      {/* thread list */}
      <div className={`border-r border-stone-200/70 flex flex-col min-h-0 ${sel ? 'hidden md:flex' : 'flex'}`}>
        <div className="p-4 space-y-3 border-b border-stone-100">
          <div className="flex items-center justify-between">
            <h1 className="font-display text-2xl font-extrabold">Chats</h1>
            <button onClick={() => setNewPhone('')} className="h-9 w-9 rounded-xl bg-brand-50 text-brand-600 grid place-items-center" title="New chat"><Plus size={18} /></button>
          </div>
          {newPhone !== null && (
            <div className="flex gap-2 pop">
              <input autoFocus className="input text-sm" placeholder="Customer phone" value={newPhone} onChange={e => setNewPhone(e.target.value)} onKeyDown={e => e.key === 'Enter' && startNew()} />
              <button className="btn-primary !px-3 text-sm" onClick={startNew}>Open</button>
            </div>
          )}
          <div className="relative"><Search size={15} className="absolute left-3 top-2.5 text-stone-400" /><input className="input !pl-9 text-sm !bg-stone-50 !border-transparent" placeholder="Search" value={q} onChange={e => setQ(e.target.value)} /></div>
        </div>
        <div className="flex-1 overflow-y-auto p-2">
          {list.map(t => (
            <button key={t.key} onClick={() => setSel(t.key)} className={`w-full flex items-center gap-3 rounded-2xl px-3 py-3 text-left transition ${sel === t.key ? 'bg-brand-50' : 'hover:bg-stone-50'}`}>
              {t.key === 'me' ? <span className="h-11 w-11 rounded-full bg-stone-900 text-white grid place-items-center shrink-0"><NotebookPen size={18} /></span> : <Avatar name={t.name} size={44} />}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2"><span className="font-semibold truncate">{t.name}</span><span className="ml-auto text-[11px] text-stone-400 shrink-0">{timeAgo(t.last_at)}</span></div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="text-sm text-stone-500 truncate flex-1">{t.last_dir === 'out' && 'You: '}{t.last_voice && <Mic size={12} className="inline mr-1" />}{t.last}</span>
                  {t.pending > 0 && <span className="chip !py-0.5 bg-brand-500 text-white shrink-0"><Sparkles size={10} /> {t.pending}</span>}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* conversation */}
      <div className={`flex-col min-h-0 min-w-0 bg-[#fdfaf6] chat-pane ${sel ? 'flex' : 'hidden md:flex'}`}>
        {!sel ? <div className="m-auto text-stone-400 text-sm">Pick a chat</div> : <>
          <div className="flex items-center gap-3 px-4 sm:px-5 py-3 bg-white border-b border-stone-200/70">
            <button className="md:hidden -ml-1 p-1" onClick={() => setSel('')}><ArrowLeft size={20} /></button>
            {isMe ? <span className="h-10 w-10 rounded-full bg-stone-900 text-white grid place-items-center"><NotebookPen size={17} /></span> : <Avatar name={name} />}
            <div className="min-w-0 flex-1">
              <div className="font-semibold truncate">{name}</div>
              <div className="text-xs text-stone-400 truncate">{isMe ? 'Speak or type orders here, the assistant fills in the details' : [sel, cust?.city, cust && `${cust.delivered} delivered · ${cust.refused} refused before`].filter(Boolean).join(' · ')}</div>
            </div>
            {!isMe && cust?.refused > 0 && <span className="chip bg-red-50 text-red-600 hidden sm:inline-flex">Refused {cust.refused} before</span>}
            {!isMe && <button className="btn-quiet !py-1.5 !px-3 text-xs hidden sm:inline-flex" onClick={() => go('orders')}><Package size={14} /> Orders</button>}
          </div>

          <div ref={scroller} className="flex-1 overflow-y-auto px-4 sm:px-8 py-5 space-y-2.5">
            {!msgs.length && <div className="text-center text-sm text-stone-400 py-10">No messages yet. Use the box below to simulate one{isMe ? '' : ' from this customer'}.</div>}
            {msgs.map(m => {
              const mine = isMe || m.direction === 'out'
              return (
                <Fragment key={m.id}>
                <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-[15px] leading-relaxed shadow-sm ${mine ? (m.auto ? 'bg-amber-50 border border-amber-100 rounded-br-md' : 'bg-brand-100/80 rounded-br-md') : 'bg-white border border-stone-200/60 rounded-bl-md'}`}>
                    {!isMe && mine && <div className={`flex items-center gap-1 text-[11px] font-bold mb-1 ${m.auto ? 'text-amber-700' : 'text-brand-700'}`}>{m.auto ? <><Sparkles size={11} /> Auto-reply from your records</> : <><Store size={11} /> You</>}</div>}
                    {m.audio_url ? <><VoicePlayer src={m.audio_url} /><div className="text-sm italic text-stone-500 mt-1.5" dir="auto">“{m.text}”</div></>
                      : <div className={/[؀-ۿ]/.test(m.text) ? 'text-right' : ''} dir="auto">{m.channel === 'voice' && <Mic size={12} className="inline mr-1 text-brand-600" />}{m.text}</div>}
                    <div className="flex items-center justify-end gap-2 mt-1 text-[10px] text-stone-400">
                      {!m.audio_url && m.text && <ListenButton key={m.id + m.text} text={m.text} className="mr-auto -ml-1.5" />}
                      {m.direction === 'in' && m.intent && <span className="font-semibold uppercase tracking-wide">{INTENT[m.intent] || m.intent}</span>}
                      {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </div>
                </div>
                {/* the assistant's suggestion sits right under the message it answers */}
                {pending.filter(d => d.message_id === m.id).map(d => <Suggestion key={d.id} d={d} onDone={() => { loadList(); loadThread() }} go={go} />)}
                </Fragment>
              )
            })}
          </div>

          <div className="bg-white border-t border-stone-200/70 p-3 space-y-2">
            {!isMe && (
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-xl bg-stone-100 p-0.5 text-xs font-semibold shrink-0">
                  <button onClick={() => setAsCustomer(false)} className={`rounded-lg px-2.5 py-1 inline-flex items-center gap-1 transition ${!asCustomer ? 'bg-white shadow text-brand-700' : 'text-stone-500'}`}><Store size={12} /> Reply as you</button>
                  <button onClick={() => setAsCustomer(true)} className={`rounded-lg px-2.5 py-1 inline-flex items-center gap-1 transition ${asCustomer ? 'bg-white shadow text-stone-800' : 'text-stone-500'}`}><UserRound size={12} /> As {name.split(' ')[0]}</button>
                </div>
                {asCustomer && <div className="flex gap-1.5 overflow-x-auto no-scrollbar min-w-0">{CUSTOMER_SAMPLES.map(s => <button key={s} onClick={() => setText(s)} className="shrink-0 chip bg-stone-100 text-stone-600 hover:bg-stone-200 max-w-[200px]"><span className="truncate">{s}</span></button>)}</div>}
              </div>
            )}
            {isMe && (
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                <span className="text-[11px] font-semibold text-stone-400 self-center shrink-0 mr-1">Try:</span>
                {OWNER_SAMPLES.map(s => <button key={s} onClick={() => setText(s)} className="shrink-0 chip bg-stone-100 text-stone-600 hover:bg-stone-200 max-w-[220px]"><span className="truncate">{s}</span></button>)}
              </div>
            )}
            <div className="flex items-end gap-2">
              <textarea rows={1} className="input text-sm resize-none !rounded-2xl min-h-[42px] max-h-32" placeholder={isMe ? 'Type or speak an order…' : asCustomer ? `Write as ${name}…` : `Reply to ${name}…`} value={text}
                onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
              {(isMe || !asCustomer) && <MicButton compact hint="order" onText={t => setText(t)} />}
              {text.trim() || (!isMe && !asCustomer) ? <button disabled={busy || !text.trim()} onClick={send} title={!isMe && !asCustomer ? 'Send to the customer' : 'Send'} className="h-10 w-10 shrink-0 rounded-full bg-brand-500 text-white grid place-items-center disabled:opacity-50">{busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}</button>
                : <VoiceNoteButton sender={isMe ? 'owner' : 'customer'} phone={isMe ? '' : sel} onSent={after} onError={m => toast(m, 'err')} />}
            </div>
          </div>
        </>}
      </div>
    </div>
  )
}

/** The assistant's suggestion inside a chat: one short line saying what it is, the exact message, and one clear button. */
function Suggestion({ d, onDone, go }: { d: Draft; onDone: () => void; go: Go }) {
  const p = d.payload || {}, o = d.order
  const original: string = p.text || p.reply || ''
  const [msg, setMsg] = useState(original)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState<'' | 'yes' | 'no'>('')
  useEffect(() => { setMsg(original); setEditing(false) }, [d.id])
  const order = p.order || o || {}
  const head = d.action === 'book_order' ? 'New order to save'
    : d.action === 'cancel_order' ? `Cancel order #${d.order_id}?`
    : d.action === 'dispatch' ? `Ship order #${d.order_id}?`
    : `Suggested reply · ${INTENT[p.intent] || 'Question'}`
  const facts = ['book_order', 'cancel_order', 'dispatch'].includes(d.action)
    ? [order.items, order.cod_amount != null && rs(order.cod_amount), order.city, o && `risk ${o.risk_score}%`].filter(Boolean).join(' · ') : ''
  const yes = d.action === 'book_order' ? 'Save order' : d.action === 'cancel_order' ? 'Cancel order' : d.action === 'dispatch' ? 'Ship' : 'Send'
  const act = async (ok: boolean) => {
    setBusy(ok ? 'yes' : 'no')
    try {
      if (ok) {
        const key = d.action === 'send_reply' ? 'text' : 'reply'
        await api.approve(d.id, msg.trim() && msg !== original ? { [key]: msg.trim() } : undefined)
        toast(d.action === 'send_reply' ? 'Reply sent.' : 'Done.')
      } else { await api.reject(d.id, 'Owner dismissed'); toast('Dismissed. Nothing was sent.') }
      onDone()
    } catch (e: any) { toast(e.message, 'err') } finally { setBusy('') }
  }
  return (
    <div className="flex justify-end pt-1 pop">
      <div className="w-full max-w-md rounded-2xl rounded-br-md border border-dashed border-brand-300 bg-white/80 px-3.5 py-3 shadow-sm">
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-brand-700">
          <Sparkles size={12} /> {head}
          {d.action === 'book_order' && d.order_id && <button onClick={() => go('orders/' + d.order_id)} className="ml-auto text-stone-400 hover:text-brand-700 font-semibold">Details</button>}
        </div>
        {facts && <div className="text-sm font-semibold text-stone-800 mt-1">{facts}</div>}
        {(original || editing) && (editing
          ? <textarea autoFocus rows={3} dir="auto" className="input text-sm mt-2 !rounded-xl" value={msg} onChange={e => setMsg(e.target.value)} />
          : <div className="text-sm text-stone-700 mt-1.5 leading-relaxed" dir="auto"><span className="text-stone-400">{d.action === 'send_reply' ? '' : 'Message: '}</span>“{msg}”</div>)}
        <div className="flex items-center gap-1.5 mt-2.5">
          <button disabled={!!busy} onClick={() => act(true)} className="btn-primary !py-1.5 !px-3.5 text-sm">{busy === 'yes' ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} {yes}</button>
          {original && <button disabled={!!busy} onClick={() => setEditing(e => !e)} className="btn-quiet !py-1.5 !px-3 text-sm"><Pencil size={13} /> {editing ? 'Done' : 'Edit'}</button>}
          <button disabled={!!busy} onClick={() => act(false)} className="ml-auto text-xs font-semibold text-stone-400 hover:text-red-600 inline-flex items-center gap-1 px-2 py-1">{busy === 'no' ? <Loader2 size={12} className="animate-spin" /> : <X size={12} />} Dismiss</button>
        </div>
      </div>
    </div>
  )
}
