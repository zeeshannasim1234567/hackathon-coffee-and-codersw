import { useState } from 'react'
import { Send, Mic, Sparkles, X } from 'lucide-react'
import { api } from '../api'
import { MicButton, Modal, toast } from '../components'
import type { Go } from '../App'

const SAMPLES = [
  { label: 'Voice-style order (Roman Urdu)', text: 'Sana ko Islamabad bhejna hai teen kurtiyan aur ek dupatta, total 6200 COD, number 0300 0000103, G-11/2 street 41 house 221' },
  { label: 'Order in English', text: '2 black hoodies for Omar in Lahore, house 14 street 3 Johar Town, COD 4500, 0300-0000122' },
  { label: 'Messy address', text: 'Rabia ko 2 lawn suit, gali 5 masjid ke samne doodh wali dukaan ke paas, rawalpindi, 5500 cod, 03000000120' },
  { label: 'Suspicious order', text: 'URGENT 10 watches bhejo multan foran, cod 25000, naam Asad, chowk ke paas, 03000000106' },
  { label: 'Urdu script', text: 'احمد کو کراچی 2 شرٹس بھیجنی ہیں، مکان نمبر 45 گلی 3 گلشن، 3200 روپے، 03000000121' },
  { label: 'Missing details', text: 'Kamran bhai ko 1 perfume bhej do COD' },
]

/** The owner's fastest path: say or paste an order the way you'd tell a helper. The assistant fills in the form. */
export default function QuickOrder({ open, onClose, go }: { open: boolean; onClose: () => void; go: Go }) {
  const [text, setText] = useState('')
  const [voice, setVoice] = useState(false)
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (!text.trim()) return
    setBusy(true)
    try {
      const r = await api.send(text, 'owner', '', voice ? 'voice' : 'text')
      setText(''); setVoice(false); onClose()
      if (r.draft_id) { toast('Order read. Check the details and approve it.'); go('today') }
      else toast(r.auto_reply || 'Received.')
    } catch (e: any) { toast(e.message, 'err') } finally { setBusy(false) }
  }
  return (
    <Modal open={open} onClose={onClose}>
      <div className="card p-6 space-y-4">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="font-display text-2xl font-extrabold">New order</h2>
            <p className="text-sm text-stone-500">Say it or paste it the way you'd tell a helper. English, Roman Urdu or Urdu.</p>
          </div>
          <button onClick={onClose} className="h-8 w-8 grid place-items-center rounded-lg hover:bg-stone-100"><X size={17} /></button>
        </div>
        <textarea autoFocus className="input min-h-32 text-[15px]" dir="auto" value={text} onChange={e => { setText(e.target.value); setVoice(false) }}
          placeholder="e.g. Ali ko Lahore 2 shirts COD 3500, 0300-0000108, house 77 street 12 model town" onKeyDown={e => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && submit()} />
        <div className="flex items-start justify-between gap-2">
          <MicButton label="Speak" hint="order" onText={t => { setText(t); setVoice(true) }} />
          <button className="btn-primary" disabled={busy || !text.trim()} onClick={submit}>{voice ? <Mic size={16} /> : <Send size={16} />} Read order</button>
        </div>
        <div>
          <div className="label mb-2 flex items-center gap-1"><Sparkles size={11} /> Try an example</div>
          <div className="flex flex-wrap gap-1.5">
            {SAMPLES.map(s => <button key={s.label} onClick={() => { setText(s.text); setVoice(s.label.includes('Voice')) }} className="chip bg-stone-100 text-stone-600 hover:bg-brand-50 hover:text-brand-700">{s.label}</button>)}
          </div>
        </div>
        <p className="text-[11px] text-stone-400">Nothing is booked until you approve it.</p>
      </div>
    </Modal>
  )
}
