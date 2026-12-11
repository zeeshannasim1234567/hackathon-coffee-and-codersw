import { useEffect, useRef, useState } from 'react'
import { Bell as BellIcon, PhoneCall, MessageCircleReply, CheckCircle2, XCircle, Sparkles, Truck, Ban, ClipboardCheck, Hand } from 'lucide-react'
import { api, type FeedItem } from './api'
import { timeAgo } from './components'
import type { Go } from './App'

const ICON: Record<string, any> = { call: PhoneCall, auto_reply: MessageCircleReply, dispatch: Truck, cancel: Ban, cancel_order: Ban, book_order: ClipboardCheck, order_booked: ClipboardCheck, send_reply: MessageCircleReply, reply: MessageCircleReply }
const OUTCOME: Record<string, string> = { confirmed: 'confirmed', cancel_requested: 'wants to cancel', no_answer: "didn't pick up", unclear: 'answer unclear', machine: 'voicemail answered' }
const where = (f: FeedItem) => (f.kind === 'call' ? 'orders' : f.kind === 'auto_reply' || f.kind.includes('reply') ? 'chats' : f.kind.includes('dispatch') || f.kind.includes('manifest') ? 'money' : 'orders')

/** Top-bar bell: what happened since you last looked (calls answered, auto-replies, your decisions) and decisions waiting. */
export default function Bell({ go, pending, dark }: { go: Go; pending: number; dark?: boolean }) {
  const [feed, setFeed] = useState<FeedItem[]>([])
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(() => localStorage.getItem('bellSeen') || new Date(0).toISOString())
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { const f = () => api.feed().then(setFeed).catch(() => {}); f(); const t = setInterval(f, 5000); return () => clearInterval(t) }, [])
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    addEventListener('mousedown', close); return () => removeEventListener('mousedown', close)
  }, [open])
  const fresh = feed.filter(f => f.at > seen)
  const toggle = () => {
    if (!open && feed[0]) { const s = feed[0].at; localStorage.setItem('bellSeen', s); setTimeout(() => setSeen(s), 1500) }  // keep "new" dots visible for a moment
    setOpen(o => !o)
  }
  const n = fresh.length
  return (
    <div className="relative" ref={box}>
      <button onClick={toggle} className={`relative h-9 w-9 grid place-items-center rounded-xl transition ${dark ? "text-stone-200 hover:bg-white/10" : "text-stone-600 hover:bg-white"}`} title="Updates">
        <BellIcon size={18} className={n ? 'bell-ring' : ''} />
        {n > 0 && <span className="absolute -top-0.5 -right-0.5 h-[18px] min-w-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold grid place-items-center ring-2 ring-[#fbf7f2]">{n > 9 ? '9+' : n}</span>}
      </button>
      {open && (
        <div className="theme-dark popup absolute right-0 top-11 w-[340px] max-w-[90vw] card !rounded-2xl pop overflow-hidden z-50">
          <div className="px-4 py-3 border-b border-stone-100 flex items-center justify-between">
            <span className="font-semibold">Updates</span>
            {n > 0 && <span className="text-xs text-stone-400">{n} new</span>}
          </div>
          {pending > 0 && (
            <button onClick={() => { setOpen(false); go('today') }} className="w-full flex items-center gap-3 px-4 py-3 bg-brand-50/70 hover:bg-brand-50 text-left border-b border-brand-100">
              <span className="h-8 w-8 rounded-full bg-brand-500 text-white grid place-items-center shrink-0"><Hand size={15} /></span>
              <span className="text-sm font-semibold text-brand-800">{pending} {pending === 1 ? 'decision is' : 'decisions are'} waiting for you</span>
            </button>
          )}
          <div className="max-h-[360px] overflow-y-auto divide-y divide-stone-50">
            {feed.slice(0, 12).map((f, i) => {
              const mine = f.who === 'you'
              const Icon = mine ? (f.decision === 'approved' ? CheckCircle2 : XCircle) : ICON[f.kind] || Sparkles
              const text = mine ? `You ${f.decision}: ${f.text}` : f.kind === 'call' ? `Call: ${f.text} ${OUTCOME[f.outcome || ''] || f.outcome || ''}` : f.text
              const isNew = f.at > seen
              return (
                <button key={i} onClick={() => { setOpen(false); go(where(f)) }} className={`w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-stone-50 ${isNew ? 'bg-sky-50/40' : ''}`}>
                  <span className={`h-8 w-8 rounded-full grid place-items-center shrink-0 ${mine ? (f.decision === 'approved' ? 'bg-green-50 text-green-600' : 'bg-red-50 text-red-500') : 'bg-stone-100 text-stone-600'}`}><Icon size={14} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-stone-700 leading-snug line-clamp-2">{text}</span>
                    {f.quote && <span className="block text-xs text-stone-400 truncate" dir="auto">“{f.quote}”</span>}
                    <span className="block text-[11px] text-stone-400 mt-0.5">{timeAgo(f.at)}</span>
                  </span>
                  {isNew && <span className="h-2 w-2 rounded-full bg-sky-500 mt-2 shrink-0" />}
                </button>
              )
            })}
            {!feed.length && <div className="px-4 py-8 text-center text-sm text-stone-400">No updates yet.</div>}
          </div>
        </div>
      )}
    </div>
  )
}
