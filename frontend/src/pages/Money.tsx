import { useEffect, useMemo, useState } from 'react'
import { Search, AlertTriangle, Wallet, Truck, CheckCircle2, Undo2, ChevronDown, MapPin, Phone, Clock, X, MessageCircle } from 'lucide-react'
import { api, rs, type Parcel } from '../api'
import { Avatar, ListenButton } from '../components'

const STEPS = ['Booked', 'Picked', 'In transit', 'At hub', 'Out for delivery', 'Delivered']

// The four questions an owner asks about money, each one a filter
type View = 'all' | 'owed' | 'stuck' | 'moving' | 'paid'
const VIEWS: { id: Exclude<View, 'all'>; label: string; hint: string; icon: any; tone: string; ring: string; match: (p: Parcel) => boolean }[] = [
  { id: 'owed', label: 'Couriers owe you', hint: 'Delivered, cash not paid to you yet', icon: Wallet, tone: 'text-brand-700 bg-brand-50', ring: 'ring-brand-300 border-brand-300', match: p => p.cod_unpaid },
  { id: 'stuck', label: 'Stuck parcels', hint: 'No update for 3+ days', icon: AlertTriangle, tone: 'text-red-700 bg-red-50', ring: 'ring-red-200 border-red-300', match: p => p.stuck },
  { id: 'moving', label: 'On the way', hint: 'With the courier now', icon: Truck, tone: 'text-sky-700 bg-sky-50', ring: 'ring-sky-200 border-sky-300', match: p => !['Delivered', 'Returned'].includes(p.status) && !p.stuck },
  { id: 'paid', label: 'Paid to you', hint: 'Delivered and settled', icon: CheckCircle2, tone: 'text-emerald-700 bg-emerald-50', ring: 'ring-emerald-200 border-emerald-300', match: p => p.status === 'Delivered' && !p.cod_unpaid },
]
const sum = (l: Parcel[]) => l.reduce((a, p) => a + p.cod_amount, 0)

export default function Money({ arg }: { arg?: string }) {
  const [ps, setPs] = useState<Parcel[]>([])
  const fromArg = (): View => (['owed', 'stuck', 'moving', 'paid'].includes(arg || '') ? arg as View : 'all')
  const [view, setView] = useState<View>(fromArg())
  useEffect(() => { setView(fromArg()) }, [arg])  // e.g. Today's "parcels stuck" opens #money/stuck
  const [courier, setCourier] = useState('All')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  const [ans, setAns] = useState<{ q: string; text: string } | null>(null)
  useEffect(() => { api.parcels().then(setPs) }, [])

  const couriers = useMemo(() => Array.from(new Set(ps.map(p => p.courier))).sort(), [ps])
  const inCourier = ps.filter(p => courier === 'All' || p.courier === courier)
  const term = q.trim().toLowerCase()
  const list = inCourier
    .filter(p => view === 'all' || VIEWS.find(v => v.id === view)!.match(p))
    .filter(p => !term || [p.customer_name, p.tracking_id, p.phone, p.city].some(x => x?.toLowerCase().includes(term)))
    .sort((a, b) => +b.stuck - +a.stuck || +b.cod_unpaid - +a.cod_unpaid || b.cod_amount - a.cod_amount)
  const ask = async () => { if (q.trim()) setAns({ q: q.trim(), text: (await api.track(q.trim())).reply }) }
  const reset = () => { setView('all'); setCourier('All'); setQ(''); setAns(null) }
  const filtered = view !== 'all' || courier !== 'All' || !!term

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-4xl font-extrabold tracking-tight">Money</h1>
        <p className="text-stone-500 mt-1">Cash your couriers collected for you, and parcels that need a nudge. Tap a box to filter.</p>
      </div>

      {/* the four numbers that matter; each one is a filter */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {VIEWS.map(v => {
          const l = inCourier.filter(v.match), on = view === v.id
          return (
            <button key={v.id} onClick={() => { setView(on ? 'all' : v.id); setOpen(null) }}
              className={`card p-4 text-left transition-all duration-300 ease-out hover:-translate-y-0.5 hover:shadow-md ${on ? `ring-2 ${v.ring}` : ''}`}>
              <div className="flex items-center gap-2">
                <span className={`h-8 w-8 rounded-xl grid place-items-center ${v.tone}`}><v.icon size={16} /></span>
                <span className="text-sm font-semibold text-stone-600">{v.label}</span>
              </div>
              <div className="font-display text-3xl font-extrabold mt-3 tabular-nums">{rs(sum(l))}</div>
              <div className="text-xs text-stone-400 mt-0.5">{l.length} {l.length === 1 ? 'parcel' : 'parcels'} · {v.hint}</div>
            </button>
          )
        })}
      </section>

      {/* one toolbar: courier, search */}
      <div className="sticky top-2 z-10 card p-2 flex flex-col md:flex-row gap-2 md:items-center bg-white/90 backdrop-blur">
        <div className="flex gap-1 overflow-x-auto no-scrollbar rounded-2xl bg-stone-100 p-1">
          {['All', ...couriers].map(c => {
            const owe = sum(ps.filter(p => p.cod_unpaid && (c === 'All' || p.courier === c)))
            return (
              <button key={c} onClick={() => { setCourier(c); setOpen(null) }}
                className={`shrink-0 rounded-xl px-3.5 py-1.5 text-sm font-semibold transition-all duration-200 ${courier === c ? 'bg-white shadow text-stone-900' : 'text-stone-500 hover:text-stone-800'}`}>
                {c === 'All' ? 'All couriers' : c}
                {owe > 0 && <span className={`ml-1.5 text-[11px] font-bold ${courier === c ? 'text-brand-600' : 'text-stone-400'}`}>{rs(owe)}</span>}
              </button>
            )
          })}
        </div>
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
          <input className="input !pl-9 !pr-24" placeholder="Search name, tracking ID, phone or city" value={q}
            onChange={e => { setQ(e.target.value); setAns(null) }} onKeyDown={e => e.key === 'Enter' && ask()} />
          {q && <button onClick={ask} className="absolute right-1.5 top-1/2 -translate-y-1/2 chip bg-brand-50 text-brand-700 hover:bg-brand-100" title="See what the customer gets on WhatsApp"><MessageCircle size={12} /> Ask</button>}
        </div>
        {filtered && <button onClick={reset} className="btn-quiet !py-2 text-sm shrink-0"><X size={14} /> Clear</button>}
      </div>

      {ans && (
        <div className="rounded-2xl bg-amber-50 border border-amber-100 p-4 text-sm pop">
          <div className="text-[11px] font-bold text-amber-700 mb-1">Customer asks “parcel kahan hai?” about {ans.q}. They get:</div>
          <div className="flex items-start gap-2"><span className="flex-1" dir="auto">{ans.text}</span><ListenButton text={ans.text} /></div>
        </div>
      )}

      <section>
        <div className="flex items-baseline justify-between mb-2 px-1">
          <h2 className="font-display text-xl font-extrabold">
            {view === 'all' ? 'All parcels' : VIEWS.find(v => v.id === view)!.label}
            <span className="text-stone-400 font-bold"> · {list.length}</span>
          </h2>
          <span className="text-xs text-stone-400">{list.length ? `${rs(sum(list))} in total` : ''}</span>
        </div>

        <div className="card overflow-hidden divide-y divide-stone-100">
          {list.map((p, idx) => {
            const step = STEPS.indexOf(p.status), isOpen = open === p.id
            return (
              <div key={p.id} className="rise" style={{ animationDelay: `${Math.min(idx, 10) * 30}ms` }}>
                <button onClick={() => setOpen(isOpen ? null : p.id)}
                  className={`w-full text-left px-4 sm:px-5 py-3.5 grid grid-cols-[auto_minmax(0,1fr)_auto_auto] sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,1.1fr)_auto_auto] gap-4 items-center transition-colors duration-200 ${isOpen ? 'bg-stone-50' : p.stuck ? 'bg-red-50/40 hover:bg-red-50/70' : 'hover:bg-stone-50/70'}`}>
                  <Avatar name={p.customer_name} size={36} />
                  <div className="min-w-0"><div className="font-semibold truncate">{p.customer_name}</div><div className="text-xs text-stone-400 truncate">{p.courier} · {p.city}</div></div>
                  <div className="hidden sm:block">
                    {p.status === 'Returned' ? <span className="chip bg-stone-100 text-stone-500"><Undo2 size={11} /> Returned to shop</span> : <>
                      <div className="flex gap-1">{STEPS.map((s, i) => <div key={s} className={`h-1.5 flex-1 rounded-full transition-colors ${i <= step ? (p.stuck ? 'bg-red-400' : 'bg-brand-500') : 'bg-stone-100'}`} />)}</div>
                      <div className={`text-xs mt-1.5 ${p.stuck ? 'text-red-600 font-semibold' : 'text-stone-500 font-medium'}`}>{p.stuck ? `Stuck ${p.days_since_update} days at ${p.location}` : p.status}</div>
                    </>}
                  </div>
                  <div className="text-right">
                    <div className="font-bold tabular-nums">{rs(p.cod_amount)}</div>
                    {p.cod_unpaid ? <span className="text-[11px] font-semibold text-brand-700">not paid yet</span>
                      : p.status === 'Delivered' ? <span className="text-[11px] font-semibold text-emerald-600 inline-flex items-center gap-1"><CheckCircle2 size={11} /> paid</span>
                      : <span className="text-[11px] text-stone-400 inline-flex items-center gap-1"><Truck size={11} /> on the way</span>}
                  </div>
                  <ChevronDown size={16} className={`text-stone-400 transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`} />
                </button>
                <div className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
                  <div className="overflow-hidden">{isOpen && <ParcelDetail p={p} />}</div>
                </div>
              </div>
            )
          })}
          {!list.length && (
            <div className="py-14 text-center">
              <div className="text-stone-400 text-sm">No parcels match.</div>
              {filtered && <button onClick={reset} className="btn-quiet !py-1.5 text-sm mt-3">Show all parcels</button>}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

/** Opened parcel: its journey step by step, and the exact WhatsApp answer the customer gets. */
function ParcelDetail({ p }: { p: Parcel }) {
  const [reply, setReply] = useState('')
  useEffect(() => { api.track(p.tracking_id).then(r => setReply(r.reply)).catch(() => {}) }, [p.tracking_id])
  const step = STEPS.indexOf(p.status)
  return (
    <div className="px-4 sm:px-5 pb-5 pt-1 bg-stone-50 grid md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-5">
      <div>
        {p.status === 'Returned' ? <div className="text-sm text-stone-500 flex items-center gap-2"><Undo2 size={15} /> The customer refused it, so it came back to the shop.</div> : (
          <ol className="flex">
            {STEPS.map((s, i) => {
              const done = i <= step, here = i === step
              return (
                <li key={s} className="flex-1 min-w-0 flex flex-col items-center text-center">
                  <div className="w-full flex items-center">
                    <span className={`h-0.5 flex-1 ${i === 0 ? 'opacity-0' : done ? (p.stuck ? 'bg-red-300' : 'bg-brand-400') : 'bg-stone-200'}`} />
                    <span className={`h-3.5 w-3.5 rounded-full shrink-0 ${here ? (p.stuck ? 'bg-red-500 ring-4 ring-red-100' : 'bg-brand-500 ring-4 ring-brand-100') : done ? (p.stuck ? 'bg-red-300' : 'bg-brand-400') : 'bg-stone-200'}`} />
                    <span className={`h-0.5 flex-1 ${i === STEPS.length - 1 ? 'opacity-0' : i < step ? (p.stuck ? 'bg-red-300' : 'bg-brand-400') : 'bg-stone-200'}`} />
                  </div>
                  <span className={`text-[10px] mt-1.5 leading-tight px-0.5 ${here ? 'font-bold text-stone-800' : done ? 'text-stone-600' : 'text-stone-400'}`}>{s}</span>
                </li>
              )
            })}
          </ol>
        )}
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-stone-500">
          <span className="font-mono text-stone-700">{p.tracking_id}</span>
          <span className="inline-flex items-center gap-1"><MapPin size={12} /> {p.location}</span>
          <span className="inline-flex items-center gap-1"><Clock size={12} /> Last update {p.days_since_update === 0 ? 'today' : `${p.days_since_update} ${p.days_since_update === 1 ? 'day' : 'days'} ago`}</span>
          <span className="inline-flex items-center gap-1"><Phone size={12} /> {p.phone}</span>
        </div>
        {p.stuck && <div className="mt-3 rounded-xl bg-red-50 text-red-700 text-xs font-medium px-3 py-2 inline-flex items-center gap-1.5"><AlertTriangle size={13} /> No movement for {p.days_since_update} days. Worth calling {p.courier}.</div>}
        {p.cod_unpaid && <div className="mt-3 rounded-xl bg-brand-50 text-brand-800 text-xs font-medium px-3 py-2 inline-flex items-center gap-1.5"><Wallet size={13} /> Delivered. {p.courier} still owes you {rs(p.cod_amount)}.</div>}
      </div>
      <div className="rounded-2xl bg-white border border-stone-200/70 p-3.5">
        <div className="text-[11px] font-bold text-stone-400 uppercase tracking-wide mb-1.5">If the customer asks “parcel kahan hai?”</div>
        {reply ? <div className="text-sm text-stone-700" dir="auto">{reply}</div> : <div className="h-10 rounded-lg bg-stone-100 animate-pulse" />}
        {reply && <div className="mt-2 -ml-1.5"><ListenButton text={reply} /></div>}
      </div>
    </div>
  )
}
