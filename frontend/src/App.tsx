import { useEffect, useRef, useState } from 'react'
import { Sun, MessagesSquare, Package, Wallet, Smartphone, RotateCcw, Shield, Plus, MoreHorizontal } from 'lucide-react'
import { api } from './api'
import { setServerVoice } from './voice'
import { Toaster } from './components'
import Today from './pages/Today'
import Chats from './pages/Chats'
import Orders from './pages/Orders'
import Money from './pages/Money'
import CustomerSim from './pages/CustomerSim'
import QuickOrder from './pages/QuickOrder'
import Bell from './Bell'

// Owner-first navigation: what needs me, who is talking to me, where are my orders, where is my money.
const PAGES = [
  { id: 'today', icon: Sun, title: 'Today', C: Today },
  { id: 'chats', icon: MessagesSquare, title: 'Chats', C: Chats },
  { id: 'orders', icon: Package, title: 'Orders', C: Orders },
  { id: 'money', icon: Wallet, title: 'Money', C: Money },
]
const DEMO = { id: 'phone', icon: Smartphone, title: "Customer's phone", C: CustomerSim }

export type Go = (page: string, arg?: string) => void

export default function App() {
  const [route, setRoute] = useState(() => location.hash.slice(1) || 'today')
  const [stats, setStats] = useState({ minutes_saved: 0, rs_saved: 0, pending: 0 })
  const [cfg, setCfg] = useState<any>({})
  const [newOrder, setNewOrder] = useState(false)
  const [menu, setMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const [page, arg] = route.split('/')
  const dark = true   // every page sits on the orange-and-black canvas
  useEffect(() => { location.hash = route; scrollTo(0, 0) }, [route])
  useEffect(() => { const f = () => setRoute(location.hash.slice(1) || 'today'); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  useEffect(() => { api.config().then(c => { setCfg(c); setServerVoice(c.voice) }).catch(() => {}) }, [])
  useEffect(() => {
    const f = () => api.stats().then(setStats).catch(() => {})
    f(); const t = setInterval(f, 3000); return () => clearInterval(t)
  }, [])
  useEffect(() => {
    const close = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false)
    addEventListener('mousedown', close); return () => removeEventListener('mousedown', close)
  }, [])
  const go: Go = (p, a) => setRoute(a ? `${p}/${a}` : p)
  const P = [...PAGES, DEMO].find(p => p.id === page) || PAGES[0]
  const Page = P.C as React.ComponentType<any>
  const reset = async () => { if (confirm('Reset all data to the starting state?')) { await api.reset(); location.hash = 'today'; location.reload() } }

  return (
    <div className={`min-h-screen pb-20 md:pb-0 transition-colors duration-500 ${dark ? 'home-bg' : ''}`}>
      <header className={`sticky top-0 z-40 backdrop-blur border-b transition-colors duration-500 ${dark ? 'bg-stone-950/60 border-white/10' : 'bg-[#fbf7f2]/85 border-stone-200/60'}`}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center gap-4">
          <button onClick={() => go('today')} className="flex items-center gap-2.5 shrink-0">
            <span className="h-9 w-9 rounded-xl bg-brand-500 grid place-items-center text-white -rotate-6 shadow-md shadow-orange-200"><Shield size={18} /></span>
            <span className="leading-none text-left">
              <span className={`block font-display text-lg font-extrabold ${dark ? 'text-white' : ''}`}>COD<span className="text-brand-500">Shield</span></span>
              <span className="hidden sm:block text-[11px] text-stone-400 mt-0.5">{cfg.shop || 'Your shop'}</span>
            </span>
          </button>
          <nav className={`hidden md:flex items-center gap-1 mx-auto rounded-2xl p-1 border shadow-sm ${dark ? 'bg-white/5 border-white/10' : 'bg-white border-stone-200/70'}`}>
            {PAGES.map(p => (
              <button key={p.id} onClick={() => go(p.id)}
                className={`relative flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${page === p.id ? (dark ? 'bg-brand-500 text-white' : 'bg-stone-900 text-white') : dark ? 'text-stone-400 hover:text-white hover:bg-white/10' : 'text-stone-500 hover:text-stone-900'}`}>
                <p.icon size={16} /> {p.title}
                {p.id === 'today' && stats.pending > 0 && <span className="h-5 min-w-5 px-1 rounded-full bg-brand-500 text-white text-[11px] grid place-items-center">{stats.pending}</span>}
              </button>
            ))}
          </nav>
          <div className="flex items-center gap-2 ml-auto md:ml-0">
            <button onClick={() => go('phone')} className={`hidden sm:flex btn !py-2 text-sm border ${page === 'phone' ? (dark ? 'bg-brand-500/20 border-brand-400/60 text-orange-300' : 'bg-brand-50 border-brand-200 text-brand-700') : dark ? 'bg-white/5 border-white/15 text-stone-200 hover:bg-white/10 hover:border-brand-400' : 'bg-white border-stone-200 text-stone-600 hover:border-brand-200'}`}>
              <Smartphone size={15} /> Customer phone
            </button>
            <button onClick={() => setNewOrder(true)} className="btn-primary !py-2 text-sm"><Plus size={16} /> <span className="hidden sm:inline">New order</span></button>
            <Bell go={go} pending={stats.pending} dark={dark} />
            <div className="relative" ref={menuRef}>
              <button onClick={() => setMenu(!menu)} className={`h-9 w-9 grid place-items-center rounded-xl transition ${dark ? 'text-stone-300 hover:bg-white/10' : 'text-stone-500 hover:bg-white'}`} title="More"><MoreHorizontal size={18} /></button>
              {menu && (
                <div className="theme-dark popup absolute right-0 top-11 w-64 card !rounded-2xl p-2 pop text-sm">
                  <div className="px-3 py-2 text-xs text-stone-400 leading-relaxed">
                    AI: <b className="text-stone-600">{cfg.llm === 'rules' ? 'offline rules' : cfg.llm}</b> · Voice: <b className="text-stone-600">{cfg.voice?.urdu ? 'Urdu neural' : 'browser'}</b><br />
                    Speech-to-text: <b className="text-stone-600">{cfg.server_stt}</b> · Storage: <b className="text-stone-600">{cfg.storage}</b>
                  </div>
                  <button onClick={() => { setMenu(false); go('phone') }} className="w-full flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-stone-50"><Smartphone size={15} /> Customer's phone</button>
                  <button onClick={reset} className="w-full flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-stone-50 text-red-600"><RotateCcw size={15} /> Reset to starting data</button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className={`max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 ${page === 'today' ? '' : 'theme-dark'}`}>
        <Page go={go} arg={arg} stats={stats} onNewOrder={() => setNewOrder(true)} />
      </main>

      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-stone-200 grid grid-cols-5 px-1 pb-[env(safe-area-inset-bottom)]">
        {[...PAGES, DEMO].map(p => (
          <button key={p.id} onClick={() => go(p.id)} className={`relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${page === p.id ? 'text-brand-600' : 'text-stone-400'}`}>
            <p.icon size={20} /> {p.id === 'phone' ? 'Phone' : p.title}
            {p.id === 'today' && stats.pending > 0 && <span className="absolute top-1 right-[28%] h-4 min-w-4 px-1 rounded-full bg-brand-500 text-white text-[10px] grid place-items-center">{stats.pending}</span>}
          </button>
        ))}
      </nav>

      <QuickOrder open={newOrder} onClose={() => setNewOrder(false)} go={go} />
      <Toaster />
    </div>
  )
}
