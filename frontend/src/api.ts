export type Address = { house: string; street: string; area: string; landmark: string; city: string; province: string; confidence: number; missing: string[]; landmark_only: boolean; raw?: string }
export type Reason = { points: number; text: string }
export type Order = { id: number; created_at: string; source: string; raw_text: string; customer_name: string; phone: string; city: string; address_raw: string; address: Address; items: string; qty: number; cod_amount: number; courier: string; status: string; risk_score: number; risk_reasons: Reason[]; call_outcome: string; tracking_id: string }
export type Draft = { id: number; created_at: string; action: string; title: string; payload: any; status: string; order_id?: number; message_id?: number; result: any; order?: Order; who?: string; message?: { text: string; phone: string; sender: string; channel: string; audio_url: string } | null }
export type Thread = { key: string; phone: string; name: string; count: number; pending: number; last: string; last_at: string; last_dir: string; last_voice: boolean }
export type FeedItem = { at: string; who: 'ai' | 'you'; kind: string; text: string; minutes?: number; rs?: number; decision?: string; outcome?: string; quote?: string }
export type Message = { id: number; created_at: string; phone: string; sender: string; direction: string; channel: string; text: string; intent: string; draft_id?: number; auto: boolean; audio_url?: string }
export type Parcel = { id: number; tracking_id: string; courier: string; customer_name: string; phone: string; city: string; cod_amount: number; status: string; location: string; last_update: string; stuck: boolean; days_since_update: number; cod_unpaid: boolean }

async function req<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts })
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || r.statusText)
  return r.json()
}
const post = <T,>(path: string, body: any = {}) => req<T>(path, { method: 'POST', body: JSON.stringify(body) })

export const api = {
  orders: () => req<Order[]>('/api/orders'),
  drafts: (status = 'pending') => req<Draft[]>(`/api/drafts?status=${status}`),
  approve: (id: number, edits?: any) => post<Draft>(`/api/drafts/${id}/approve`, { edits }),
  reject: (id: number, reason = '') => post<Draft>(`/api/drafts/${id}/reject`, { reason }),
  decideCancel: (orderId: number, cancel: boolean) => post<Draft>(`/api/orders/${orderId}/cancel-request`, { cancel }),
  approvals: () => req<any[]>('/api/approvals'),
  reply: (phone: string, text: string) => post<{ sent: boolean; draft_id: number }>(`/api/chats/${phone}/reply`, { text }),
  send: (text: string, sender: string, phone = '', channel = 'text') => post<any>('/api/inbox/message', { text, sender, phone, channel }),
  sendVoice: async (blob: Blob, sender: string, phone = '') => {
    const fd = new FormData(); fd.append('file', blob, 'note.webm'); fd.append('sender', sender); fd.append('phone', phone)
    const r = await fetch('/api/inbox/voice', { method: 'POST', body: fd })
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || r.statusText)
    return r.json()
  },
  messages: (phone = '') => req<Message[]>(`/api/messages${phone ? `?phone=${phone}` : ''}`),
  cleanAddress: (text: string, city: string) => post<Address>('/api/address/clean', { text, city }),
  customers: () => req<any[]>('/api/customers'),
  runCalls: () => post<{ queued: number; calls: { order_id: number; name: string; phone: string; city: string }[]; skipped: { order_id: number; name: string }[] }>('/api/calls/run'),
  callsWaiting: () => req<{ order_id: number; name: string; phone: string; city: string; cod_amount: number; status: string; has_phone: boolean }[]>('/api/calls/waiting'),
  setPhone: (orderId: number, phone: string) => post<Order>(`/api/orders/${orderId}/phone`, { phone }),
  callQueue: (phone = '') => req<{ order: Order; script: string; scripts: { en: string; ur: string; roman: string }; menu: { ur: string; roman: string }; reprompts?: { en: string; ur: string; roman: string }; closings?: Record<string, { en: string; ur: string; roman: string }> }[]>(`/api/calls/queue?phone=${phone}`),
  answerCall: (id: number, answer: string, script = '') => post<any>(`/api/calls/${id}/answer`, { answer, script }),
  echoCheck: (heard: string, script: string) => post<{ echo: boolean; score: number; speaker: string }>('/api/calls/echo-check', { heard, script }),
  classifyAnswer: (answer: string, script: string, alternatives: string[] = []) => post<{ outcome: string; text: string; clean: string; echo: boolean; echo_score: number; machine: boolean; machine_signals: string[]; matched: string[]; speaker: string }>('/api/calls/classify', { answer, script, alternatives }),
  reprompt: (id: number) => req<{ text: string; texts: { en: string; ur: string; roman: string } }>(`/api/calls/${id}/reprompt`),
  autoCalls: () => post<any[]>('/api/calls/auto'),
  parcels: () => req<Parcel[]>('/api/parcels'),
  track: (q: string) => req<{ parcel: Parcel | null; reply: string }>(`/api/track?q=${encodeURIComponent(q)}`),
  summary: () => req<any>('/api/summary'),
  feed: () => req<FeedItem[]>('/api/feed'),
  threads: () => req<Thread[]>('/api/threads'),
  stats: () => req<{ minutes_saved: number; rs_saved: number; pending: number }>('/api/stats'),
  config: () => req<any>('/api/config'),
  requestManifest: () => post<Draft>('/api/manifest/request'),
  reset: () => post('/api/demo/reset'),
}

export const rs = (n: number) => `Rs. ${(n || 0).toLocaleString('en-PK')}`
