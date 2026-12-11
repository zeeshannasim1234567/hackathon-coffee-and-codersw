import { useEffect, useMemo, useState } from 'react'
import { Play, Pause, PhoneCall, MessageCircleReply, Truck, Ban, FileDown, ClipboardCheck, Sparkles, CheckCircle2, XCircle, ArrowUpRight, ChevronDown, Check, Loader2 } from 'lucide-react'
import { api, rs, type Draft, type FeedItem } from '../api'
import { ApprovalCard, Avatar, celebrate, describe, timeAgo, toast } from '../components'
import { hasUrduVoice, prefetchSentences, speak, stopSpeaking } from '../voice'
import type { Go } from '../App'

const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening' }
const hm = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`)
const SAFE = 30   // risk at or below this: one-tap ship is offered
const riskColor = (r: number) => (r > 60 ? '#ef4444' : r > SAFE ? '#f59e0b' : '#4ade80')

// Decisions grouped by what the owner has to do, most urgent first. Each group has one accent colour.
type Group = { id: string; title: string; hint: string; accent: string; actions: string[] }
const GROUPS: Group[] = [
  { id: 'cancel', title: 'Wants to cancel', hint: 'Decide before anything ships', accent: '#ef4444', actions: ['cancel_order', 'return_parcel'] },
  { id: 'new', title: 'New orders', hint: 'Approve, then the bot calls them', accent: '#fb923c', actions: ['book_order'] },
  { id: 'ship', title: 'Ready to ship', hint: 'Customers said yes on the call', accent: '#fbbf24', actions: ['dispatch'] },
  { id: 'reply', title: 'Replies to send', hint: 'Questions the records can’t answer', accent: '#fed7aa', actions: ['send_reply'] },
  { id: 'manifest', title: 'Courier manifest', hint: 'The list for the courier pickup', accent: '#a8a29e', actions: ['export_manifest'] },
]
// Order pipeline, left to right, for the status bar
const PIPE: { k: string[]; label: string; color: string }[] = [
  { k: ['draft', 'call_pending', 'calling', 'no_answer', 'unclear', 'machine'], label: 'Being confirmed', color: '#fb923c' },
  { k: ['confirmed'], label: 'Ready to ship', color: '#fbbf24' },
  { k: ['booked'], label: 'Shipped', color: '#4ade80' },
  { k: ['cancel_requested', 'cancelled', 'rejected', 'returning'], label: 'Stopped', color: '#57534e' },
]
const SHADES = ['#f97316', '#fdba74', '#c2410c', '#fed7aa', '#7c2d12']

export default function Today({ go, stats }: { go: Go; stats: { minutes_saved: number; rs_saved: number; pending: number } }) {
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [feed, setFeed] = useState<FeedItem[]>([])
  const [sum, setSum] = useState<any>(null)
  const [group, setGroup] = useState<string | null>(null)
  const [row, setRow] = useState<number | null>(null)
  const [lang, setLang] = useState<'ur' | 'en'>('en')
  const [playing, setPlaying] = useState(false)
  const [loaded, setLoaded] = useState(false)

  const load = async () => {
    const [d, f, s] = await Promise.all([api.drafts(), api.feed(), api.summary()])
    setDrafts(d); setFeed(f); setSum(s); setLoaded(true)
  }
  useEffect(() => { load(); const t = setInterval(load, 4000); return () => { clearInterval(t); stopSpeaking() } }, [])

  const groups = useMemo(() => GROUPS.map(g => ({
    ...g, items: drafts.filter(d => g.actions.includes(d.action)).sort((a, b) => (b.order?.risk_score || 0) - (a.order?.risk_score || 0) || b.id - a.id),
  })).filter(g => g.items.length), [drafts])
  const total = drafts.length
  const openGroup = groups.find(g => g.id === group)

  const play = () => {
    if (playing) { stopSpeaking(); setPlaying(false); return }
    const text = lang === 'en' ? sum.text_en : hasUrduVoice() ? sum.text_urdu : sum.text_ur
    setPlaying(true)
    speak(text, () => setPlaying(false), undefined, { kind: lang === 'ur' ? 'ur-female' : 'auto', stream: true })
  }
  // render both briefings in the background whenever their words change, so Play starts at once
  const urText = sum ? (hasUrduVoice() ? sum.text_urdu : sum.text_ur) : ''
  useEffect(() => { if (sum?.text_en) prefetchSentences(sum.text_en, 'auto') }, [sum?.text_en])
  useEffect(() => { if (urText) prefetchSentences(urText, 'ur-female') }, [urText])

  const pct = Math.min(1, stats.minutes_saved / 480)   // share of an 8-hour day already done for the owner
  const pipe = sum ? PIPE.map(p => ({ ...p, n: p.k.reduce((a, k) => a + (sum.status_counts?.[k] || 0), 0) })) : []
  const pipeTotal = pipe.reduce((a, p) => a + p.n, 0) || 1

  return (
    <div className="max-w-6xl mx-auto space-y-8 text-stone-100">
      {/* ---------- hero: straight on the canvas ---------- */}
      <section className="flex flex-col md:flex-row md:items-end gap-8 pt-2 rise">
        <div className="flex-1 min-w-0">
          <p className="text-orange-300/80 text-sm font-medium tracking-wide">{sum?.date}</p>
          <h1 className="font-display text-5xl sm:text-6xl font-extrabold tracking-tight mt-1 text-white">{greet()}.</h1>
          <p className="text-xl text-stone-300 mt-3">
            {!loaded ? 'Loading your shop…' : total ? <><span className="text-orange-400 font-bold">{total} {total === 1 ? 'decision needs' : 'decisions need'} you.</span> Everything else is handled.</> : 'Nothing needs you right now.'}
          </p>
          {sum && (
            <div className="mt-6 inline-flex items-center gap-2 rounded-full bg-white/[0.06] border border-white/10 p-1 pr-1.5 backdrop-blur transition hover:border-orange-400/60 hover:bg-white/10">
              <button onClick={play} className={`h-11 w-11 rounded-full grid place-items-center text-white transition-transform hover:scale-105 ${playing ? 'bg-white !text-stone-900' : 'bg-brand-500 shadow-lg shadow-orange-500/40'}`} title="Listen to today's briefing">
                {playing ? <Pause size={17} /> : <Play size={17} className="ml-0.5" />}
              </button>
              <span className="text-sm font-semibold pr-1">{playing ? 'Playing briefing…' : "Today's briefing"}</span>
              <div className="flex bg-black/30 rounded-full p-0.5 text-[11px] font-semibold">
                {(['en', 'ur'] as const).map(l => <button key={l} onClick={() => { stopSpeaking(); setPlaying(false); setLang(l) }} className={`px-2.5 py-1 rounded-full transition ${lang === l ? 'bg-white text-stone-900' : 'text-stone-400 hover:text-white'}`}>{l === 'ur' ? 'اردو' : 'EN'}</button>)}
              </div>
            </div>
          )}
        </div>
        <div className="flex items-center gap-6 shrink-0">
          <div className="relative h-36 w-36">
            <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
              <circle cx="60" cy="60" r="50" fill="none" stroke="rgba(255,255,255,.08)" strokeWidth="10" />
              <circle cx="60" cy="60" r="50" fill="none" stroke="url(#ring)" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${pct * 314} 314`} className="transition-[stroke-dasharray] duration-1000" />
              <defs><linearGradient id="ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fdba74" /><stop offset="1" stopColor="#ea580c" /></linearGradient></defs>
            </svg>
            <div className="absolute inset-0 grid place-items-center text-center leading-tight">
              <div><div className="font-display text-3xl font-extrabold text-white">{hm(stats.minutes_saved)}</div><div className="text-[10px] text-stone-400 uppercase tracking-widest mt-0.5">work done</div></div>
            </div>
          </div>
          <div className="space-y-3">
            <div><div className="text-stone-400 text-xs">Saved on returns</div><div className="font-display text-2xl font-extrabold text-white">{rs(stats.rs_saved)}</div></div>
            <div><div className="text-stone-400 text-xs">Handled for you</div><div className="font-display text-2xl font-extrabold text-white">{feed.length}</div></div>
          </div>
        </div>
      </section>

      {/* ---------- the shop at a glance: each card is the data itself ---------- */}
      {sum && (
        <section className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Glance title="Risky orders" big={String(sum.risky_orders.length)} note="Check before they ship" onClick={() => go('orders/risky')} delay={0}>
            <div className="flex items-end gap-1.5 h-14">
              {sum.risky_orders.slice(0, 8).map((o: any, i: number) => (
                <div key={o.id} title={`${o.customer_name}: ${o.risk_score}%`} className="flex-1 rounded-t-md bar-grow" style={{ height: `${Math.max(12, o.risk_score)}%`, background: riskColor(o.risk_score), animationDelay: `${i * 70}ms` }} />
              ))}
              {!sum.risky_orders.length && <div className="text-xs text-stone-500 self-center">None right now</div>}
            </div>
          </Glance>
          <Glance title="Parcels stuck" big={String(sum.stuck.length)} note="Days since the courier's last update" onClick={() => go('money/stuck')} delay={60}>
            <div className="space-y-1.5">
              {sum.stuck.slice(0, 3).map((p: any, i: number) => (
                <div key={p.id} className="flex items-center gap-2 text-[11px] text-stone-400">
                  <span className="w-14 truncate">{p.customer_name.split(' ')[0]}</span>
                  <div className="flex-1 h-2 rounded-full bg-white/5 overflow-hidden"><div className="h-full rounded-full bg-amber-400 bar-grow-x" style={{ width: `${Math.min(100, p.days_since_update / 7 * 100)}%`, animationDelay: `${i * 90}ms` }} /></div>
                  <span className="w-6 text-right text-amber-300 font-semibold">{p.days_since_update}d</span>
                </div>
              ))}
              {!sum.stuck.length && <div className="text-xs text-stone-500">All parcels moving</div>}
            </div>
          </Glance>
          <Glance title="Owed by couriers" big={rs(sum.unpaid_total)} note="Cash on delivery not paid yet" onClick={() => go('money/owed')} delay={120}>
            <div className="flex h-3 rounded-full overflow-hidden bg-white/5">
              {sum.unpaid_by_courier.map((c: any, i: number) => <div key={c.courier} title={`${c.courier}: ${rs(c.amount)}`} className="h-full bar-grow-x" style={{ width: `${c.amount / (sum.unpaid_total || 1) * 100}%`, background: SHADES[i % SHADES.length], animationDelay: `${i * 90}ms` }} />)}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-[11px] text-stone-400">
              {sum.unpaid_by_courier.map((c: any, i: number) => <span key={c.courier} className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: SHADES[i % SHADES.length] }} />{c.courier}</span>)}
            </div>
          </Glance>
          <Glance title="Orders in the pipeline" big={String(pipeTotal)} note={sum.calls_pending ? `${sum.calls_pending} confirmation ${sum.calls_pending === 1 ? 'call' : 'calls'} waiting` : 'No calls waiting'} onClick={() => go(sum.calls_pending ? 'phone' : 'orders')} delay={180}>
            <div className="flex h-3 rounded-full overflow-hidden bg-white/5 gap-0.5">
              {pipe.filter(p => p.n).map((p, i) => <div key={p.label} title={`${p.label}: ${p.n}`} className="h-full bar-grow-x" style={{ width: `${p.n / pipeTotal * 100}%`, background: p.color, animationDelay: `${i * 90}ms` }} />)}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-[11px] text-stone-400">
              {pipe.filter(p => p.n).map(p => <span key={p.label} className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: p.color }} />{p.label} {p.n}</span>)}
            </div>
          </Glance>
        </section>
      )}

      <div className="grid lg:grid-cols-[1fr_320px] gap-6 items-start">
        {/* ---------- decisions, grouped ---------- */}
        <section>
          <h2 className="font-display text-2xl font-extrabold text-white mb-3">Needs your decision</h2>
          {groups.length > 0 ? (
            <div className="space-y-3">
              <div className="grid sm:grid-cols-2 gap-3">
                {groups.map((g, gi) => {
                  const on = g.id === group, money = g.items.reduce((n, d) => n + (d.order?.cod_amount || 0), 0)
                  return (
                    <button key={g.id} onClick={() => { setGroup(on ? null : g.id); setRow(null) }} style={{ animationDelay: `${gi * 50}ms`, ...(on ? { borderColor: g.accent, boxShadow: `0 0 0 1px ${g.accent}, 0 18px 40px -20px ${g.accent}` } : {}) }}
                      className="rise glass glass-hover text-left p-4 relative overflow-hidden">
                      <span className="absolute left-0 top-4 bottom-4 w-1 rounded-r-full" style={{ background: g.accent }} />
                      <div className="flex items-start gap-3 pl-2">
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-white">{g.title}</div>
                          <div className="text-xs text-stone-400 truncate">{g.hint}</div>
                        </div>
                        <span className="font-display text-3xl font-extrabold leading-none" style={{ color: g.accent }}>{g.items.length}</span>
                      </div>
                      <div className="flex items-center justify-between mt-4 pl-2">
                        <div className="flex">
                          {g.items.slice(0, 5).map((d, i) => <span key={d.id} className={`rounded-full ring-2 ring-stone-900 ${i ? '-ml-2' : ''}`}><Avatar name={d.who || 'Shop'} size={26} /></span>)}
                          {g.items.length > 5 && <span className="-ml-2 h-[26px] px-1.5 rounded-full ring-2 ring-stone-900 bg-stone-700 text-[10px] font-bold text-stone-200 grid place-items-center">+{g.items.length - 5}</span>}
                        </div>
                        <span className="text-xs text-stone-400 flex items-center gap-1">{money ? rs(money) : ''}<ChevronDown size={14} className={`transition-transform duration-300 ${on ? 'rotate-180 text-white' : ''}`} /></span>
                      </div>
                      {g.id !== 'reply' && g.id !== 'manifest' && (
                        <div className="flex gap-1 mt-3 pl-2">{g.items.slice(0, 14).map(d => <span key={d.id} title={`${d.who}: ${d.order?.risk_score ?? 0}% risk`} className="h-1.5 flex-1 max-w-6 rounded-full" style={{ background: riskColor(d.order?.risk_score ?? 0) }} />)}</div>
                      )}
                    </button>
                  )
                })}
              </div>
              {openGroup ? <GroupPanel key={openGroup.id} g={openGroup} row={row} setRow={setRow} onDone={load} />
                : <p className="text-sm text-stone-500 px-1">Tap a group to see who's in it. The coloured strip under each group is the risk of each order.</p>}
            </div>
          ) : loaded && (
            <div className="glass p-10 text-center">
              <div className="font-display text-2xl font-extrabold text-white">All clear</div>
              <p className="text-stone-400 text-sm mt-1">New orders, cancellations and replies show up here for a one-tap decision.</p>
            </div>
          )}
        </section>

        {/* ---------- what the assistant did ---------- */}
        <aside className="glass p-5">
          <div className="flex items-center gap-2 font-semibold text-white mb-4"><Sparkles size={16} className="text-orange-400" /> Handled for you</div>
          <ol className="relative border-l border-white/10 ml-3 space-y-4">
            {feed.slice(0, 7).map((f, i) => <FeedRow key={i} f={f} />)}
            {!feed.length && <li className="pl-4 text-sm text-stone-500">Nothing yet today.</li>}
          </ol>
        </aside>
      </div>
    </div>
  )
}

function Glance({ title, big, note, onClick, delay, children }: { title: string; big: string; note: string; onClick: () => void; delay: number; children: React.ReactNode }) {
  return (
    <button onClick={onClick} style={{ animationDelay: `${delay}ms` }} className="rise glass glass-hover group text-left p-5 flex flex-col">
      <div className="flex items-start justify-between">
        <div className="text-sm font-semibold text-stone-300">{title}</div>
        <ArrowUpRight size={16} className="text-stone-500 transition group-hover:text-orange-400 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
      </div>
      <div className="font-display text-3xl font-extrabold text-white mt-1 mb-4">{big}</div>
      <div className="mt-auto">{children}</div>
      <div className="text-[11px] text-stone-500 mt-3">{note}</div>
    </button>
  )
}

function GroupPanel({ g, row, setRow, onDone }: { g: Group & { items: Draft[] }; row: number | null; setRow: (n: number | null) => void; onDone: () => void }) {
  const [busy, setBusy] = useState<number | 'all' | null>(null)
  const [sure, setSure] = useState(false)
  const safe = g.id === 'ship' ? g.items.filter(d => (d.order?.risk_score ?? 100) <= SAFE) : []
  const ship = async (ids: number[], label: string) => {
    setBusy(ids.length > 1 ? 'all' : ids[0])
    try { for (const id of ids) await api.approve(id); celebrate(); toast(label) }   // each one is its own logged approval
    catch (e: any) { toast(e.message, 'err') } finally { setBusy(null); setSure(false); onDone() }
  }
  return (
    <div className="glass overflow-hidden rise">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-white/10">
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: g.accent }} /><span className="font-semibold text-sm text-white">{g.title}</span>
        <span className="text-xs text-stone-500">· {g.items.length}</span>
        {safe.length > 1 && (
          <button disabled={busy !== null} onClick={() => sure ? ship(safe.map(d => d.id), `${safe.length} safe parcels booked with the courier`) : setSure(true)}
            className={`ml-auto btn !py-1.5 !px-3 text-xs transition ${sure ? 'bg-amber-400 text-stone-900 hover:bg-amber-300' : 'bg-white/10 text-amber-300 hover:bg-white/15'}`}>
            {busy === 'all' ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} {sure ? `Tap again to ship ${safe.length}` : `Ship all ${safe.length} safe ones`}
          </button>
        )}
      </div>
      <div className="divide-y divide-white/5">
        {g.items.map(d => {
          const D = describe(d), open = row === d.id, risk = d.action !== 'send_reply' ? d.order?.risk_score : undefined
          const quick = g.id === 'ship' && (risk ?? 100) <= SAFE
          return (
            <div key={d.id}>
              <div className={`flex items-center gap-3 px-4 py-2.5 transition-colors duration-200 ${open ? 'bg-white/[0.07]' : 'hover:bg-white/[0.05]'}`}>
                <button onClick={() => setRow(open ? null : d.id)} className="flex items-center gap-3 flex-1 min-w-0 text-left">
                  <Avatar name={d.who || 'Shop'} size={30} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-white truncate">{d.who || D.head}</div>
                    <div className="text-xs text-stone-400 truncate">{D.sub}</div>
                  </div>
                </button>
                {risk !== undefined && <span className="text-[11px] font-bold tabular-nums" style={{ color: riskColor(risk) }}>{risk}%</span>}
                {quick && <button disabled={busy !== null} onClick={() => ship([d.id], `${d.who || 'Order'}: booked with the courier`)} className="btn !py-1 !px-2.5 text-xs bg-white/10 text-amber-300 hover:bg-amber-400 hover:text-stone-900 transition">{busy === d.id ? <Loader2 size={12} className="animate-spin" /> : <Truck size={12} />} Ship</button>}
                <button onClick={() => setRow(open ? null : d.id)} className="h-7 w-7 grid place-items-center rounded-lg hover:bg-white/10 transition" title={open ? 'Close' : 'Open'}>
                  <ChevronDown size={15} className={`text-stone-400 transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
                </button>
              </div>
              <div className={`grid transition-[grid-template-rows] duration-300 ease-out ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
                <div className="overflow-hidden">{open && <div className="p-3 bg-black/20 text-stone-800"><ApprovalCard draft={d} compact hotkeys onDone={() => { setRow(null); onDone() }} /></div>}</div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

const KIND_ICON: Record<string, any> = { auto_reply: MessageCircleReply, call: PhoneCall, dispatch: Truck, cancel: Ban, cancel_order: Ban, manifest: FileDown, export_manifest: FileDown, order_booked: ClipboardCheck, book_order: ClipboardCheck, reply: MessageCircleReply, send_reply: MessageCircleReply }
const OUTCOME: Record<string, string> = { confirmed: 'confirmed', cancel_requested: 'wants to cancel', no_answer: 'no answer', unclear: 'unclear answer', machine: 'voicemail answered' }

function FeedRow({ f }: { f: FeedItem }) {
  const mine = f.who === 'you'
  const Icon = mine ? (f.decision === 'approved' ? CheckCircle2 : XCircle) : KIND_ICON[f.kind] || Sparkles
  const text = mine ? `You ${f.decision} · ${f.text}` : f.kind === 'call' ? `${f.text}: ${OUTCOME[f.outcome || ''] || f.outcome}` : f.text
  return (
    <li className="pl-5 relative">
      <span className={`absolute -left-[13px] top-0 h-6 w-6 rounded-full grid place-items-center ring-4 ring-stone-950 ${mine ? (f.decision === 'approved' ? 'bg-green-500/15 text-green-400' : 'bg-red-500/15 text-red-400') : 'bg-orange-500/15 text-orange-400'}`}><Icon size={13} /></span>
      <div className="text-sm text-stone-300 leading-snug line-clamp-2">{text}</div>
      <div className="text-[11px] text-stone-500 mt-0.5">{timeAgo(f.at)}{!mine && f.minutes ? ` · saved ${f.minutes} min` : ''}</div>
    </li>
  )
}
