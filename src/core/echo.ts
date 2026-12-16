import { isStopWord } from './parser'

const words = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{M}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean)
const within = (all: string[], part: string[]) => ` ${all.join(' ')} `.includes(` ${part.join(' ')} `)

/**
 * Keeps MeeAi from obeying its own voice. While it talks (and a moment after) the only thing that gets
 * through is a stop word it did not say itself; late transcripts are matched against what it said.
 */
export class EchoGuard {
  private said: { words: string[]; from: number; end: number }[] = []

  /** A new sentence cuts off the one before it. */
  started(text: string, now = Date.now()) {
    this.cut(now)
    // shortcut: the end is guessed from the length in case Windows never reports it.
    this.said = [...this.said.slice(-4), { words: words(text), from: now, end: now + 1500 + text.length * 90 }]
  }

  /** The voice finished or was silenced. */
  cut(now = Date.now()) { const l = this.said.at(-1); if (l && l.end > now) l.end = now }

  talking(now = Date.now()) { const l = this.said.at(-1); return !!l && now < l.end + 800 }

  /** `overlapped`: the microphone picked up this sentence while MeeAi was talking. */
  isMine(heard: string, overlapped = false, now = Date.now()): boolean {
    const h = words(heard)
    if (!h.length) return false
    const recent = this.said.filter((s) => now - s.end < 8000)
    if (overlapped || this.talking(now)) return !isStopWord(heard) || recent.some((s) => within(s.words, h))
    return recent.some((s) =>
      (within(s.words, h) && h.length >= s.words.length * 0.6 && (h.length > 1 || now - s.end < 3000)) ||
      (h.length >= 4 && h.filter((w) => s.words.includes(w)).length >= h.length * 0.7))
  }
}
