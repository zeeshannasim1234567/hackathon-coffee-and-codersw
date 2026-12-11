// Voice layer.
// STT: browser Web Speech API first; if it fails, record audio and let the server transcribe (Whisper / Amazon Transcribe).
// TTS: Amazon Polly (if enabled on the server) > best natural browser voice (Edge "Natural", Google voices) > default.
import { useEffect, useState } from 'react'

const SR: any = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
export const sttSupported = !!SR

export const isUrdu = (t: string) => /[؀-ۿ]/.test(t) ||
  ((t.toLowerCase().match(/\b(hai|ka|ki|ke|ko|aap|mera|kya|nahi|haan|kar|se|par|aur|boliye|rupay|liye|tha)\b/g) || []).length / Math.max(1, t.split(/\s+/).length)) > 0.12

export function listen(lang: string, onResult: (text: string, final: boolean, alts?: string[]) => void, onEnd: (err?: string) => void) {
  if (!SR) { onEnd('unsupported'); return () => {} }
  const r = new SR()
  r.lang = lang
  r.interimResults = true
  r.continuous = false
  r.maxAlternatives = 5  // several guesses: the classifier uses the first one with a clear yes / no
  let gotFinal = false, ended = false
  const end = (err?: string) => { if (!ended) { ended = true; onEnd(err) } }
  r.onresult = (e: any) => {
    let txt = ''
    for (let i = 0; i < e.results.length; i++) { txt += e.results[i][0].transcript + ' '; if (e.results[i].isFinal) gotFinal = true }
    const last = e.results[e.results.length - 1]
    const alts: string[] = []
    for (let j = 1; j < (last?.length || 0); j++) alts.push((txt.trim().slice(0, -last[0].transcript.trim().length) + last[j].transcript).trim())
    onResult(txt.trim(), gotFinal, alts)
  }
  r.onerror = (e: any) => end(gotFinal ? undefined : e.error)
  r.onend = () => end(gotFinal ? undefined : 'ended')
  try { r.start() } catch { end('start-failed') }
  return () => { try { r.stop() } catch { /* already stopped */ } }
}

// ---- fallback recorder: MediaRecorder -> /api/stt ----
export async function recordAndTranscribe(ms: number, lang: string, hint = 'call'): Promise<string> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const rec = new MediaRecorder(stream)
  const chunks: Blob[] = []
  rec.ondataavailable = e => chunks.push(e.data)
  const done = new Promise<void>(res => (rec.onstop = () => res()))
  rec.start()
  await new Promise(r => setTimeout(r, ms))
  rec.stop(); await done
  stream.getTracks().forEach(t => t.stop())
  const fd = new FormData(); fd.append('file', new Blob(chunks, { type: 'audio/webm' }), 'answer.webm')
  const r = await fetch(`/api/stt?lang=${lang}&hint=${hint}`, { method: 'POST', body: fd })
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || 'Server transcription failed')
  return (await r.json()).text
}

// ---- quick answer: record until the speaker goes quiet, then transcribe on the server (Groq Whisper) ----
// Starts listening at once, stops ~0.7 s after the person stops talking (instead of the browser's long wait),
// and gives up after `waitMs` of silence with no speech at all. Returns '' when nobody spoke.
export function recordAnswer(lang: string, opts: { waitMs?: number; maxMs?: number; onSpeech?: () => void; onUpload?: () => void } = {}) {
  let cancel = () => {}
  const p = (async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    const ctx = new AudioContext(), an = ctx.createAnalyser(); an.fftSize = 1024
    ctx.createMediaStreamSource(stream).connect(an)
    const buf = new Float32Array(an.fftSize)
    const rec = new MediaRecorder(stream), chunks: Blob[] = []
    rec.ondataavailable = e => chunks.push(e.data)
    const stopped = new Promise<void>(res => (rec.onstop = () => res()))
    rec.start(100)
    const t0 = performance.now()
    let spoke = 0, lastLoud = 0, floor = 0.01, aborted = false
    await new Promise<void>(done => {
      cancel = () => { aborted = true; done() }
      const tick = () => {
        if (aborted) return
        an.getFloatTimeDomainData(buf)
        let sum = 0; for (const v of buf) sum += v * v
        const rms = Math.sqrt(sum / buf.length), now = performance.now()
        if (!spoke) floor = floor * 0.95 + rms * 0.05                      // learn the room's noise level
        if (rms > Math.max(0.02, floor * 3)) { if (!spoke) { spoke = now; opts.onSpeech?.() } lastLoud = now }
        if (spoke && now - lastLoud > 700 && now - spoke > 300) return done()   // finished talking
        if (!spoke && now - t0 > (opts.waitMs ?? 6000)) return done()          // nobody spoke
        if (now - t0 > (opts.maxMs ?? 8000)) return done()
        requestAnimationFrame(tick)
      }
      tick()
    })
    rec.stop(); await stopped
    stream.getTracks().forEach(x => x.stop()); ctx.close()
    if (aborted || !spoke) return ''
    opts.onUpload?.()
    const fd = new FormData(); fd.append('file', new Blob(chunks, { type: 'audio/webm' }), 'answer.webm')
    const r = await fetch(`/api/stt?lang=${lang}&hint=call`, { method: 'POST', body: fd })
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || 'Server transcription failed')
    return ((await r.json()).text || '') as string
  })()
  return { result: p, cancel: () => cancel() }
}

// ---- live mic level (0..1) so people can SEE the mic is hearing them ----
export function useMicLevel(active: boolean) {
  const [level, setLevel] = useState(0)
  useEffect(() => {
    if (!active) { setLevel(0); return }
    let raf = 0, stream: MediaStream | null = null, ctx: AudioContext | null = null, alive = true
    navigator.mediaDevices.getUserMedia({ audio: true }).then(s => {
      if (!alive) { s.getTracks().forEach(t => t.stop()); return }
      stream = s; ctx = new AudioContext()
      const an = ctx.createAnalyser(); an.fftSize = 512
      ctx.createMediaStreamSource(s).connect(an)
      const buf = new Uint8Array(an.fftSize)
      const tick = () => {
        an.getByteTimeDomainData(buf)
        let sum = 0; for (const v of buf) sum += ((v - 128) / 128) ** 2
        setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4))
        raf = requestAnimationFrame(tick)
      }
      tick()
    }).catch(() => setLevel(-1))
    return () => { alive = false; cancelAnimationFrame(raf); stream?.getTracks().forEach(t => t.stop()); ctx?.close() }
  }, [active])
  return level
}

// ---- natural voices ----
let voicesCache: SpeechSynthesisVoice[] = []
const loadVoices = () => (voicesCache = speechSynthesis.getVoices())
if ('speechSynthesis' in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices }

const quality = (v: SpeechSynthesisVoice) => (/natural|neural/i.test(v.name) ? 30 : /online|google/i.test(v.name) ? 20 : 0) + (v.localService ? 0 : 5)

export function rankedVoices(urdu: boolean) {
  // Roman Urdu is Latin script, so Indian-English / Hindi neural voices pronounce it most naturally.
  const pref = urdu ? ['en-IN', 'hi-IN', 'ur-PK', 'en-PK', 'en-GB'] : ['en-IN', 'en-PK', 'en-GB', 'en-US', 'en-AU']
  return [...voicesCache]
    .filter(v => pref.some(p => v.lang.replace('_', '-').startsWith(p.split('-')[0])))
    .sort((a, b) => {
      const pa = pref.findIndex(p => a.lang.replace('_', '-') === p), pb = pref.findIndex(p => b.lang.replace('_', '-') === p)
      return quality(b) - quality(a) || (pa < 0 ? 99 : pa) - (pb < 0 ? 99 : pb)
    })
}
export const getVoicePref = () => localStorage.getItem('voice') || ''
export const setVoicePref = (name: string) => localStorage.setItem('voice', name)
export const allVoices = () => voicesCache

let audio: HTMLAudioElement | null = null
let token = 0

/** Speak sentence by sentence (more natural pacing). onSentence(i) lets the UI highlight what the bot is saying. */
// ---- voice "characters" for the call: female Urdu IVR voice, male English voice ----
export type VoiceKind = 'ur-female' | 'en-male' | 'auto' | 'message'  // message: the server picks Urdu (Uzma) or English from the text
const MALE = /(asad|prabhat|ravi|hemant|madhur|guy|ryan|david|mark|george|christopher|eric|andrew|brian|roger|steffan|thomas|william|liam|connor|male)/i
const FEMALE = /(uzma|neerja|swara|kajal|heera|zira|hazel|susan|aria|jenny|sonia|libby|ava|emma|michelle|natasha|clara|female|हिन्दी)/i
export const browserUrduVoice = () => allVoices().filter(v => v.lang.startsWith('ur')).sort((a, b) => +FEMALE.test(b.name) - +FEMALE.test(a.name) || quality(b) - quality(a))[0]
// Server neural voices (Azure / Edge ur-PK-UzmaNeural etc.). Set from /api/config on load.
let serverVoice: { engine: string; urdu: boolean; voices: Record<string, string> } = { engine: 'browser', urdu: false, voices: {} }
export const setServerVoice = (v: any) => { if (v?.engine) serverVoice = v }
export const getServerVoice = () => serverVoice
export const urduVoice = browserUrduVoice
// Urdu calls always use Uzma (ur-PK, female) with natural 0.35 s pauses between sentences. English uses Prabhat (en-male).
const UZMA = 'ur-PK-UzmaNeural'
const GAP = 'natural'
/** Should Urdu lines be spoken from Urdu script (true) or from the Roman Urdu version (false)? */
export const hasUrduVoice = () => (serverVoice.urdu ? true : !!browserUrduVoice())
const clips = new Map<string, string>()
const pickFor = (text: string, kind: string) => (kind === 'ur-female' || (!kind && isUrdu(text)) ? UZMA : '')
async function serverClip(text: string, kind: string): Promise<string | null> {
  const voice = pickFor(text, kind)
  const gap = GAP
  const key = `${kind}|${voice}|${gap}|${text}`
  if (clips.has(key)) return clips.get(key)!
  const r = await fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, kind, voice, gap }) })
  if (r.status !== 200) return null
  const url = URL.createObjectURL(await r.blob())
  clips.set(key, url)
  return url
}
/** Warm the server voice cache (e.g. while the phone rings) so the bot answers with no delay. */
export function prefetchVoice(items: { text: string; kind?: VoiceKind | ''; voice?: string }[]) {
  if (serverVoice.engine === 'browser') return
  fetch('/api/tts/prefetch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: items.map(i => { const kind = i.kind === 'auto' ? '' : i.kind || ''; return { text: i.text, kind, voice: i.voice ?? pickFor(i.text, kind), gap: GAP } }) }) })
    // then pull the clips into the page; the server waits for renders already running instead of repeating them
    .then(() => items.filter(i => !i.voice).forEach(i => serverClip(i.text, i.kind === 'auto' ? '' : i.kind || '').catch(() => {})))
    .catch(() => {})
}
export function pickVoice(kind: VoiceKind): SpeechSynthesisVoice | undefined {
  if (kind === 'ur-female') {
    const ur = urduVoice()
    if (ur) return ur
    return rankedVoices(true).filter(v => !MALE.test(v.name)).sort((a, b) => +FEMALE.test(b.name) - +FEMALE.test(a.name) || quality(b) - quality(a))[0]
  }
  if (kind === 'en-male') {
    const en = rankedVoices(false)
    return en.find(v => MALE.test(v.name) && quality(v) >= 20) || en.find(v => MALE.test(v.name)) || en[0]
  }
  return undefined
}

/** Sentences of a long text, kept whole around amounts ("Rs. 16,900" is not a sentence end). */
export const sentences = (text: string) => text.split(/(?<=[.?!۔])\s+(?!\d)/).map(s => s.trim()).filter(Boolean)

/** Render a long text's sentences ahead of time (both the server cache and this page), so playing it later is instant. */
export function prefetchSentences(text: string, kind: VoiceKind) {
  if (text) prefetchVoice(sentences(text).map(s => ({ text: s, kind })))
}

/** Long texts: all sentences render in parallel and playback starts with the first one, instead of waiting for one long clip. */
async function speakStream(text: string, kind: string, my: number, onDone?: () => void, onSentence?: (i: number, parts: string[]) => void): Promise<boolean> {
  const parts = sentences(text)
  const urls = parts.map(p => serverClip(p, kind).catch(() => null))
  for (let i = 0; i < parts.length; i++) {
    const url = await urls[i]
    if (my !== token) return true
    if (!url) { if (i === 0) return false; break }          // nothing played yet: let the caller fall back
    const a = new Audio(url)
    audio = a
    onSentence?.(i, parts)
    await new Promise<void>(res => { a.onended = () => res(); a.onerror = () => res(); a.play().catch(() => res()) })
    if (my !== token) return true
  }
  onSentence?.(parts.length, parts); onDone?.()
  return true
}

export async function speak(text: string, onDone?: () => void, onSentence?: (i: number, parts: string[]) => void, opts: { robot?: boolean; kind?: VoiceKind; stream?: boolean } = {}) {
  stopSpeaking()
  const my = ++token
  const parts = text.match(/[^.?!۔]+[.?!۔]?/g)?.map(s => s.trim()).filter(Boolean) || [text]
  if (opts.stream && !opts.robot && serverVoice.engine !== 'browser') try {
    if (await speakStream(text, opts.kind && opts.kind !== 'auto' ? opts.kind : '', my, onDone, onSentence)) return
    if (my !== token) return
  } catch { /* fall through */ }
  if (!opts.stream && !opts.robot && serverVoice.engine !== 'browser') try {
    const url = await serverClip(text, opts.kind && opts.kind !== 'auto' ? opts.kind : '')
    if (url && my === token) {
      const a = new Audio(url)
      audio = a
      // highlight the sentence being spoken, using its share of the text as a share of the clip's length
      const total = parts.join(' ').length
      const cum = parts.map((_, i) => parts.slice(0, i + 1).join(' ').length / total)
      let last = -1
      a.ontimeupdate = () => {
        const f = a.currentTime / (a.duration || 1)
        const i = Math.max(0, cum.findIndex(c => f <= c))
        if (i !== last) { last = i; onSentence?.(i, parts) }
      }
      a.onended = () => { if (my === token) { onSentence?.(parts.length, parts); onDone?.() } }
      onSentence?.(0, parts)
      await a.play()
      return
    }
    if (my !== token) return
  } catch { /* autoplay blocked or server voice down: use the browser voice */ }
  const urdu = isUrdu(text)
  const pref = undefined as SpeechSynthesisVoice | undefined  // fixed defaults: Uzma for Urdu, Prabhat for English (no picker)
  // robot = an answering machine: deliberately flat, local (non-natural) voice
  const voice = opts.robot ? (allVoices().find(v => v.localService && /en/i.test(v.lang) && !/natural/i.test(v.name)) || allVoices()[0])
    : opts.kind && opts.kind !== 'auto' ? (pickVoice(opts.kind) || pref || rankedVoices(urdu)[0]) : (pref || rankedVoices(urdu)[0])
  // Queue every sentence at once: the browser starts the next one the moment the last ends (no gap to wait for).
  let finished = false
  const finish = () => { if (!finished && my === token) { finished = true; onSentence?.(parts.length, parts); onDone?.() } }
  let safety = 0
  const arm = (i: number) => { clearTimeout(safety); safety = window.setTimeout(finish, 2500 + parts.slice(i).join(' ').length * 90) } // some voices never fire onend
  parts.forEach((part, i) => {
    const u = new SpeechSynthesisUtterance(part)
    if (voice) { u.voice = voice; u.lang = voice.lang } else u.lang = urdu ? 'hi-IN' : 'en-IN'
    u.rate = opts.robot ? 1.08 : /natural|neural|google/i.test(voice?.name || '') ? 1.0 : 0.92
    u.pitch = opts.robot ? 0.55 : 1.0
    u.onstart = () => { if (my === token) { arm(i); onSentence?.(i, parts) } }
    if (i === parts.length - 1) { u.onend = finish; u.onerror = finish }
    speechSynthesis.speak(u)
  })
  arm(0)
}
export function stopSpeaking() { token++; audio?.pause(); speechSynthesis.cancel() }

// ---- ringtone (synthesised with Web Audio: classic two-tone ring, ~1s on / 2s off) ----
let ringCtx: AudioContext | null = null
let ringTimer: number | undefined
export function startRingtone() {
  stopRingtone()
  ringCtx = new AudioContext()
  const ctx = ringCtx
  const burst = () => {
    const t0 = ctx.currentTime
    const gain = ctx.createGain(); gain.connect(ctx.destination)
    gain.gain.setValueAtTime(0, t0)
    for (let k = 0; k < 2; k++) {               // two short rings per cycle
      const s = t0 + k * 0.45
      gain.gain.linearRampToValueAtTime(0.18, s + 0.03)
      gain.gain.setValueAtTime(0.18, s + 0.35)
      gain.gain.linearRampToValueAtTime(0, s + 0.4)
    }
    for (const f of [440, 480]) {               // dual-tone like a phone ring
      const o = ctx.createOscillator(); o.frequency.value = f; o.type = 'sine'
      o.connect(gain); o.start(t0); o.stop(t0 + 0.9)
    }
  }
  burst()
  ringTimer = window.setInterval(burst, 2500)
}
export function stopRingtone() {
  if (ringTimer) clearInterval(ringTimer)
  ringTimer = undefined
  ringCtx?.close().catch(() => {}); ringCtx = null
}

// ---- keypad tones (DTMF) ----
const DTMF: Record<string, [number, number]> = { '1': [697, 1209], '2': [697, 1336], '3': [697, 1477], '4': [770, 1209], '5': [770, 1336], '6': [770, 1477], '7': [852, 1209], '8': [852, 1336], '9': [852, 1477], '*': [941, 1209], '0': [941, 1336], '#': [941, 1477] }
export function dtmf(key: string) {
  const f = DTMF[key]; if (!f) return
  const ctx = new AudioContext(); const g = ctx.createGain(); g.gain.value = 0.15; g.connect(ctx.destination)
  for (const hz of f) { const o = ctx.createOscillator(); o.frequency.value = hz; o.connect(g); o.start(); o.stop(ctx.currentTime + 0.18) }
  setTimeout(() => ctx.close(), 400)
}

// ---- manual recorder (tap to start, tap to stop), used for WhatsApp-style voice notes ----
export class Recorder {
  private rec?: MediaRecorder; private chunks: Blob[] = []; private stream?: MediaStream
  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    this.chunks = []
    this.rec = new MediaRecorder(this.stream)
    this.rec.ondataavailable = e => e.data.size && this.chunks.push(e.data)
    this.rec.start()
  }
  stop(): Promise<Blob> {
    return new Promise(res => {
      if (!this.rec) return res(new Blob())
      this.rec.onstop = () => { this.stream?.getTracks().forEach(t => t.stop()); res(new Blob(this.chunks, { type: 'audio/webm' })) }
      this.rec.stop()
    })
  }
  cancel() { try { this.rec?.stop() } catch { /* ignore */ } this.stream?.getTracks().forEach(t => t.stop()) }
}
