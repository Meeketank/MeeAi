import type { Bridge, Control, ScreenInfo } from './types'

/** Identity of a control that survives small moves: automation id when given, else role and name. */
export const keyOf = (c: Control) => (c.id ? `#${c.id}` : `${c.role}:${c.name}`)

/** Cheap fingerprint of what matters on screen. Two equal fingerprints mean nothing visible changed. */
export function fingerprint(s: ScreenInfo): string {
  const parts = s.controls.map((c) => `${keyOf(c)}|${c.enabled === false ? 0 : 1}|${c.focused ? 1 : 0}|${c.value ?? ''}|${Math.round(c.x / 8)},${Math.round(c.y / 8)}`)
  return `${s.process}|${s.windowTitle}|${parts.sort().join('~')}`
}

export interface Diff {
  titleChanged: boolean
  processChanged: boolean
  appeared: Control[]
  disappeared: Control[]
  changed: Control[]
  focusMoved: boolean
  any: boolean
}

export function diff(a: ScreenInfo, b: ScreenInfo): Diff {
  const before = new Map(a.controls.map((c) => [keyOf(c), c]))
  const after = new Map(b.controls.map((c) => [keyOf(c), c]))
  const appeared = [...after].filter(([k]) => !before.has(k)).map(([, c]) => c)
  const disappeared = [...before].filter(([k]) => !after.has(k)).map(([, c]) => c)
  const changed = [...after].filter(([k, c]) => {
    const o = before.get(k)
    return o && (o.enabled !== c.enabled || o.value !== c.value || o.focused !== c.focused)
  }).map(([, c]) => c)
  const focusKey = (s: ScreenInfo) => s.controls.find((c) => c.focused)
  const fa = focusKey(a), fb = focusKey(b)
  const focusMoved = (fa ? keyOf(fa) : '') !== (fb ? keyOf(fb) : '')
  const titleChanged = a.windowTitle !== b.windowTitle
  const processChanged = a.process !== b.process
  return { titleChanged, processChanged, appeared, disappeared, changed, focusMoved,
    any: titleChanged || processChanged || appeared.length > 0 || disappeared.length > 0 || changed.length > 0 || focusMoved }
}

const BUSY = /\b(loading|please wait|processing|working on it|saving|opening|connecting|downloading|installing)\b/i

/** True when the screen shows that the app is still working, such as a progress bar or a "Loading" label. */
export function looksBusy(s: ScreenInfo): boolean {
  return s.controls.some((c) => c.role === 'progressbar' || BUSY.test(c.name)) || /not responding/i.test(s.windowTitle)
}

export interface SettleOptions { quietMs: number; timeoutMs: number; pollMs: number }
export const SETTLE_DEFAULT: SettleOptions = { quietMs: 200, timeoutMs: 5000, pollMs: 70 }

export interface Settled { screen: ScreenInfo; ms: number; timedOut: boolean; busy: boolean }

/**
 * Waits until the screen stops changing and shows no loading signs, instead of a fixed sleep.
 * This is what tells "the app is still processing" apart from "the click did nothing".
 */
export async function settle(b: Bridge, o: SettleOptions = SETTLE_DEFAULT, stopped: () => boolean = () => false): Promise<Settled> {
  const t0 = performance.now()
  if (b.quietMs && (await b.quietMs()) !== null) return settleByEvents(b, o, stopped, t0)
  let s = await b.screen()
  let fp = fingerprint(s)
  let stableSince = performance.now()
  while (!stopped()) {
    const now = performance.now()
    if (now - t0 > o.timeoutMs) return { screen: s, ms: now - t0, timedOut: true, busy: looksBusy(s) }
    if (now - stableSince >= o.quietMs && !looksBusy(s)) return { screen: s, ms: now - t0, timedOut: false, busy: false }
    await new Promise((r) => setTimeout(r, o.pollMs))
    s = await b.screen()
    const f = fingerprint(s)
    if (f !== fp) { fp = f; stableSince = performance.now() }
  }
  return { screen: s, ms: performance.now() - t0, timedOut: false, busy: looksBusy(s) }
}

/** Event-driven: waits until the front app has sent no UI events for quietMs, then reads the screen once. */
async function settleByEvents(b: Bridge, o: SettleOptions, stopped: () => boolean, t0: number): Promise<Settled> {
  const poll = Math.min(o.pollMs, 25)
  while (!stopped()) {
    const elapsed = performance.now() - t0
    // Quiet only counts from the start of the wait, so an app that has not reacted yet is not "settled".
    const quiet = Math.min((await b.quietMs!()) ?? 0, elapsed)
    if (quiet >= o.quietMs || elapsed > o.timeoutMs) {
      const s = await b.screen()
      const ms = performance.now() - t0
      if (elapsed > o.timeoutMs) return { screen: s, ms, timedOut: true, busy: looksBusy(s) }
      if (!looksBusy(s)) return { screen: s, ms, timedOut: false, busy: false }
    }
    await new Promise((r) => setTimeout(r, poll))
  }
  const s = await b.screen()
  return { screen: s, ms: performance.now() - t0, timedOut: false, busy: looksBusy(s) }
}

const TROUBLE = /\b(error|failed|failure|cannot|can't|could not|couldn't|not responding|denied|invalid|unable|problem|exception|not found)\b/i

/** A dialog or message that appeared after an action and reads like trouble. */
export function troubleAfter(d: Diff, after: ScreenInfo): string | null {
  const fresh = d.appeared.filter((c) => TROUBLE.test(c.name)).map((c) => c.name)
  if (d.titleChanged && TROUBLE.test(after.windowTitle)) fresh.unshift(after.windowTitle)
  return fresh.length ? fresh.slice(0, 3).join(' / ') : null
}
