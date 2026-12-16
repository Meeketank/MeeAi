import { direct, findApp, spokenNames } from './apps'
import { screenFallback } from './general'
import type { Action, Bridge, Control, LogEntry, ScreenInfo, SessionState, Verdict } from './types'
import { assess, describe } from './safety'
import { checkRules, type Rule } from './rules'
import { isStopWord, parse, REDIRECT } from './parser'
import { spellFix } from './spell'
import { trustFor, type TrustMap } from './trust'
import { diff, fingerprint, settle, troubleAfter, SETTLE_DEFAULT, type SettleOptions } from './perception'
import { locate, nameScore } from './locate'
import { bonus, remember, type AppMemory } from './memory'
import { redact } from './redact'

/** Timing of one step, measured on the real machine. Phases: read the screen, find, act, wait to settle. */
export interface StepMetric { kind: Action['kind']; readMs: number; findMs: number; actMs: number; settleMs: number; outcome: Outcome }
export type Outcome = 'verified' | 'unverified' | 'failed' | 'skipped' | 'refused'

export interface SessionOptions {
  bridge: Bridge
  rules: () => Rule[]
  /** Ask the person. Resolves true to go ahead. Must also resolve false when the session is stopped. */
  confirm: (question: string, action: Action) => Promise<boolean>
  /** Ask the person to pick one of several look-alike controls. Resolves the index, or -1 for none. */
  choose?: (question: string, options: string[]) => Promise<number>
  /** Optional local planner for sentences the offline reader cannot parse. */
  plan?: (text: string, screen?: string) => Promise<Action[] | null>
  /** Per-program trust levels. Hands-off programs are never touched; Ask programs confirm every step. */
  trust?: () => TrustMap
  /** What worked before in each program. Read and written by the session. */
  memory?: { get: () => AppMemory; set: (m: AppMemory) => void }
  /** Milliseconds of pause between actions so the person can follow and interrupt. */
  pace?: () => number
  /** Reads text aloud ("read this"). */
  speak?: (text: string) => void
  /** The built-in AI writes text for "write a letter to ...". Null when it is not available. */
  compose?: (prompt: string) => Promise<string | null>
  /** Short spoken and shown status while working: "Opening Word", "One moment, it's loading". */
  narrate?: (text: string) => void
  settle?: SettleOptions
  /** Finds something by looking at the screen (icons, pictures) when it has no name. Screen pixels. */
  see?: (want: string) => Promise<{ x: number; y: number } | null>
  onState?: (s: SessionState) => void
  onLog?: (e: LogEntry) => void
  onMetric?: (m: StepMetric) => void
  maxSteps?: number
  /** Retries across the whole task before it stops and hands back to the person. */
  retryBudget?: number
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const now = () => performance.now()
const TARGETED = (a: Action): a is Extract<Action, { kind: 'click' | 'annotate' }> => a.kind === 'click' || a.kind === 'annotate'

export class Session {
  state: SessionState = 'idle'
  log: LogEntry[] = []
  metrics: StepMetric[] = []
  private queue: Action[] = []
  private stopped = false
  private paused = false
  private rethinking = false
  private running = false
  private pendingConfirm: ((ok: boolean) => void) | null = null
  private retries = 0
  private marks = new Map<number, Control>()

  constructor(private o: SessionOptions) {}

  private set(s: SessionState) {
    this.state = s
    this.o.onState?.(s)
  }

  /** A window just came up: its text box may take a moment to accept keys (CI lost "hello f" without this). */
  private fresh = false
  private async readyToType() {
    this.fresh = false
    await settle(this.o.bridge, this.o.settle ?? SETTLE_DEFAULT, () => this.stopped)
    const t0 = now()
    // A text box with the keyboard focus; apps that draw their own text get 3 s and then are typed into anyway.
    const editable = async () => { const s = await this.o.bridge.screen(); return { s, ok: s.controls.some((c) => c.focused && (c.role === 'edit' || c.role === 'document')) } }
    let r = await editable()
    while (!this.stopped && now() - t0 < 3000 && !r.ok) { await sleep(150); r = await editable() }
    // Word, Excel and PowerPoint open on their start screen: make a blank one to type into.
    if (!r.ok && /^(winword|powerpnt|excel)$/i.test(r.s.process)) {
      this.tell('Making a new blank document.')
      await this.o.bridge.press('Ctrl+N')
      const t1 = now()
      while (!this.stopped && now() - t1 < 6000 && !(await editable()).ok) await sleep(200)
    }
    await sleep(150)
  }

  /** Status the person sees in the log and hears: "Opening Word". */
  private tell(text: string) { this.note('info', text); this.o.narrate?.(text) }

  private note(level: LogEntry['level'], text: string) {
    const e = { at: Date.now(), level, text }
    this.log.push(e)
    this.o.onLog?.(e)
  }

  /** Turns a sentence into steps: offline reader first, local model only for what it cannot read. */
  private async understand(t: string): Promise<Action[]> {
    let parsed = parse(t)
    // Not read cleanly: misspelt command words are fixed, and MeeAi says what it understood so you can correct it.
    const list = this.o.bridge.apps ? await this.o.bridge.apps().catch(() => []) : []
    const unclear = (p: typeof parsed) => !p.actions.length || p.unknown.length > 0 || p.actions.some((a) => a.kind === 'open' && !direct(a.app) && list.length > 0 && !findApp(a.app, list).best)
    if (unclear(parsed)) {
      const sf = spellFix(t, list.map((a) => a.name))
      const better = sf.fixes.length ? parse(sf.text) : null
      if (better && !unclear(better)) { this.tell(`I read that as: ${sf.text}`); t = sf.text; parsed = better }
    }
    if (parsed.actions.length && !parsed.unknown.length) return this.checkOpens(parsed.actions, null, t)
    // Not a known command: read it against what is on screen right now.
    const screen = await this.o.bridge.screen().catch(() => null)
    if (screen) parsed = parse(t, screenFallback(screen))
    if (parsed.actions.length && !parsed.unknown.length) return this.checkOpens(parsed.actions, screen, t)
    const ctx = screen ? summarize(screen) : undefined
    if (this.o.plan) this.tell('Let me think about that.')
    const planned = this.o.plan ? await this.o.plan(t, ctx).catch(() => null) : null
    if (planned?.length) return this.checkOpens(planned, screen)
    if (parsed.actions.length) {
      this.note('warn', `I could not read: ${parsed.unknown.join('; ')}. I will do the rest.`)
      return this.checkOpens(parsed.actions, screen, t)
    }
    this.note('warn', 'I could not turn that into steps. Try short steps like: open notepad, then type "hello".')
    return []
  }

  /**
   * "open X" where X is no app on this PC is usually a button or tile on screen ("open blank document"):
   * click it. If it is neither, ask with the closest apps, or say so, instead of guessing a program name.
   */
  private async checkOpens(actions: Action[], screen?: ScreenInfo | null, sentence?: string): Promise<Action[]> {
    const b = this.o.bridge
    if (!b.apps || !actions.some((a) => a.kind === 'open' && !direct(a.app))) return actions
    const out: Action[] = []
    for (const a of actions) {
      if (a.kind !== 'open' || direct(a.app)) { out.push(a); continue }
      let list = await b.apps().catch(() => [])
      if (!findApp(a.app, list).best) list = await b.apps(true).catch(() => list)
      if (findApp(a.app, list).best) { out.push(a); continue }
      screen ??= await b.screen().catch(() => null)
      const onScreen = screen && screenFallback(screen)(`open ${a.app}`)
      if (onScreen?.[0]?.kind === 'click') { out.push(...onScreen); continue }
      // The rules read it wrong: let the built-in AI read the whole sentence (once).
      if (sentence && this.o.plan) {
        this.tell('Let me think about that.')
        const planned = await this.o.plan(sentence, screen ? summarize(screen) : undefined).catch(() => null)
        if (planned?.length && !planned.some((p) => p.kind === 'open' && p.app.toLowerCase() === a.app.toLowerCase())) return this.checkOpens(planned, screen)
      }
      const near = list.map((e) => ({ e, s: nameScore(e.name, a.app) })).filter((x) => x.s >= 0.45).sort((x, y) => y.s - x.s).slice(0, 3)
      if (near.length && this.o.choose) {
        const i = await this.o.choose(`I have no app called "${a.app}". Did you mean one of these?`, near.map((x) => x.e.name))
        if (i >= 0) { out.push({ kind: 'open', app: near[i].e.name }); continue }
      }
      this.note('warn', `I could not find an app or a button called "${a.app}". Say the app's name as it shows in the Start menu, or tell me what to click.`)
      return []
    }
    return out
  }

  /** A new instruction. While a task runs, stop-words halt it and anything else is queued behind the current step as a correction. */
  async say(text: string): Promise<void> {
    const t = text.trim()
    if (!t) return
    const redirect = this.running && REDIRECT.test(t)
    const rest = redirect ? stripFiller(t) : t
    if (this.running && isStopWord(t) && !/\b(instead|only|use|actually)\b/i.test(t) && !(redirect && rest && !isStopWord(rest) && !/\bdon'?t\b/i.test(t))) {
      if (!/\bdon'?t\b/i.test(t) || redirect) return this.stop('You asked me to stop.')
    }
    const correction = this.running && (redirect || /\b(instead|actually|change|rather|only|wait)\b/i.test(t))
    // Nothing more of the old plan runs while the new instruction is being worked out.
    if (correction) this.rethinking = true
    let actions: Action[] = []
    try { actions = await this.understand(correction ? stripFiller(t) : t) }
    finally { this.rethinking = false }
    if (!actions.length) { if (redirect) this.stop('I could not follow the change, so I stopped.'); return }
    if (correction) {
      if (this.stopped) return
      this.queue = []
      this.note('info', 'Changed course: the rest of the old plan is dropped.')
      if (this.paused) this.resume()
    }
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
        if (TARGETED(a)) {
          const found = await this.find(a, screen, false)
          if (found) { await this.o.bridge.annotate(found.x, found.y, describe(a)); await sleep(this.o.pace?.() ?? 700) }
          else this.note('warn', `I do not see "${a.target.name}" right now.`)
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
        if (TARGETED(a)) {
          const found = await this.find(a, await this.o.bridge.screen(), false)
          if (found) await this.o.bridge.annotate(found.x, found.y, `${n}. ${describe(a)}`)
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
    const acts = !['say', 'wait', 'annotate', 'marks', 'switch'].includes(a.kind)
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

  private async holdForPerson(reason: string) {
    this.paused = true
    this.set('paused')
    this.note('warn', reason)
    while (this.paused && !this.stopped) await sleep(50)
    if (this.stopped) return
    await this.o.bridge.markOwnInput()
    this.set('running')
  }

  private async run() {
    this.running = true
    this.stopped = false
    this.retries = 0
    this.set('running')
    let steps = 0
    const max = this.o.maxSteps ?? 200
    try {
      await this.o.bridge.markOwnInput()
      while ((this.queue.length || this.rethinking) && !this.stopped) {
        if (++steps > max) { this.note('warn', 'Step limit reached. Say continue if you want more.'); this.queue = []; break }
        while ((this.paused || this.rethinking) && !this.stopped) await sleep(50)
        if (this.stopped) break
        if (!this.queue.length) continue
        if (await this.o.bridge.userTookOver()) {
          await this.holdForPerson('You moved the mouse or typed, so I paused. Resume when you are ready.')
          if (this.stopped) break
        }
        // A stop can land while we were checking the mouse, emptying the queue.
        const a = this.queue.shift()
        if (!a || this.stopped) continue
        await this.step(a)
        if (a.kind !== 'wait' && this.queue.length) await sleep(this.o.pace?.() ?? 250)
      }
    } catch (e) {
      this.note('warn', `Something went wrong: ${e instanceof Error ? e.message : String(e)}`)
      this.running = false
      this.set('failed')
      return
    }
    this.running = false
    if (!this.stopped) this.summary()
    this.set(this.stopped ? 'stopped' : 'done')
    await this.o.bridge.clearAnnotations().catch(() => {})
  }

  /** Honest end-of-task line: what was checked on screen and what could not be confirmed. */
  private summary() {
    const c = (o: Outcome) => this.metrics.filter((m) => m.outcome === o).length
    const v = c('verified'), u = c('unverified'), f = c('failed')
    if (!v && !u && !f) return
    this.note(f ? 'warn' : 'info', `Finished. ${v} step${v === 1 ? '' : 's'} checked on screen${u ? `, ${u} could not be confirmed` : ''}${f ? `, ${f} failed` : ''}.`)
  }

  private metric(m: StepMetric) {
    this.metrics.push(m)
    this.o.onMetric?.(m)
  }

  /** Finds the control for a step. Uses the numbered marks, then UI Automation, then OCR, and asks when unsure. */
  private async find(a: Extract<Action, { kind: 'click' | 'annotate' }>, screen: ScreenInfo, ask = true): Promise<{ x: number; y: number; control?: Control } | null> {
    const t = a.target
    if (t.mark !== undefined) {
      const c = this.marks.get(t.mark)
      return c ? { ...centre(c), control: c } : null
    }
    if (t.x !== undefined && t.y !== undefined) return { x: t.x, y: t.y }
    const want = t.name ?? ''
    if (!want) return null
    const learned = this.o.memory ? bonus(this.o.memory.get(), screen.process, want) : () => 0
    let res = locate(screen.controls, want, a.kind, learned, t.role)
    if (!res.best) {
      const read = await this.o.bridge.ocr().catch(() => [] as Control[])
      res = locate(read, want, a.kind, undefined, t.role)
    }
    if (!res.best) return null
    if (ask && res.ambiguous.length > 1 && this.o.choose) {
      const opts = res.ambiguous.map((c, i) => `${i + 1}. ${c.control.name} (${c.control.role}, ${where(c.control)})`)
      await this.o.bridge.marks(res.ambiguous.map((c, i) => ({ ...centre(c.control), label: String(i + 1) })))
      this.set('waiting')
      const pick = await this.o.choose(`I see ${res.ambiguous.length} controls that could be "${want}". Which one?`, opts)
      await this.o.bridge.clearAnnotations().catch(() => {})
      this.set('running')
      if (pick < 0 || this.stopped) return null
      const chosen = res.ambiguous[pick].control
      // The person's choice is remembered so the same question is not asked again in this program.
      if (this.o.memory) this.o.memory.set(remember(this.o.memory.get(), screen.process, want, chosen, true))
      return { ...centre(chosen), control: chosen }
    }
    if (res.confidence < 0.55) this.note('warn', `Best guess for "${want}" is "${res.best.name}" (${Math.round(res.confidence * 100)}% sure).`)
    return { ...centre(res.best), control: res.best }
  }

  /** Opens any app the person has: looked up in the Start menu and on the desktop by name. */
  private async openIn(browser: string, url: string) {
    this.tell(`Opening ${url.replace(/^https?:\/\/(www\.)?/, '').split(/[/?]/)[0]} in ${browser}`)
    await this.o.bridge.openIn!(browser, url)
    await this.bringUp(spokenNames(browser))
  }

  private async open(app: string) {
    const b = this.o.bridge
    // A plan that "opens MeeAi" is a misread: MeeAi is already here.
    if (/^mee\s*ai(?:\.exe)?$/i.test(app.trim())) { this.note('info', 'MeeAi is already open.'); return }
    this.tell(`Opening ${app}`)
    if (direct(app) || !b.apps || !b.launch) return b.openApp(app)
    let found = findApp(app, await b.apps())
    // Installed since the list was read: look again once.
    if (!found.best) found = findApp(app, await b.apps(true))
    const { best, ambiguous } = found
    let pick = best
    if (ambiguous.length > 1 && this.o.choose) {
      const i = await this.o.choose(`Which app did you mean by "${app}"?`, ambiguous.map((x) => x.name))
      pick = ambiguous[i] ?? best
    }
    if (!pick) { await b.openApp(app); return this.bringUp(spokenNames(app)) }
    this.note('info', `Starting ${pick.name}${pick.from === 'desktop' ? ' from the desktop' : ''}.`)
    await b.launch(pick.target)
    await this.bringUp([pick.name, ...spokenNames(app)])
  }

  /** Big apps take seconds to show a window and Windows may open it behind others: wait for it, then bring it to the front. */
  private async bringUp(names: string[]) {
    const want = names.map((n) => n.toLowerCase()).filter((n) => n.length > 1)
    const t0 = now()
    let told = false
    while (!this.stopped && now() - t0 < 25000) {
      if (!told && now() - t0 > 3000) { told = true; this.tell("One moment, it's loading.") }
      const w = (await this.o.bridge.windows().catch(() => [])).find((x) => want.some((n) => x.process.toLowerCase().includes(n) || x.title.toLowerCase().includes(n)))
      if (w) { await this.o.bridge.focus(w.title).catch(() => {}); return }
      await sleep(400)
    }
  }

  private async step(a: Action) {
    const b = this.o.bridge
    if (a.kind === 'write') {
      this.tell('Writing it.')
      const text = await this.o.compose?.(a.prompt).catch(() => null)
      if (!text) {
        this.note('warn', 'The built-in AI is not ready yet, so I cannot write that. It finishes setting up on Home.')
        this.queue = []
        return this.metric({ kind: 'write', readMs: 0, findMs: 0, actMs: 0, settleMs: 0, outcome: 'failed' })
      }
      a = { kind: 'type', text }
      this.fresh = true
    }
    const t0 = now()
    let screen = await b.screen()
    const readMs = now() - t0
    let verdict = this.verdictFor(a, screen)
    const m: StepMetric = { kind: a.kind, readMs, findMs: 0, actMs: 0, settleMs: 0, outcome: 'skipped' }

    if (verdict.risk === 'blocked') {
      this.note('blocked', `Skipped: ${describe(a)}. ${verdict.reason}`)
      this.queue = []
      this.stopped = true
      return this.metric({ ...m, outcome: 'refused' })
    }

    // Find before asking, so the question names the exact control that will be used.
    let target: { x: number; y: number; control?: Control } | null = null
    let looked = ''
    if (a.kind === 'click') {
      const f0 = now()
      target = await this.find(a, screen)
      // Not there yet: the screen may still be loading, or the control may be below the fold.
      if (!target) this.tell('Let me check the screen.')
      for (let tries = 0; !target && tries < 2 && this.retries < (this.o.retryBudget ?? 6) && !this.stopped; tries++) {
        this.retries++
        const s = await settle(b, this.o.settle ?? SETTLE_DEFAULT, () => this.stopped)
        screen = s.screen
        target = await this.find(a, screen)
        if (!target && tries === 1) { await b.scroll(3); screen = (await settle(b, this.o.settle ?? SETTLE_DEFAULT, () => this.stopped)).screen; target = await this.find(a, screen) }
      }
      // Nothing has that name: look at the picture, once.
      if (!target && a.target.name && this.o.see && !this.stopped) {
        target = await this.o.see(a.target.name).catch(() => null)
        if (target) {
          await b.annotate(target.x, target.y, a.target.name)
          // A model's guess is never clicked without the person's OK.
          if (verdict.risk === 'safe') verdict = { risk: 'confirm', reason: `I found "${a.target.name}" by looking, so check the marked spot.` }
          looked = screen.windowTitle
        }
      }
      m.findMs = now() - f0
      // Judge the control that will really be clicked, not the words used to ask for it ("click 2").
      if (target?.control && target.control.name !== a.target.name) {
        const real = this.verdictFor({ ...a, target: { ...a.target, name: target.control.name } }, screen)
        const rank = { safe: 0, confirm: 1, blocked: 2 }
        if (rank[real.risk] > rank[verdict.risk]) verdict = real
        if (verdict.risk === 'blocked') {
          this.note('blocked', `Skipped: ${describe(a)} ("${target.control.name}"). ${verdict.reason}`)
          this.queue = []
          this.stopped = true
          return this.metric({ ...m, outcome: 'refused' })
        }
      }
      if (!target) {
        this.note('warn', `I could not find "${a.target.name ?? a.target.mark}" on screen. Say "show numbers" and pick one, or point me to it.`)
        this.queue = []
        return this.metric({ ...m, outcome: 'failed' })
      }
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
      if (!ok) { this.note('info', `Skipped ${describe(a)}.`); return this.metric(m) }
      // The question brought MeeAi to the front: put the app back before clicking a spot on it.
      if (looked) await b.focus(looked).catch(() => {})
      await b.markOwnInput()
      screen = await b.screen()
    }

    const a0 = now()
    switch (a.kind) {
      case 'open': await (a.in && b.openIn ? this.openIn(a.in, a.app) : this.open(a.app)); this.fresh = true; break
      case 'click':
        await b.annotate(target!.x, target!.y, a.target.name ?? '')
        await b.click(target!.x, target!.y, a.button ?? 'left', !!a.double)
        break
      case 'drag': {
        const from = await this.find({ kind: 'click', target: a.from }, screen)
        const to = await this.find({ kind: 'click', target: a.to }, screen)
        if (!from || !to) {
          this.note('warn', `I could not find "${!from ? a.from.name : a.to.name}" on screen.`)
          this.queue = []
          return this.metric({ ...m, outcome: 'failed' })
        }
        await b.drag(from.x, from.y, to.x, to.y)
        break
      }
      case 'type': if (this.fresh) await this.readyToType(); await b.typeText(a.text); break
      case 'key': for (let i = 0; i < Math.min(a.times ?? 1, 50); i++) await b.press(a.combo); break
      case 'scroll': await b.scroll(a.dy); break
      case 'wait': await sleep(a.ms); break
      case 'switch': {
        this.fresh = true
        try { await b.focus(a.app) } catch (e) {
          // Not open yet ("split screen word and chrome" with Word closed): start it.
          if (b.apps && findApp(a.app, await b.apps().catch(() => [])).best) { await this.open(a.app); break }
          this.note('warn', e instanceof Error ? e.message : String(e))
          this.queue = []
          return this.metric({ ...m, outcome: 'failed' })
        }
        break
      }
      case 'annotate': {
        let pos = await this.find(a, screen, !a.seek)
        // "scroll until you see X": keep scrolling while the page still moves.
        for (let i = 0; a.seek && !pos && i < 15 && !this.stopped; i++) {
          const before = fingerprint(screen)
          await b.scroll(4)
          screen = (await settle(b, this.o.settle ?? SETTLE_DEFAULT, () => this.stopped)).screen
          pos = await this.find(a, screen, false)
          if (!pos && fingerprint(screen) === before) break
        }
        if (!pos && a.target.name && this.o.see && !this.stopped) pos = await this.o.see(a.target.name).catch(() => null)
        if (pos) await b.annotate(pos.x, pos.y, a.label)
        else this.note('warn', `I could not find "${a.target.name}" on screen.`)
        return this.metric(m)
      }
      case 'marks': {
        if (!a.show) { this.marks.clear(); await b.clearAnnotations(); return this.metric(m) }
        const list = actionable(screen.controls)
        this.marks = new Map(list.map((c, i) => [i + 1, c]))
        await b.marks(list.map((c, i) => ({ ...centre(c), label: String(i + 1) })))
        this.note('info', `Numbered ${list.length} controls. Say "click" and a number.`)
        return this.metric(m)
      }
      case 'say': this.note('info', a.text); this.o.speak?.(a.text); return this.metric(m)
      case 'read': {
        this.tell('Let me read it.')
        let text = readable(screen)
        if (text.length < 40) { try { text = readable({ ...screen, controls: await b.ocr() }) || text } catch { /* no OCR language installed */ } }
        if (!text) { this.note('warn', 'I found no text to read in this window.'); return this.metric(m) }
        this.note('info', text.length > 3000 ? text.slice(0, 3000) + '...' : text)
        this.o.speak?.(text.slice(0, 1500))
        return this.metric({ ...m, outcome: 'verified' })
      }
    }
    m.actMs = now() - a0
    await b.markOwnInput()
    if (a.kind === 'wait' || a.kind === 'scroll') { this.note('action', describe(a)); return this.metric({ ...m, outcome: 'unverified' }) }

    // Look, do not assume: wait for the screen to settle, then check what really changed.
    const s0 = now()
    const settled = await settle(b, a.kind === 'open' ? { ...(this.o.settle ?? SETTLE_DEFAULT), timeoutMs: (this.o.settle ?? SETTLE_DEFAULT).timeoutMs * 2 } : this.o.settle ?? SETTLE_DEFAULT, () => this.stopped)
    m.settleMs = now() - s0
    await b.markOwnInput()
    const d = diff(screen, settled.screen)
    const trouble = troubleAfter(d, settled.screen)
    const outcome = check(a, screen, settled.screen, d, target?.control)

    if (target?.control && a.kind === 'click' && this.o.memory)
      this.o.memory.set(remember(this.o.memory.get(), screen.process, a.target.name ?? '', target.control, outcome.ok !== false))

    if (trouble) {
      this.note('warn', `After ${describe(a)} the screen shows: "${trouble}". I paused so you can look. Resume to carry on or Stop.`)
      this.metric({ ...m, outcome: 'failed' })
      return this.holdForPerson('Waiting for you after an unexpected message.')
    }
    if (settled.timedOut && settled.busy) this.note('warn', `${describe(a)}: the app is still busy after ${Math.round(settled.ms / 1000)} s. I will continue, but check the result.`)
    if (outcome.ok === true) { this.note('verified', `${describe(a)}. Checked: ${outcome.evidence}`); return this.metric({ ...m, outcome: 'verified' }) }
    if (outcome.ok === false) {
      this.note('warn', `${describe(a)} did not work: ${outcome.evidence}. I stopped here instead of guessing.`)
      this.queue = []
      return this.metric({ ...m, outcome: 'failed' })
    }
    this.note('unverified', `${describe(a)}. Not confirmed: ${outcome.evidence}`)
    this.metric({ ...m, outcome: 'unverified' })
  }
}

const PROSE = new Set(['text', 'document', 'edit', 'listitem', 'heading', 'ocr', 'dataitem', 'treeitem', 'header', 'hyperlink', 'link'])

/** The words of a window in reading order (top to bottom, left to right), without buttons and chrome. */
export function readable(s: ScreenInfo): string {
  const seen = new Set<string>()
  return s.controls
    .filter((c) => PROSE.has(c.role) && !c.password)
    .sort((a, b) => (Math.abs(a.y - b.y) < 8 ? a.x - b.x : a.y - b.y))
    .map((c) => (c.role === 'edit' || c.role === 'document' ? c.value || c.name : c.name).trim())
    .filter((t) => t && !seen.has(t) && seen.add(t))
    .join('\n')
}

/** Compares before and after to decide whether a step did what it was meant to. Never repeats an action itself. */
export function check(a: Action, before: ScreenInfo, after: ScreenInfo, d: ReturnType<typeof diff>, clicked?: Control): { ok: boolean | null; evidence: string } {
  switch (a.kind) {
    case 'open': {
      if (/^https?:/i.test(a.app)) {
        const browser = /msedge|chrome|firefox|brave|opera/.test(after.process.toLowerCase())
        if (browser && (d.titleChanged || d.processChanged)) return { ok: true, evidence: `the browser shows "${after.windowTitle}".` }
        return browser ? { ok: null, evidence: 'the browser is in front but its title did not change yet.' } : { ok: false, evidence: 'no browser came to the front' }
      }
      if (/^[a-z][a-z-]+:/i.test(a.app)) return d.processChanged || d.titleChanged ? { ok: true, evidence: `"${after.windowTitle || after.process}" opened.` } : { ok: null, evidence: 'Windows was asked to open it; no new window yet.' }
      const app = a.app.toLowerCase().replace(/:$/, '')
      if (after.process.toLowerCase().includes(app) || after.windowTitle.toLowerCase().includes(app)) return { ok: true, evidence: `"${after.windowTitle || after.process}" is in front.` }
      if (d.processChanged || d.titleChanged) return { ok: null, evidence: `a new window is in front ("${after.windowTitle}"), but its name does not match ${a.app}.` }
      return { ok: false, evidence: `nothing new came to the front` }
    }
    case 'switch':
      return d.processChanged || d.titleChanged || after.windowTitle.toLowerCase().includes(a.app.toLowerCase()) || after.process === a.app.toLowerCase()
        ? { ok: true, evidence: `"${after.windowTitle}" is in front.` }
        : { ok: false, evidence: 'the window did not come to the front' }
    case 'type': {
      const f = after.controls.find((c) => c.focused && typeof c.value === 'string')
      if (f && typeof f.value === 'string') {
        if (f.value.includes(a.text)) return { ok: true, evidence: `the field${f.name ? ` "${f.name}"` : ''} now contains the text.` }
        const was = before.controls.find((c) => c.focused && c.value !== undefined)?.value ?? ''
        if (f.value === was) return d.any ? { ok: null, evidence: 'the screen changed; this field shows its new text once it is confirmed (Excel cells do this).' } : { ok: false, evidence: 'the focused field did not change' }
        return f.value === was ? { ok: false, evidence: 'the focused field did not change' } : { ok: null, evidence: `the field changed, but it shows "${f.value.slice(-80)}" (autocomplete or formatting?)` }
      }
      return d.any ? { ok: null, evidence: 'the screen changed, but this field does not expose its text.' } : { ok: null, evidence: 'this field does not expose its text, and nothing visible changed.' }
    }
    case 'click': {
      if (!d.any) return { ok: null, evidence: `no visible change after clicking "${clicked?.name ?? ''}".` }
      const what = d.titleChanged ? `the window is now "${after.windowTitle}"` : d.appeared.length ? `${d.appeared.length} new control${d.appeared.length === 1 ? '' : 's'} appeared (${d.appeared.slice(0, 2).map((c) => c.name).join(', ')})` : d.disappeared.length ? `${d.disappeared.length} control${d.disappeared.length === 1 ? '' : 's'} closed` : 'the focus or state changed'
      return { ok: true, evidence: `${what}.` }
    }
    case 'drag':
      return d.any ? { ok: true, evidence: 'the screen changed after the drop.' } : { ok: null, evidence: 'no visible change after the drop.' }
    case 'key':
      // Sound and media keys act on Windows itself, not on the window: nothing on screen to check.
      if (/^(Volume|PlayPause|NextTrack|PrevTrack)/.test(a.combo)) return { ok: true, evidence: 'Windows took the key.' }
      return d.any ? { ok: true, evidence: 'the screen responded.' } : { ok: null, evidence: 'no visible change.' }
    default:
      return { ok: null, evidence: '' }
  }
}

/** "Wait, actually only click Steel instead" becomes "click Steel". */
export function stripFiller(t: string): string {
  let s = t.trim()
  for (let i = 0; i < 4; i++) s = s.replace(/^(wait|no|actually|stop|only|just|please|ok|okay|hold on|sorry)\b[,.!]?\s*/i, '')
  return s.replace(/[,]?\s+(instead|please|only)[.!]?$/i, '').trim()
}

function centre(c: Control) { return { x: Math.round(c.x + c.w / 2), y: Math.round(c.y + c.h / 2) } }
function where(c: Control) { return `${c.y < 300 ? 'top' : c.y > 700 ? 'bottom' : 'middle'} ${c.x < 500 ? 'left' : c.x > 1100 ? 'right' : 'centre'}` }

const ACTIONABLE = new Set(['button', 'menuitem', 'link', 'tabitem', 'listitem', 'checkbox', 'radio', 'treeitem', 'combobox', 'edit'])
/** Controls worth numbering: actionable, enabled, at least 6 px, not stacked on top of each other. */
export function actionable(cs: Control[]): Control[] {
  const out: Control[] = []
  for (const c of cs) {
    if (!ACTIONABLE.has(c.role) || c.enabled === false || c.w < 6 || c.h < 6 || c.password) continue
    if (out.some((o) => Math.abs(o.x - c.x) < 6 && Math.abs(o.y - c.y) < 6)) continue
    out.push(c)
    if (out.length >= 99) break
  }
  return out
}

/** Best loose match for a spoken name, kept for callers that need one answer without asking. */
export function findControl(controls: Control[], want: string): Control | null {
  return locate(controls, want, 'click').best
}

/** A short text picture of the window, handed to the local model so it can plan against what is really there. Secrets are removed first. */
export function summarize(s: ScreenInfo): string {
  const names = [...new Set(s.controls.map((c) => c.name.trim()).filter((n) => n && n.length < 60))].slice(0, 60)
  return redact(`Window: ${s.windowTitle} (${s.process})\nControls: ${names.join(' | ')}`)
}
