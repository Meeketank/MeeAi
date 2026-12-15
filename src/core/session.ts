import type { Action, Bridge, Control, ScreenInfo, LogEntry, SessionState, Verdict } from './types'
import { assess, describe } from './safety'
import { checkRules, type Rule } from './rules'
import { isStopWord, parse } from './parser'
import { trustFor, type TrustMap } from './trust'

export interface SessionOptions {
  bridge: Bridge
  rules: () => Rule[]
  /** Ask the person. Resolves true to go ahead. Must also resolve false when the session is stopped. */
  confirm: (question: string, action: Action) => Promise<boolean>
  /** Optional local planner for sentences the offline reader cannot parse. */
  plan?: (text: string, screen?: string) => Promise<Action[] | null>
  /** Per-program trust levels. Hands-off programs are never touched; Ask programs confirm every step. */
  trust?: () => TrustMap
  /** Milliseconds of pause between actions so the person can follow and interrupt. */
  pace?: () => number
  onState?: (s: SessionState) => void
  onLog?: (e: LogEntry) => void
  maxSteps?: number
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export class Session {
  state: SessionState = 'idle'
  log: LogEntry[] = []
  private queue: Action[] = []
  private stopped = false
  private paused = false
  private running = false
  private pendingConfirm: ((ok: boolean) => void) | null = null

  constructor(private o: SessionOptions) {}

  private set(s: SessionState) {
    this.state = s
    this.o.onState?.(s)
  }

  private note(level: LogEntry['level'], text: string) {
    const e = { at: Date.now(), level, text }
    this.log.push(e)
    this.o.onLog?.(e)
  }

  /** Turns a sentence into steps: offline reader first, local model only for what it cannot read. */
  private async understand(t: string): Promise<Action[]> {
    const parsed = parse(t)
    if (parsed.actions.length && !parsed.unknown.length) return parsed.actions
    let ctx: string | undefined
    if (this.o.plan) {
      try { ctx = summarize(await this.o.bridge.screen()) } catch { /* planning still works without it */ }
    }
    const planned = this.o.plan ? await this.o.plan(t, ctx).catch(() => null) : null
    if (planned?.length) return planned
    if (parsed.actions.length) {
      this.note('warn', `I could not read: ${parsed.unknown.join('; ')}. I will do the rest.`)
      return parsed.actions
    }
    this.note('warn', 'I could not turn that into steps. Try short steps like: open notepad, then type "hello".')
    return []
  }

  /** A new instruction. While a task runs, stop-words halt it and anything else is queued behind the current step as a correction. */
  async say(text: string): Promise<void> {
    const t = text.trim()
    if (!t) return
    if (this.running && isStopWord(t) && !/\bdon'?t\b/i.test(t)) return this.stop('You asked me to stop.')
    const actions = await this.understand(t)
    if (!actions.length) return
    if (this.running && /\b(instead|actually|change|rather)\b/i.test(t)) this.queue = []
    this.queue.push(...actions)
    this.note('info', `Plan: ${actions.map(describe).join(', ')}`)
    if (!this.running) void this.run()
  }

  /** Ghost run: shows every step on screen and in the log without touching anything. */
  async preview(text: string): Promise<void> {
    if (this.running) return
    const actions = await this.understand(text.trim())
    this.stopped = false
    this.running = true
    this.set('running')
    this.note('info', 'Preview only. Nothing will be clicked or typed.')
    try {
      for (const a of actions) {
        if (this.stopped) break
        const screen = await this.o.bridge.screen()
        const v = this.verdictFor(a, screen)
        this.note(v.risk === 'safe' ? 'info' : v.risk === 'confirm' ? 'confirm' : 'blocked',
          `Would ${describe(a)}${v.risk === 'safe' ? '' : `. ${v.reason}`}`)
        if (a.kind === 'click' || a.kind === 'annotate') {
          const pos = await this.locate(a)
          if (pos) { await this.o.bridge.annotate(pos.x, pos.y, describe(a)); await sleep(this.o.pace?.() ?? 700) }
        }
      }
    } finally {
      this.running = false
      await this.o.bridge.clearAnnotations().catch(() => {})
      this.set(this.stopped ? 'stopped' : 'done')
    }
  }

  /**
   * Teach mode: points at each control in turn and waits for the person to do it themselves.
   * `next` resolves true when they are ready for the following step, false to end the lesson.
   */
  async teach(text: string, next: (step: string, n: number, total: number) => Promise<boolean>): Promise<void> {
    if (this.running) return
    const actions = (await this.understand(text.trim())).filter((a) => a.kind !== 'wait')
    this.stopped = false
    this.running = true
    this.set('running')
    try {
      let n = 0
      for (const a of actions) {
        if (this.stopped) break
        n++
        if (a.kind === 'click' || a.kind === 'annotate') {
          const pos = await this.locate(a)
          if (pos) await this.o.bridge.annotate(pos.x, pos.y, `${n}. ${describe(a)}`)
        }
        this.note('info', `Step ${n} of ${actions.length}: ${describe(a)}`)
        if (!(await next(describe(a), n, actions.length))) break
        await this.o.bridge.clearAnnotations().catch(() => {})
      }
    } finally {
      this.running = false
      await this.o.bridge.clearAnnotations().catch(() => {})
      this.set(this.stopped ? 'stopped' : 'done')
    }
  }

  private verdictFor(a: Action, screen: ScreenInfo): Verdict {
    let verdict: Verdict = assess(a, screen)
    const level = trustFor(screen.process, this.o.trust?.() ?? {})
    const acts = a.kind !== 'say' && a.kind !== 'wait' && a.kind !== 'annotate'
    if (acts && level === 'hands-off') return { risk: 'blocked', reason: `${screen.process || 'This program'} is set to hands-off, so I will not touch it.` }
    if (verdict.risk !== 'blocked') {
      const custom = checkRules(this.o.rules(), a)
      if (custom && (custom.risk === 'blocked' || verdict.risk === 'safe')) verdict = custom
    }
    if (acts && level === 'ask' && verdict.risk === 'safe') verdict = { risk: 'confirm', reason: `${screen.process} is set to ask first.` }
    return verdict
  }

  /** Hard stop. Always wins: clears the queue, rejects any open question, removes annotations. */
  stop(reason = 'Stopped.') {
    this.stopped = true
    this.queue = []
    this.pendingConfirm?.(false)
    this.pendingConfirm = null
    this.note('warn', reason)
    void this.o.bridge.clearAnnotations().catch(() => {})
    if (!this.running) this.set('stopped')
  }

  pause() { this.paused = true; if (this.running) this.set('paused') }
  resume() { this.paused = false; if (this.running) this.set('running') }

  private async run() {
    this.running = true
    this.stopped = false
    this.set('running')
    let steps = 0
    const max = this.o.maxSteps ?? 200
    try {
      await this.o.bridge.markOwnInput()
      while (this.queue.length && !this.stopped) {
        if (++steps > max) { this.note('warn', 'Step limit reached. Say continue if you want more.'); this.queue = []; break }
        while (this.paused && !this.stopped) await sleep(50)
        if (this.stopped) break
        if (await this.o.bridge.userTookOver()) {
          this.paused = true
          this.set('paused')
          this.note('warn', 'You moved the mouse or typed, so I paused. Resume when you are ready.')
          while (this.paused && !this.stopped) await sleep(50)
          if (this.stopped) break
          await this.o.bridge.markOwnInput()
          this.set('running')
        }
        const a = this.queue.shift()!
        await this.step(a)
        if (a.kind !== 'wait') await sleep(this.o.pace?.() ?? 250)
      }
    } catch (e) {
      this.note('warn', `Something went wrong: ${e instanceof Error ? e.message : String(e)}`)
      this.running = false
      this.set('failed')
      return
    }
    this.running = false
    this.set(this.stopped ? 'stopped' : 'done')
    await this.o.bridge.clearAnnotations().catch(() => {})
  }

  private async step(a: Action) {
    const b = this.o.bridge
    const screen = await b.screen()
    const verdict = this.verdictFor(a, screen)
    if (verdict.risk === 'blocked') {
      this.note('blocked', `Skipped: ${describe(a)}. ${verdict.reason}`)
      this.queue = []
      this.stopped = true
      return
    }
    if (verdict.risk === 'confirm') {
      this.set('waiting')
      this.note('confirm', `${verdict.reason} Waiting for your OK to ${describe(a)}.`)
      const ok = await new Promise<boolean>((res) => {
        this.pendingConfirm = res
        void this.o.confirm(`${verdict.reason}\nAllow: ${describe(a)}?`, a).then(res)
      })
      this.pendingConfirm = null
      if (this.stopped) return
      this.set('running')
      if (!ok) { this.note('info', `Skipped ${describe(a)}.`); return }
      await b.markOwnInput()
    }
    this.note('action', describe(a))
    switch (a.kind) {
      case 'open': await b.openApp(a.app); await sleep(this.o.pace ? 0 : 600); break
      case 'click': {
        const pos = await this.locate(a)
        if (!pos) { this.note('warn', `I could not find "${a.target.name}" on screen.`); return }
        await b.annotate(pos.x, pos.y, a.target.name ?? '')
        await b.click(pos.x, pos.y, a.button ?? 'left', !!a.double)
        break
      }
      case 'type': await b.typeText(a.text); break
      case 'key': await b.press(a.combo); break
      case 'scroll': await b.scroll(a.dy); break
      case 'wait': await sleep(a.ms); break
      case 'annotate': {
        const pos = await this.locate(a)
        if (pos) await b.annotate(pos.x, pos.y, a.label)
        else this.note('warn', `I could not find "${a.target.name}" on screen.`)
        break
      }
      case 'say': this.note('info', a.text); break
    }
    await b.markOwnInput()
  }

  private async locate(a: Extract<Action, { kind: 'click' | 'annotate' }>): Promise<{ x: number; y: number } | null> {
    const t = a.target
    if (t.x !== undefined && t.y !== undefined) return { x: t.x, y: t.y }
    const want = (t.name ?? '').toLowerCase()
    if (!want) return null
    const found = findControl((await this.o.bridge.screen()).controls, want)
    if (found) return centre(found)
    const read = await this.o.bridge.ocr().catch(() => [] as Control[])
    const viaOcr = findControl(read, want)
    return viaOcr ? centre(viaOcr) : null
  }
}

function centre(c: Control) { return { x: Math.round(c.x + c.w / 2), y: Math.round(c.y + c.h / 2) } }

/** Best loose match for a spoken name: exact, then prefix, then contains. Smaller controls win ties. */
export function findControl(controls: Control[], want: string): Control | null {
  const score = (n: string) => {
    const s = n.toLowerCase()
    if (s === want) return 3
    if (s.startsWith(want)) return 2
    if (s.includes(want)) return 1
    return 0
  }
  let best: Control | null = null
  let bs = 0
  for (const c of controls) {
    const sc = score(c.name)
    if (sc > bs || (sc === bs && sc > 0 && best && c.w * c.h < best.w * best.h)) { best = c; bs = sc }
  }
  return best
}

/** A short text picture of the window, handed to the local model so it can plan against what is really there. */
export function summarize(s: ScreenInfo): string {
  const names = [...new Set(s.controls.map((c) => c.name.trim()).filter((n) => n && n.length < 60))].slice(0, 60)
  return `Window: ${s.windowTitle} (${s.process})\nControls: ${names.join(' | ')}`
}
