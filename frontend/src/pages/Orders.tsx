import { useEffect, useState } from 'react'
import { PhoneCall, FileDown, CheckCircle2, X, MapPin, Phone, Smartphone, Truck, Hand, PhoneOutgoing, PackageCheck, Archive, MessageSquareQuote, ShieldCheck, Circle, AlertTriangle } from 'lucide-react'
import { api, rs, type Draft, type Order } from '../api'
import { ApprovalCard, Avatar, Modal, RiskBadge, toast } from '../components'
import type { Go } from '../App'

// The order's life as the owner thinks about it, left to right. Each stage has its own colour.
const COLS: { id: string; title: string; hint: string; icon: any; head: string; tint: string; dot: string; match: (o: Order) => boolean }[] = [
  { id: 'you', title: 'Needs you', hint: 'Approve, fix or follow up', icon: Hand, head: 'bg-orange-100/80 text-orange-800', tint: 'bg-orange-50/40', dot: 'bg-brand-500', match: o => ['draft', 'cancel_requested', 'unclear', 'no_answer', 'machine'].includes(o.status) },
  { id: 'call', title: 'Confirming', hint: 'Automated call before shipping', icon: PhoneOutgoing, head: 'bg-sky-100/70 text-sky-800', tint: 'bg-sky-50/40', dot: 'bg-sky-500', match: o => ['call_pending', 'calling'].includes(o.status) },
  { id: 'ready', title: 'Ready to ship', hint: 'Customer said yes', icon: PackageCheck, head: 'bg-emerald-100/70 text-emerald-800', tint: 'bg-emerald-50/40', dot: 'bg-emerald-500', match: o => o.status === 'confirmed' },
  { id: 'shipped', title: 'Shipped', hint: 'With the courier', icon: Truck, head: 'bg-violet-100/70 text-violet-800', tint: 'bg-violet-50/40', dot: 'bg-violet-500', match: o => o.status === 'booked' },
  { id: 'closed', title: 'Stopped', hint: 'Cancelled, or coming back', icon: Archive, head: 'bg-stone-200/60 text-stone-700', tint: 'bg-stone-100/40', dot: 'bg-stone-400', match: o => ['cancelled', 'rejected', 'returning'].includes(o.status) },
]
// Plain status line on each card, with a colour that matches what it means
const STATUS: Record<string, [string, string]> = {
  draft: ['Waiting for your approval', 'text-brand-700 bg-brand-50'], cancel_requested: ['Asked to cancel on the call', 'text-red-700 bg-red-50'], returning: ['Cancelled · parcel coming back', 'text-stone-600 bg-stone-100'],
  unclear: ["Answer wasn't clear", 'text-amber-800 bg-amber-50'], no_answer: ["Didn't pick up, will retry", 'text-amber-800 bg-amber-50'],
  machine: ['Voicemail answered', 'text-red-700 bg-red-50'], call_pending: ['Call queued', 'text-sky-700 bg-sky-50'], calling: ['Calling now', 'text-sky-700 bg-sky-50'],
  confirmed: ['Confirmed on the call', 'text-emerald-700 bg-emerald-50'], booked: ['With the courier', 'text-violet-700 bg-violet-50'],
  cancelled: ['Cancelled', 'text-stone-600 bg-stone-100'], rejected: ['Rejected by you', 'text-stone-600 bg-stone-100'],
}
const CALL_RESULT: Record<string, string> = { confirmed: 'Customer confirmed', cancel_requested: 'Customer asked to cancel', no_answer: "Customer didn't pick up", unclear: "Customer's answer wasn't clear", machine: 'A voicemail or bot answered' }
const statusOf = (o: Order) => (o.status === 'no_answer' && o.call_outcome === 'machine' ? ['Voicemail answered, will retry', 'text-red-700 bg-red-50'] : STATUS[o.status] || [o.status, 'text-stone-600 bg-stone-100'])
const riskEdge = (s: number) => (s > 60 ? 'border-l-red-500' : s > 30 ? 'border-l-amber-400' : 'border-l-emerald-500')

export default function Orders({ go, arg }: { go: Go; arg?: string }) {
  const [orders, setOrders] = useState<Order[]>([])
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [open, setOpen] = useState<number | null>(arg && /^\d+$/.test(arg) ? +arg : null)
  const [riskyOnly, setRiskyOnly] = useState(arg === 'risky')
  useEffect(() => { setRiskyOnly(arg === 'risky'); if (arg && /^\d+$/.test(arg)) setOpen(+arg) }, [arg])
  const [manifest, setManifest] = useState<Draft | null>(null)
  const [done, setDone] = useState<any>(null)
  const [calls, setCalls] = useState<{ name: string; city: string }[]>([])
  const load = async () => { const [o, d] = await Promise.all([api.orders(), api.drafts()]); setOrders(o); setDrafts(d) }
  useEffect(() => { load(); const t = setInterval(load, 4000); return () => clearInterval(t) }, [])

  const run = async () => {
    const r = await api.runCalls()
    setCalls(r.calls)
    if (!r.queued) toast('No orders are waiting for a confirmation call.')
    load()
  }
  const exportM = async () => { try { setDone(null); setManifest({ ...(await api.requestManifest()) }) } catch (e: any) { toast(e.message, 'err') } }
  const order = orders.find(o => o.id === open)
  const risky = orders.filter(o => o.risk_score > 60 && !['booked', 'cancelled', 'rejected'].includes(o.status))
  const draftFor = (id: number) => drafts.find(d => d.order_id === id && d.action !== 'export_manifest')

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-extrabold tracking-tight">Orders</h1>
          <p className="text-stone-500 mt-1">Every cash-on-delivery order gets a confirmation call before it ships.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-quiet text-sm" onClick={exportM}><FileDown size={16} /> Courier manifest</button>
          <button className="btn-primary text-sm" onClick={run}><PhoneCall size={16} /> Start confirmation calls</button>
        </div>
      </div>

      {calls.length > 0 && (
        <div className="card p-4 flex flex-wrap items-center gap-3 pop !border-sky-200 bg-sky-50/60">
          <span className="h-10 w-10 rounded-full bg-sky-500 text-white grid place-items-center ring-pulse"><PhoneCall size={18} /></span>
          <div className="flex-1 min-w-0 text-sm">
            <div className="font-semibold">Calling {calls.length} {calls.length === 1 ? 'customer' : 'customers'}</div>
            <div className="text-stone-500 truncate">{calls.map(c => `${c.name} (${c.city})`).join(', ')}</div>
          </div>
          <button className="btn-primary !py-2 text-sm" onClick={() => go('phone')}><Smartphone size={15} /> Answer as the customer</button>
        </div>
      )}

      {riskyOnly ? (
        <div className="rounded-2xl bg-red-50 border border-red-100 px-4 py-3 flex flex-wrap items-center gap-3 pop">
          <AlertTriangle size={18} className="text-red-600" />
          <div className="flex-1 min-w-0 text-sm"><b className="text-red-700">{risky.length} risky {risky.length === 1 ? 'order' : 'orders'}</b><span className="text-red-700/80"> · risk above 60%, not shipped yet · {rs(risky.reduce((a, o) => a + o.cod_amount, 0))} at stake</span></div>
          <button className="btn-quiet !py-1.5 text-sm" onClick={() => go('orders')}><X size={14} /> Show all orders</button>
        </div>
      ) : risky.length > 0 && (
        <button onClick={() => go('orders/risky')} className="chip !text-sm !px-3 !py-1.5 bg-red-50 text-red-700 hover:bg-red-100 transition"><AlertTriangle size={13} /> Show only the {risky.length} risky {risky.length === 1 ? 'order' : 'orders'}</button>
      )}

      <div className={`slim-scroll grid grid-flow-col gap-4 overflow-x-auto pb-3 ${riskyOnly ? "auto-cols-[minmax(218px,300px)]" : "auto-cols-[minmax(218px,1fr)]"}`}>
        {COLS.map(c => {
          const list = (riskyOnly ? risky : orders).filter(c.match).sort((a, b) => b.risk_score - a.risk_score)
          if (riskyOnly && !list.length) return null  // risky view: only the stages that hold risky orders
          const total = list.reduce((a, o) => a + o.cod_amount, 0)
          return (
            <section key={c.id} className={`min-w-0 rounded-3xl ${c.tint} p-2.5 flex flex-col`}>
              <header className={`rounded-2xl px-3.5 py-2.5 ${c.head}`}>
                <div className="flex items-center gap-2 font-semibold"><c.icon size={16} /> {c.title}<span className="ml-auto h-6 min-w-6 px-1.5 rounded-full bg-white/70 grid place-items-center text-xs font-bold">{list.length}</span></div>
                <div className="text-[11px] opacity-70 mt-0.5 truncate">{c.hint}</div>
              </header>
              <div className="text-[11px] font-semibold text-stone-500 px-2 pt-2 pb-1.5">{list.length ? `${rs(total)} in total` : ' '}</div>
              <div className="space-y-2 flex-1">
                {list.map(o => {
                  const d = draftFor(o.id)
                  const [label, tone] = statusOf(o)
                  const flags = o.risk_reasons.filter(r => r.points > 0).sort((a, b) => b.points - a.points).slice(0, 2)
                  return (
                    // Resting: just who and how risky. Hover / keyboard focus: the card grows smoothly to show the order.
                    <button key={o.id} onClick={() => setOpen(o.id)} className={`group w-full text-left bg-white rounded-2xl px-3 py-2.5 border border-stone-200/70 border-l-4 ${riskEdge(o.risk_score)} hover:shadow-lg hover:-translate-y-0.5 focus-visible:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 transition-all duration-300 ease-out`}>
                      <div className="flex items-center gap-2.5">
                        <Avatar name={o.customer_name} size={30} />
                        <div className="min-w-0 flex-1 font-semibold text-sm truncate">{o.customer_name || 'Unknown'}</div>
                        <RiskDot s={o.risk_score} />
                      </div>
                      <div className="grid grid-rows-[0fr] opacity-0 group-hover:grid-rows-[1fr] group-hover:opacity-100 group-focus-visible:grid-rows-[1fr] group-focus-visible:opacity-100 [@media(hover:none)]:grid-rows-[1fr] [@media(hover:none)]:opacity-100 transition-[grid-template-rows,opacity] duration-300 ease-out">
                        <div className="overflow-hidden">
                          <div className="pt-2.5 mt-2.5 border-t border-stone-100 space-y-2 translate-y-1 group-hover:translate-y-0 transition-transform duration-300">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-sm text-stone-600 truncate">{o.items}</span>
                              <span className="font-display font-extrabold text-base shrink-0">{rs(o.cod_amount)}</span>
                            </div>
                            <div className="flex items-center gap-1 text-[11px] text-stone-400"><MapPin size={11} /> {o.city || 'City missing'} · #{o.id}</div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={`chip !py-0.5 !px-2 !text-[11px] ${tone}`}>{label}</span>
                              {d && <span className="chip !py-0.5 !px-2 !text-[11px] bg-brand-500 text-white">Decide now</span>}
                            </div>
                            {flags.length > 0 && (
                              <ul className="space-y-1">
                                {flags.map((r, i) => <li key={i} className="flex items-start gap-1.5 text-[11px] leading-snug text-red-700"><AlertTriangle size={11} className="mt-0.5 shrink-0" /><span className="line-clamp-2">{r.text}</span></li>)}
                              </ul>
                            )}
                            {o.tracking_id && <div className="flex items-center gap-1 text-[11px] text-stone-400"><Truck size={11} /> {o.courier} · {o.tracking_id}</div>}
                          </div>
                        </div>
                      </div>
                    </button>
                  )
                })}
                {!list.length && <div className="rounded-2xl border-2 border-dashed border-stone-200 text-center text-xs text-stone-400 py-6">Nothing here</div>}
              </div>
            </section>
          )
        })}
      </div>

      {order && <OrderDrawer order={order} draft={draftFor(order.id)} onClose={() => setOpen(null)} onChange={load} go={go} />}

      <Modal open={!!manifest} onClose={() => setManifest(null)}>
        {done ? (
          <div className="card p-6 space-y-3">
            <div className="icon-tile h-12 w-12"><CheckCircle2 size={24} /></div><div className="font-display text-2xl font-extrabold">Manifest ready</div>
            <div className="text-sm text-stone-500">{done.count} orders · saved to <b>{done.storage === 's3' ? 'Amazon S3' : 'local folder'}</b><br /><span className="text-xs break-all">{done.location}</span></div>
            <a className="btn-primary" href={done.url} target="_blank">Download CSV</a>
          </div>
        ) : manifest && <ApprovalCard draft={manifest} onDone={async () => { const d = (await api.drafts('all')).find(x => x.id === manifest.id); setDone(d?.status === 'approved' ? d.result : null); if (d?.status !== 'approved') setManifest(null) }} />}
      </Modal>
    </div>
  )
}

function RiskDot({ s }: { s: number }) {
  const c = s > 60 ? 'bg-red-50 text-red-600' : s > 30 ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'
  return <span className={`chip !px-2 ${c}`} title="COD risk">{s}%</span>
}

/** One order, top to bottom: where it is in its journey, why the risk is what it is, what the customer wrote. */
function AddPhone({ order: o, onDone }: { order: Order; onDone: () => void }) {
  const [v, setV] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try { await api.setPhone(o.id, v); toast(`Saved. ${o.customer_name || 'The customer'} can now get the confirmation call.`); onDone() }
    catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) }
  }
  return (
    <div className="card p-4 border border-red-100">
      <div className="text-sm font-semibold">No phone number</div>
      <div className="text-xs text-stone-500 mt-0.5">The confirmation call needs one. Add it to continue.</div>
      <div className="flex gap-2 mt-3">
        <input className="input flex-1 text-sm" inputMode="tel" placeholder="0300 1234567" value={v} onChange={e => setV(e.target.value)} onKeyDown={e => e.key === 'Enter' && v && save()} />
        <button className="btn-primary text-sm" disabled={busy || !v.trim()} onClick={save}>Save</button>
      </div>
    </div>
  )
}

function CancelChoice({ order: o, onDone }: { order: Order; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const pick = async (cancel: boolean) => {
    setBusy(true)
    try { await api.decideCancel(o.id, cancel); toast(cancel ? `Order #${o.id} cancelled. ${o.customer_name.split(' ')[0]} gets a message.` : `Order #${o.id} kept. It's back in Ready to ship.`); onDone() }
    catch (e: any) { toast(e.message, 'err'); setBusy(false) }
  }
  return (
    <div className="card p-4 border border-red-100">
      <div className="text-sm font-semibold">{o.customer_name.split(' ')[0]} asked to cancel. What do you want to do?</div>
      <div className="flex gap-2 mt-3">
        <button disabled={busy} onClick={() => pick(true)} className="btn bg-red-500 text-white hover:bg-red-600 flex-1">Cancel order</button>
        <button disabled={busy} onClick={() => pick(false)} className="btn btn-ghost flex-1">Keep order</button>
      </div>
    </div>
  )
}

function OrderDrawer({ order: o, draft, onClose, onChange, go }: { order: Order; draft?: Draft; onClose: () => void; onChange: () => void; go: Go }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [])
  const [label, tone] = statusOf(o)
  const stopped = ['cancelled', 'rejected', 'returning'].includes(o.status)
  const called = !!o.call_outcome
  const steps = [
    { t: 'Order received', s: `${o.items} · ${rs(o.cod_amount)}`, state: 'done' },
    { t: 'Confirmation call', s: called ? CALL_RESULT[o.call_outcome] || o.call_outcome : ['call_pending', 'calling'].includes(o.status) ? 'Queued' : 'Not called yet',
      state: o.call_outcome === 'confirmed' ? 'done' : called ? 'warn' : ['call_pending', 'calling'].includes(o.status) ? 'now' : 'todo' },
    stopped ? { t: 'Stopped', s: o.status === 'returning' ? `Cancelled after shipping. ${o.courier} is bringing the parcel back.` : 'Cancelled before shipping. No return costs.', state: 'stop' }
      : { t: 'Shipped', s: o.tracking_id ? `${o.courier} · ${o.tracking_id}` : o.status === 'confirmed' ? 'Ready, waiting for your approval' : 'After the customer confirms', state: o.status === 'booked' ? 'done' : o.status === 'confirmed' ? 'now' : 'todo' },
  ]
  const maxPts = Math.max(1, ...o.risk_reasons.map(r => Math.abs(r.points)))
  const addr = [o.address.house && `House ${o.address.house}`, o.address.street && `Street ${o.address.street}`, o.address.area, o.address.landmark, o.address.city].filter(Boolean).join(', ') || o.address_raw
  const pct = Math.round(o.address.confidence * 100)

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/30 backdrop-blur-[1px]" onClick={onClose}>
      <aside className="absolute right-0 top-0 h-full w-full max-w-[540px] bg-cream shadow-2xl overflow-y-auto pop" onClick={e => e.stopPropagation()}>
        <div className="sticky top-0 z-10 bg-white border-b border-stone-200/70 px-6 py-4 flex items-center gap-3">
          <Avatar name={o.customer_name} size={44} />
          <div className="flex-1 min-w-0">
            <div className="font-display text-xl font-extrabold truncate">{o.customer_name}</div>
            <div className="flex items-center gap-2 mt-0.5"><span className={`chip !py-0.5 !px-2 !text-[11px] ${tone}`}>{label}</span><span className="text-xs text-stone-400">Order #{o.id}</span></div>
          </div>
          <button onClick={onClose} className="h-9 w-9 grid place-items-center rounded-xl hover:bg-stone-100" title="Close (Esc)"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-4">
          {draft && <div><div className="text-xs font-bold text-brand-600 mb-2 px-1">Waiting for your decision</div><ApprovalCard draft={draft} compact onDone={onChange} /></div>}
          {!draft && o.status === 'cancel_requested' && <CancelChoice order={o} onDone={() => { onChange(); onClose() }} />}
          {!/^03\d{9}$/.test(o.phone || '') && !['cancelled', 'rejected', 'returning', 'booked'].includes(o.status) && <AddPhone order={o} onDone={onChange} />}

          <div className="card p-5">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="font-display text-3xl font-extrabold">{rs(o.cod_amount)}</div>
                <div className="text-sm text-stone-600 mt-0.5">{o.items} · cash on delivery</div>
                <div className="flex items-center gap-3 text-sm text-stone-500 mt-2 flex-wrap"><span className="inline-flex items-center gap-1"><Phone size={13} /> {o.phone}</span><span className="inline-flex items-center gap-1"><Truck size={13} /> {o.courier}</span></div>
              </div>
              <RiskBadge score={o.risk_score} size="lg" />
            </div>
            <ol className="mt-5 pt-5 border-t border-stone-100 space-y-3">
              {steps.map((st, i) => (
                <li key={i} className="flex gap-3">
                  <span className={`h-6 w-6 shrink-0 rounded-full grid place-items-center ${st.state === 'done' ? 'bg-emerald-500 text-white' : st.state === 'now' ? 'bg-sky-500 text-white' : st.state === 'warn' ? 'bg-amber-400 text-white' : st.state === 'stop' ? 'bg-stone-500 text-white' : 'bg-stone-100 text-stone-300'}`}>
                    {st.state === 'done' ? <CheckCircle2 size={14} /> : st.state === 'warn' ? <AlertTriangle size={12} /> : st.state === 'stop' ? <X size={13} /> : <Circle size={8} fill="currentColor" />}
                  </span>
                  <div className="min-w-0"><div className={`text-sm font-semibold ${st.state === 'todo' ? 'text-stone-400' : ''}`}>{st.t}</div><div className="text-xs text-stone-500">{st.s}</div></div>
                </li>
              ))}
            </ol>
          </div>

          <div className="card p-5">
            <div className="flex items-center gap-2 font-semibold text-sm mb-3"><ShieldCheck size={16} className="text-brand-500" /> Why the risk is {o.risk_score}%</div>
            <div className="space-y-2.5">
              {o.risk_reasons.map((r, i) => (
                <div key={i}>
                  <div className="flex justify-between gap-3 text-sm"><span className="text-stone-700">{r.text}</span><span className={`font-bold tabular-nums shrink-0 ${r.points > 0 ? 'text-red-600' : r.points < 0 ? 'text-emerald-600' : 'text-stone-400'}`}>{r.points > 0 ? `+${r.points}` : r.points || 'AI'}</span></div>
                  <div className="h-1.5 rounded-full bg-stone-100 mt-1 overflow-hidden"><div className={`h-full rounded-full ${r.points > 0 ? 'bg-red-400' : 'bg-emerald-400'}`} style={{ width: `${(Math.abs(r.points) / maxPts) * 100}%` }} /></div>
                </div>
              ))}
              {!o.risk_reasons.length && <div className="text-sm text-stone-400">No warning signs.</div>}
            </div>
          </div>

          <div className="card p-5 space-y-4">
            <div>
              <div className="flex items-center justify-between mb-1.5"><span className="flex items-center gap-2 font-semibold text-sm"><MapPin size={16} className="text-brand-500" /> Delivery address</span>
                <span className={`chip !py-0.5 ${pct >= 70 ? 'bg-emerald-50 text-emerald-700' : pct >= 45 ? 'bg-amber-50 text-amber-700' : 'bg-red-50 text-red-600'}`}>{pct}% complete</span></div>
              <div className="text-sm text-stone-700">{addr}</div>
              {o.address.missing?.length > 0 && <div className="flex flex-wrap gap-1.5 mt-2">{o.address.missing.map(m => <span key={m} className="chip !py-0.5 bg-amber-50 text-amber-800">No {m.replace(' missing', '')}</span>)}</div>}
            </div>
            {o.raw_text && (
              <div className="pt-4 border-t border-stone-100">
                <div className="flex items-center gap-2 font-semibold text-sm mb-2"><MessageSquareQuote size={16} className="text-brand-500" /> What the customer wrote</div>
                <div className="rounded-2xl rounded-tl-md bg-stone-100/80 px-4 py-3 text-sm text-stone-700 leading-relaxed">{o.raw_text}</div>
              </div>
            )}
          </div>

          {['call_pending', 'calling', 'no_answer'].includes(o.status) && <button className="btn-quiet w-full" onClick={() => go('phone')}><Smartphone size={16} /> Take this call on the customer's phone</button>}
        </div>
      </aside>
    </div>
  )
}
