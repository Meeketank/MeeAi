
/** 16-bit mono WAV, the format whisper.cpp expects. */
export function encodeWav(samples: Float32Array, rate = 16000): Uint8Array {
  const out = new Uint8Array(44 + samples.length * 2)
  const v = new DataView(out.buffer)
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVEfmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  str(36, 'data'); v.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true)
  return out
}

export function rms(frame: Float32Array): number {
  let s = 0
  for (const x of frame) s += x * x
  return Math.sqrt(s / (frame.length || 1))
}

/**
 * Energy based speech detector with a short hangover so pauses inside a sentence do not cut it.
 * It learns the room's steady noise (a fan, an AC) and only counts sound well above it as speech.
 */
export class Vad {
  speaking = false
  private quiet = 0
  private loud = 0
  /** Running estimate of background noise, learned while nobody is speaking. */
  floor = -1
  constructor(public threshold = 0.015, private startFrames = 6, private endFrames = 25) {}
  /** Feed one 20 ms frame. Returns 'start' or 'end' when the state changes. */
  push(frame: Float32Array): 'start' | 'end' | null {
    const e = rms(frame)
    // Starts from the first frame, falls fast to a quieter room and rises slowly, so it follows the
    // steady noise between words. Rising a little even mid-speech means a fan can never hold it open.
    if (this.floor < 0) this.floor = Math.min(e, 0.02) // capped so speaking at once still counts
    else this.floor = e < this.floor ? this.floor * 0.9 + e * 0.1 : this.floor + (e - this.floor) * (this.speaking ? 0.002 : 0.01)
    const hot = e > Math.max(this.threshold, this.floor * 3)
    if (!this.speaking) {
      this.loud = hot ? this.loud + 1 : 0
      if (this.loud >= this.startFrames) { this.speaking = true; this.quiet = 0; return 'start' }
      return null
    }
    this.quiet = hot ? 0 : this.quiet + 1
    if (this.quiet >= this.endFrames) { this.speaking = false; this.loud = 0; return 'end' }
    return null
  }
}

export interface VoiceOptions {
  sttUrl: () => string
  /** auto, en or hi. Passed to whisper.cpp so Hindi is transcribed in Devanagari. */
  language?: () => string
  /** `overlapped`: MeeAi was talking while this was recorded. */
  onText: (text: string, final: boolean, overlapped: boolean) => void
  selfTalking?: () => boolean
  onLevel?: (level: number) => void
  onError?: (msg: string) => void
}

async function transcribe(url: string, audio: Float32Array, language = 'auto'): Promise<string> {
  const form = new FormData()
  form.append('file', new Blob([encodeWav(audio) as BlobPart], { type: 'audio/wav' }), 'a.wav')
  form.append('response_format', 'json')
  form.append('temperature', '0')
  form.append('language', language)
  // Whisper always encodes 30 s of audio; a short command only needs its own length (50 frames a second),
  // which makes it several times faster. Greedy decoding and no timestamps save more.
  form.append('audio_ctx', String(audioCtx(audio.length / 16000)))
  form.append('best_of', '1')
  form.append('no_timestamps', 'true')
  const r = await fetch(`${url.replace(/\/$/, '')}/inference`, { method: 'POST', body: form })
  if (!r.ok) throw new Error('The speech engine did not answer.')
  const j = await r.json()
  return clean(String(j.text ?? ''))
}

/** Encoder frames for a clip: its length plus some margin, at least 4 s worth so very short words still decode well. */
export function audioCtx(seconds: number): number {
  return Math.min(1500, Math.max(200, Math.ceil(seconds * 50) + 64))
}

/** Whisper turns noise into stock phrases from its training videos. These alone are never a command. */
const NOISE = /^(thank you|thanks|thanks for watching|thank you for watching|please subscribe|subscribe|you|bye|okay|ok|hmm+|uh+|um+|so|music|applause|silence|the end|\.+|\W*)$/i
export function clean(text: string): string {
  const t = text.replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|♪/g, '').replace(/\s+/g, ' ').trim()
  return NOISE.test(t.replace(/[.!?,]+$/g, '').trim()) ? '' : t
}

/**
 * Always-listening microphone. Speech is cut into sentences by the detector. While a sentence is
 * still being spoken, a rolling snapshot is transcribed about every second, so "stop" is heard quickly
 * and finished clauses can be acted on before the sentence ends.
 */
export class VoiceListener {
  private ctx?: AudioContext
  private stream?: MediaStream
  private chunks: Float32Array[] = []
  private vad = new Vad()
  private partialTimer = 0
  private busy = false
  private holding = false
  private overlapped = false
  /** The last 200 ms before speech was detected, so first syllables are not cut off. */
  private preroll: Float32Array[] = []
  active = false

  constructor(private o: VoiceOptions) {}

  async start() {
    if (this.active) return
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      this.ctx = new AudioContext({ sampleRate: 16000 })
      await this.ctx.audioWorklet.addModule('/pcm-worklet.js')
      const src = this.ctx.createMediaStreamSource(this.stream)
      const node = new AudioWorkletNode(this.ctx, 'pcm')
      node.port.onmessage = (e) => this.frame(e.data as Float32Array)
      src.connect(node)
      this.active = true
    } catch (e) {
      this.o.onError?.('The microphone is not available. Check Windows privacy settings for microphone access.')
      this.stop()
    }
  }

  stop() {
    this.active = false
    clearInterval(this.partialTimer)
    this.stream?.getTracks().forEach((t) => t.stop())
    void this.ctx?.close()
    this.ctx = undefined
    this.chunks = []
  }

  /** Push to talk: everything between hold(true) and hold(false) is one request, whatever the detector thinks. */
  hold(on: boolean) {
    if (on === this.holding) return
    this.holding = on
    this.overlapped = false
    clearInterval(this.partialTimer)
    if (on) {
      this.chunks = [...this.preroll]
      this.partialTimer = window.setInterval(() => void this.partial(), 1000)
    } else void this.final()
  }

  private frame(f: Float32Array) {
    this.o.onLevel?.(Math.min(1, rms(f) * 12))
    this.preroll.push(f)
    if (this.preroll.length > 10) this.preroll.shift()
    const self = !!this.o.selfTalking?.()
    if (this.holding) { this.chunks.push(f); return }
    const ev = this.vad.push(f)
    if (ev === 'start') {
      this.chunks = this.preroll.slice(0, -1)
      this.overlapped = false
      this.partialTimer = window.setInterval(() => void this.partial(), 1100)
    }
    if (this.vad.speaking || ev === 'end') { this.chunks.push(f); this.overlapped ||= self }
    if (ev === 'end') { clearInterval(this.partialTimer); void this.final() }
  }

  private snapshot(): Float32Array {
    const n = this.chunks.reduce((a, c) => a + c.length, 0)
    const out = new Float32Array(n)
    let o = 0
    for (const c of this.chunks) { out.set(c, o); o += c.length }
    return out
  }

  /** How long the last transcription took. On a slow PC partials would only delay the final text, so they pause. */
  private lastMs = 0

  private async partial() {
    if (this.busy || this.lastMs > 1500 || (!this.vad.speaking && !this.holding)) return
    this.busy = true
    try {
      const t = await transcribe(this.o.sttUrl(), this.snapshot().slice(-16000 * 12), this.o.language?.())
      if (t) this.o.onText(t, false, this.overlapped)
    } catch { /* partials are best effort */ } finally { this.busy = false }
  }

  private async final() {
    const audio = this.snapshot()
    const overlapped = this.overlapped
    this.chunks = []
    if (audio.length < 16000 * 0.3) return
    // A partial still running would make the final wait behind it.
    for (let i = 0; this.busy && i < 40; i++) await new Promise((r) => setTimeout(r, 50))
    try {
      const t0 = performance.now()
      const t = await transcribe(this.o.sttUrl(), audio, this.o.language?.())
      this.lastMs = (performance.now() - t0) / Math.max(1, audio.length / 16000 / 3)
      if (t) this.o.onText(t, true, overlapped)
    } catch (e) { this.o.onError?.(e instanceof Error ? e.message : 'Speech recognition failed.') }
  }
}

/** Why the microphone could not open, in plain words, with the Windows page that fixes it. */
export function micProblem(name: string): { error: string; fix: string } {
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return { error: 'No microphone was found. Plug one in, or choose it in Windows Settings, Sound, Input.', fix: 'ms-settings:sound' }
  if (name === 'NotReadableError' || name === 'AbortError') return { error: 'The microphone is busy or its driver failed. Close other apps that record, then try again.', fix: 'ms-settings:sound' }
  return { error: 'Microphone access was refused. Click Allow when MeeAi asks, and turn on "Let desktop apps access your microphone".', fix: 'ms-settings:privacy-microphone' }
}

/**
 * Opens the microphone inside MeeAi itself: the first time this shows the permission prompt, and while
 * listening it gives a live level, so the person sees that they are heard whichever engine is listening.
 */
export async function micMeter(onLevel: (l: number) => void): Promise<{ stop: () => void } | { error: string; fix: string }> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    const ctx = new AudioContext()
    await ctx.resume().catch(() => {})
    const an = ctx.createAnalyser()
    an.fftSize = 1024
    ctx.createMediaStreamSource(stream).connect(an)
    const buf = new Float32Array(an.fftSize)
    const timer = window.setInterval(() => { an.getFloatTimeDomainData(buf); onLevel(Math.min(1, rms(buf) * 12)) }, 60)
    return { stop: () => { clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); void ctx.close() } }
  } catch (e) {
    return micProblem((e as { name?: string })?.name ?? '')
  }
}

/** Speaks with a voice that is installed in Windows. Cloud voices are skipped so nothing leaves the PC. */
export function speak(text: string, onEnd?: () => void): boolean {
  const synth = window.speechSynthesis
  if (!synth) return false
  const u = new SpeechSynthesisUtterance(text)
  const lang = /[\u0900-\u097F]/.test(text) ? 'hi' : 'en'
  const voices = synth.getVoices()
  const local = voices.find((v) => v.localService && v.lang.startsWith(lang))
  // Voices load late on first use; an empty list means the default (installed) voice will speak.
  if (voices.length && !local) return false
  if (local) u.voice = local; else u.lang = lang === 'hi' ? 'hi-IN' : 'en-US'
  u.rate = 1.05
  synth.cancel()
  if (onEnd) u.onend = u.onerror = onEnd
  synth.speak(u)
  return true
}
