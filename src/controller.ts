import { Session, type StepMetric } from './core/session'
import { ClauseCommitter } from './core/stream'
import { parseRules, notes } from './core/rules'
import { localPlanner } from './core/llm'
import { findByName, fill, markUsed } from './core/playbooks'
import { isStopWord } from './core/parser'
import { VoiceListener, speak } from './core/voice'
import type { LogEntry, SessionState } from './core/types'
import { bridge, bus, cmd, inTauri } from './native'
import { invoke } from '@tauri-apps/api/core'
import { effectiveTrust, settings, update } from './store'

export type Mode = 'do' | 'preview' | 'teach'
const DICTATE_ON = /^(?:start|begin|turn on)\s+(?:dictation|dictating|typing what i say)$|^dictation mode$|^(?:likhna|bolkar likhna)\s+shuru\s+karo$|^लिखना शुरू करो$/i
const DICTATE_OFF = /^(?:stop|end|turn off)\s+(?:dictation|dictating)$|^(?:likhna|dictation)\s+band\s+karo$|^लिखना बंद करो$/i
export interface Ask { id: number; question: string }
export interface Lesson { step: string; n: number; total: number }
export interface Choice { question: string; options: string[] }

type Fn = () => void
const subs = new Set<Fn>()
export const onChange = (f: Fn) => (subs.add(f), () => subs.delete(f))
const changed = () => subs.forEach((f) => f())

export const view = {
  state: 'idle' as SessionState,
  task: '',
  log: [] as LogEntry[],
  ask: null as Ask | null,
  lesson: null as Lesson | null,
  choice: null as Choice | null,
  metrics: [] as StepMetric[],
  heard: '',
  holding: false,
  dictating: false,
  listening: false,
  level: 0,
  voiceError: '',
  lastReceipt: '',
}

let session: Session | null = null
let askId = 0
let askResolve: ((ok: boolean) => void) | null = null
let lessonResolve: ((ok: boolean) => void) | null = null
let choiceResolve: ((i: number) => void) | null = null
const busy = () => !!session && ['running', 'waiting', 'paused'].includes(session.state)

function publish() {
  void bus.emit('meeai://state', { state: view.state, task: view.task, last: view.log.at(-1)?.text ?? '', ask: view.ask, listening: view.listening, holding: view.holding, heard: view.heard })
  syncAura()
  changed()
}

// The aura and captions: colour by what MeeAi is doing, only shown while it is listening or working.
let auraMode = 'off'
function syncAura() {
  const busyNow = ['running', 'waiting', 'paused'].includes(view.state)
  const mode = !settings().aura ? 'off' : view.state === 'waiting' ? 'asking' : busyNow ? 'acting' : view.holding || view.listening ? 'listening' : 'off'
  if (mode === auraMode || !inTauri()) { auraMode = mode; return }
  auraMode = mode
  void invoke('aura', { on: mode !== 'off', mode })
}
function caption(text: string, kind: 'you' | 'me') {
  if (settings().aura && settings().captions) void bus.emit('caption', { text, kind })
}

let lastLevelSent = 0
function level(l: number) {
  view.level = l
  // Animate directly; repainting the page 50 times a second would waste the CPU the agent needs.
  document.querySelectorAll<HTMLElement>('.orb').forEach((o) => o.style.setProperty('--lvl', l.toFixed(2)))
  const now = performance.now()
  if (now - lastLevelSent > 60) { lastLevelSent = now; void bus.emit('aura-level', { level: l }) }
}

function build(): Session {
  return new Session({
    bridge,
    rules: () => parseRules(settings().rules),
    speak: (text) => speak(text),
    trust: effectiveTrust,
    pace: () => settings().pace,
    plan: (t, screen) => localPlanner(settings().llmUrl, () => notes(parseRules(settings().rules)))(t, screen),
    memory: { get: () => settings().memory, set: (m) => update({ memory: m }) },
    choose: (question, options) => new Promise<number>((res) => {
      view.choice = { question, options }
      choiceResolve = res
      publish()
      if (inTauri()) void cmd.showMain()
    }),
    onMetric: (m) => { view.metrics = [...view.metrics, m] },
    confirm: (question) => new Promise<boolean>((res) => {
      view.ask = { id: ++askId, question }
      askResolve = res
      publish()
      if (inTauri()) void cmd.showMain()
    }),
    onState: (s) => {
      view.state = s
      if (['done', 'stopped', 'failed'].includes(s)) finish()
      publish()
    },
    onLog: (e) => {
      view.log = [...view.log, e]
      if (['action', 'verified', 'unverified', 'confirm', 'blocked', 'warn'].includes(e.level)) caption(e.text.split('. ')[0], 'me')
      if (settings().speakReplies && (e.level === 'warn' || e.level === 'blocked' || e.level === 'confirm')) speak(e.text)
      publish()
    },
  })
}

function finish() {
  view.ask = null
  view.lesson = null
  view.choice = null
  if (view.log.length) {
    const item = { id: String(Date.now()), task: view.task, at: Date.now(), log: view.log.slice(-200), metrics: view.metrics.slice(-200) }
    update({ history: [item, ...settings().history].slice(0, 40) })
  }
}

export function answer(ok: boolean) {
  askResolve?.(ok)
  askResolve = null
  view.ask = null
  publish()
}

export function pick(i: number) {
  choiceResolve?.(i)
  choiceResolve = null
  view.choice = null
  publish()
}

export function nextLesson(ok: boolean) {
  lessonResolve?.(ok)
  lessonResolve = null
  if (!ok) view.lesson = null
  publish()
}

export async function run(text: string, mode: Mode = 'do', playbookId?: string) {
  const t = text.trim()
  if (!t) return
  if (DICTATE_ON.test(t)) { view.dictating = true; caption('Dictation on. Everything you say is typed. Say "stop dictation" to end.', 'me'); publish(); return }
  if (DICTATE_OFF.test(t)) { view.dictating = false; caption('Dictation off.', 'me'); publish(); return }
  if (busy()) { await session!.say(t); return }
  const pb = findByName(settings().playbooks, t)
  const sentence = pb ? pb.text : t
  if (pb) update({ playbooks: markUsed(settings().playbooks, pb.id) })
  else if (playbookId) update({ playbooks: markUsed(settings().playbooks, playbookId) })
  session = build()
  view.task = t
  view.log = []
  view.metrics = []
  view.state = 'running'
  publish()
  if (mode === 'preview') await session.preview(sentence)
  else if (mode === 'teach')
    await session.teach(sentence, (step, n, total) => new Promise<boolean>((res) => { view.lesson = { step, n, total }; lessonResolve = res; publish() }))
  else await session.say(sentence)
}

export const runPlaybook = (id: string, values: Record<string, string>, mode: Mode = 'do') => {
  const p = settings().playbooks.find((x) => x.id === id)
  if (p) return run(fill(p.text, values), mode, id)
}

export function stop() {
  session?.stop('Stopped by you.')
  askResolve?.(false)
  lessonResolve?.(false)
  choiceResolve?.(-1)
  askResolve = lessonResolve = null
  choiceResolve = null
  view.choice = null
  view.ask = null
  view.lesson = null
  publish()
}

export const pause = () => { session?.pause(); publish() }
export const resume = () => { session?.resume(); publish() }
export function forget() { view.log = []; view.task = ''; view.lastReceipt = ''; changed() }

let voice: VoiceListener | null = null
const committer = new ClauseCommitter()
export async function setListening(on: boolean) {
  view.voiceError = ''
  if (!on) { voice?.stop(); view.listening = false; view.holding = false; view.level = 0; publish(); return }
  voice = new VoiceListener({
    sttUrl: () => settings().sttUrl,
    language: () => settings().speechLang,
    onLevel: level,
    onError: (m) => { view.voiceError = m; view.listening = false; changed() },
    onText: (text, final) => {
      view.heard = text
      caption(text, 'you')
      if (!final) {
        if (isStopWord(text) && !/\b(only|instead|actually|use)\b/i.test(text)) { stop(); return }
        // Start on the finished parts of the sentence while the person is still talking.
        if (settings().actWhileSpeaking && !view.dictating) for (const clause of committer.push(text)) void run(clause)
        changed()
        return
      }
      // Dictation: speech becomes text in the focused field, still through the safety checks.
      if (view.dictating && !DICTATE_OFF.test(text.trim())) { committer.final(''); void run(`type "${text.replace(/["“”]/g, "'")} "`); changed(); return }
      const rest = settings().actWhileSpeaking ? committer.final(text) : text
      if (rest) void run(rest)
      changed()
    },
  })
  await voice.start()
  view.listening = !!voice.active
  publish()
}

/** Push to talk from the hotkey, the quick bar or the mic button: listen only while held. */
let holdStartedMic = false
export async function holdStart() {
  if (!view.listening) { holdStartedMic = true; await setListening(true) }
  if (!view.listening) return
  view.holding = true
  view.heard = ''
  voice?.hold(true)
  publish()
}
export async function holdEnd() {
  if (!view.holding) return
  view.holding = false
  voice?.hold(false)
  if (holdStartedMic) { holdStartedMic = false; voice?.stop(); view.listening = false }
  publish()
}

// Hotkeys and the quick bar talk to this window through events.
void bus.on<{ down: boolean }>('meeai://ptt', (p) => void (p.down ? holdStart() : holdEnd()))
void bus.on('meeai://listen-toggle', () => void setListening(!view.listening))
void bus.on('meeai://stop', () => stop())
void bus.on<{ text: string; mode?: Mode }>('meeai://command', (p) => void run(p.text, p.mode ?? 'do'))
void bus.on<{ ok: boolean }>('meeai://answer', (p) => answer(p.ok))
