import { trustFor } from './core/trust'
import { Session, type StepMetric, readable } from './core/session'
import { ClauseCommitter } from './core/stream'
import { parseRules, notes } from './core/rules'
import { cloudFetch } from './core/cloud'
import { redact } from './core/redact'
import { localPlanner, localSeer, localWriter } from './core/llm'
import { findByName, fill, markUsed } from './core/playbooks'
import { isStopWord, REDIRECT } from './core/parser'
import { EchoGuard } from './core/echo'
import { VoiceListener, speak, micMeter } from './core/voice'
import { dictationCommand } from './core/dictation'
import type { LogEntry, SessionState } from './core/types'
import { bridge, bus, cmd, inTauri } from './native'
import { invoke } from '@tauri-apps/api/core'
import { effectiveTrust, settings, update } from './store'

export type Mode = 'do' | 'preview' | 'teach'
const DICTATE_ON = /^(?:start|begin|turn on)\s+(?:dictation|dictating|typing|writing|typing what i say)$|^dictation mode$|^type what i say$|^(?:likhna|bolkar likhna)\s+shuru\s+karo$|^लिखना शुरू करो$/i
const DICTATE_OFF = /^(?:stop|end|turn off)\s+(?:dictation|dictating|typing|writing)$|^(?:likhna|dictation)\s+band\s+karo$|^लिखना बंद करो$/i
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
  /** Windows Settings page that fixes voiceError. */
  voiceFix: '',
  lastReceipt: '',
  /** A newer build on GitHub, offered on Home. updating: the installer is downloading. */
  update: null as { latest: number; url: string; sha_url: string } | null,
  updating: '',
  /** The built-in AI: off, downloading (pct), checking, starting, ready, error. */
  brain: { state: 'off', item: '', pct: 0, error: '', url: '', stt_url: '', vision: false },
}

let session: Session | null = null
let askId = 0
let askResolve: ((ok: boolean) => void) | null = null
let lessonResolve: ((ok: boolean) => void) | null = null
let choiceResolve: ((i: number) => void) | null = null
const busy = () => !!session && ['running', 'waiting', 'paused'].includes(session.state)

function publish() {
  void bus.emit('meeai://state', { state: view.state, task: view.task, last: view.log.at(-1)?.text ?? '', ask: view.ask, listening: view.listening, holding: view.holding, heard: view.heard, voiceError: view.voiceError, fix: view.voiceFix })
  syncAura()
  changed()
}

// The aura and captions: colour by what MeeAi is doing, only shown while it is listening or working.
let auraMode = 'off:true'
function syncAura() {
  const busyNow = ['running', 'waiting', 'paused'].includes(view.state)
  // The top pill shows whenever MeeAi is on; the edge glow only when the Aura setting is on.
  const idle = view.holding || view.listening ? (view.dictating ? 'dictating' : 'listening') : 'off'
  const thinking = view.log.at(-1)?.text === 'Let me think about that.'
  const mode = view.state === 'waiting' ? 'asking' : view.state === 'paused' ? 'paused' : busyNow ? (thinking ? 'thinking' : 'acting') : flash || idle
  const key = `${mode}:${settings().edgeGlow}`
  if (key === auraMode || !inTauri()) { auraMode = key; return }
  auraMode = key
  // Once everything is off the overlay window can be hidden.
  void invoke('aura', { on: mode !== 'off', mode, edge: settings().edgeGlow }).then(() => { if (mode === 'off') void bridge.clearAnnotations() })
}
/** The companion stays a moment to show how a task ended. */
let flash = ''
let flashTimer = 0
function showEnd(mode: 'done' | 'error') {
  flash = mode
  clearTimeout(flashTimer)
  flashTimer = window.setTimeout(() => { flash = ''; syncAura() }, 2200)
}
function caption(text: string, kind: 'you' | 'me') {
  if (settings().captions) void bus.emit('caption', { text, kind })
}

let lastLevelSent = 0
function level(l: number) {
  view.level = l
  // Animate directly; repainting the page 50 times a second would waste the CPU the agent needs.
  document.querySelectorAll<HTMLElement>('.orb').forEach((o) => o.style.setProperty('--lvl', l.toFixed(2)))
  const now = performance.now()
  if (now - lastLevelSent > 60) { lastLevelSent = now; void bus.emit('aura-level', { level: l }) }
}

/** The model that answers: the person's cloud provider if set up, else the one on this PC. */
function brain(): { url: string; fetcher: typeof fetch; vision: boolean; cloud: boolean } {
  const s = settings()
  if (s.cloudProvider && s.cloudModel)
    return { url: 'http://127.0.0.1', fetcher: cloudFetch(s.cloudProvider, s.cloudModel, (provider, body) => invoke<string>('cloud_chat', { provider, body })), vision: true, cloud: true }
  const ready = view.brain.state === 'ready'
  return { url: ready ? view.brain.url : s.llmUrl, fetcher: (...a) => fetch(...a), vision: ready && view.brain.vision, cloud: false }
}

/** Cloud providers do not read BMP. */
async function toJpeg(bmp: string): Promise<string> {
  const img = await createImageBitmap(new Blob([Uint8Array.from(atob(bmp), (c) => c.charCodeAt(0))], { type: 'image/bmp' }))
  const canvas = document.createElement('canvas')
  canvas.width = img.width
  canvas.height = img.height
  canvas.getContext('2d')!.drawImage(img, 0, 0)
  return canvas.toDataURL('image/jpeg', 0.85)
}

function build(): Session {
  // A replaced session may still report while it winds down; only the current one updates the screen.
  const mine = () => session === s
  const s: Session = new Session({
    bridge,
    rules: () => parseRules(settings().rules),
    speak: (text) => say(text),
    compose: (prompt) => { const m = brain(); return localWriter(m.url, m.fetcher)(prompt) },
    narrate: (text) => { caption(text, 'me'); if (settings().speakStatus) say(text) },
    trust: effectiveTrust,
    pace: () => settings().pace,
    plan: (t, screen) => { const m = brain(); return localPlanner(m.url, () => notes(parseRules(settings().rules)), m.fetcher)(t, screen) },
    see: async (want) => {
      const m = brain()
      if (!m.vision || !bridge.capture) return null
      const shot = await bridge.capture()
      const p = await localSeer(m.url, m.fetcher)(m.cloud ? await toJpeg(shot.data) : shot.data, want)
      return p && { x: Math.round(p.x * shot.width), y: Math.round(p.y * shot.height) }
    },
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
    onState: (st) => {
      if (!mine()) return
      view.state = st
      if (st === 'done' || st === 'failed') showEnd(st === 'done' && !view.log.some((e) => e.level === 'warn' || e.level === 'blocked') ? 'done' : 'error')
      if (st === 'done' && settings().speakStatus) say('Done.')
      if (st === 'failed' && settings().speakStatus) say(view.log.filter((e) => e.level === 'warn').at(-1)?.text.split('. ')[0] ?? 'That did not work.')
      if (['done', 'stopped', 'failed'].includes(st)) finish()
      publish()
    },
    onLog: (e) => {
      if (!mine()) return
      view.log = [...view.log, e]
      if (['action', 'verified', 'unverified', 'confirm', 'blocked', 'warn'].includes(e.level)) caption(e.text.split('. ')[0], 'me')
      if (settings().speakReplies && (e.level === 'warn' || e.level === 'blocked' || e.level === 'confirm')) say(e.text)
      publish()
    },
  })
  return s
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
  const typing = t.match(/^(?:start|begin)\s+(?:typing|writing)\s+(.+)$/i)
  if (typing && !busy()) { view.dictating = true; publish(); return run(`type "${typing[1].replace(/["“”]/g, "'")} "`) }
  if (typing) { view.dictating = true; publish(); await session!.say(`type "${typing[1].replace(/["“”]/g, "'")} "`); return }
  if (DICTATE_ON.test(t)) { view.dictating = true; caption('Dictation on. Everything you say is typed. Say "stop dictation" to end.', 'me'); publish(); return }
  if (DICTATE_OFF.test(t)) { view.dictating = false; caption('Dictation off.', 'me'); publish(); return }
  // A new command while paused (you moved the mouse, or it waits for you) means you are back: drop the old task and do this one.
  const replacing = session?.state === 'paused'
  if (replacing) session!.stop('Replaced by your new command.')
  if (!replacing && busy()) { await session!.say(t); return }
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
  // Set on every task, so switching the option off takes effect at once.
  await bridge.background?.(settings().background).catch((e) => caption(String(e), 'me'))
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
let engine: 'whisper' | 'windows' | null = null
const committer = new ClauseCommitter()
let lastWords = 0
let settleTimer = 0

/** Speaks, and remembers it so the microphone does not take MeeAi's own voice as a command. */
const guard = new EchoGuard()
let utterance = 0
function say(text: string) {
  const mine = ++utterance
  // An older sentence being cancelled must not end the guard for the newer one.
  if (speak(text, () => { if (mine === utterance) guard.cut() })) guard.started(text)
}
/** Silences MeeAi at once: the person is about to talk, or has said stop. */
function hush() { window.speechSynthesis?.cancel(); guard.cut() }

/** One place for what was heard, whichever engine heard it. */
function heard(text: string, final: boolean, overlapped = false) {
  gotWords = true
  // Holding the talk key means it is the person; otherwise MeeAi's own voice is thrown away.
  if (!view.holding && guard.isMine(text, overlapped)) { if (final) committer.final(''); return }
  if (isStopWord(text)) hush()
  view.heard = text
  caption(text, 'you')
  if (!final) {
    if (isStopWord(text) && !/\b(only|instead|actually|use)\b/i.test(text)) {
      // "no..." or "wait..." mid-task holds still until the sentence is finished; "stop" stops at once.
      if (view.state === 'running' && /^\s*(no|wait|hold on)\b/i.test(text)) pause()
      else if (view.state !== 'paused' || !REDIRECT.test(text.trim())) stop()
      return
    }
    // Start on the finished parts of the sentence while the person is still talking.
    if (settings().actWhileSpeaking && !view.dictating) {
      for (const clause of committer.push(text)) void run(clause)
      // A short pause with the words unchanged: start on the part said so far if it is a whole command.
      clearTimeout(settleTimer)
      settleTimer = window.setTimeout(() => { for (const clause of committer.settle()) void run(clause) }, 700)
    }
    changed()
    return
  }
  // Dictation: speech becomes text in the focused field, except a few editing phrases ("bold these words").
  if (view.dictating && !DICTATE_OFF.test(text.trim())) {
    committer.final('')
    const edit = dictationCommand(text, lastWords)
    if (edit) void run(edit)
    else { lastWords = text.trim().split(/\s+/).length; void run(`type "${text.trim().replace(/["“”]/g, "'")} "`) }
    changed()
    return
  }
  clearTimeout(settleTimer)
  // A change of mind goes to the task whole, not split into clauses.
  const redirect = (view.state === 'running' || view.state === 'paused') && REDIRECT.test(text.trim())
  if (redirect) committer.final('')
  const rest = settings().actWhileSpeaking && !redirect ? committer.final(text) : text
  if (rest) void run(rest)
  changed()
}

/**
 * Which voice listens first. Windows online speech is the fastest (words appear while you talk), so it
 * leads; MeeAi's own private voice (whisper, bundled) takes over when Windows speech is off or fails,
 * and leads for Hindi. A whisper server the person runs themselves is used as before.
 */
async function whisperUp(): Promise<boolean> {
  if (settings().speechEngine === 'windows') return false
  if (settings().speechEngine === 'whisper') return true
  if (view.brain.stt_url) return settings().speechLang === 'hi'
  try { await fetch(settings().sttUrl, { signal: AbortSignal.timeout(600) }); return true } catch { return false }
}
const WIN_LANG = { auto: 'auto', en: 'en-IN', hi: 'hi-IN' } as const

/** Live level for the Windows engines, and a check that the microphone sends any sound at all. */
let meter: { stop: () => void } | null = null
let loudest = 0
/** Windows speech can start fine yet never return words (missing language pack, speech service off). Speech heard
 * on the microphone with no words back switches to MeeAi's private voice by itself. */
let gotWords = false
let talkMs = 0
let lastLevelAt = 0
async function wordsWatch(l: number) {
  const now = Date.now(), dt = Math.min(now - lastLevelAt, 200)
  lastLevelAt = now
  if (engine !== 'windows' || gotWords || l < 0.04) return
  talkMs += dt
  if (talkMs < 4000) return
  talkMs = -1e9 // once per session
  if (view.brain.stt_url) {
    caption("Windows speech is not giving me words. Switching to MeeAi's private voice.", 'me')
    await setListening(false); await startWhisper()
  } else voiceFail('I hear you, but Windows speech returns no words. Turn on Online speech recognition in Windows Settings, or wait for MeeAi to finish starting its private voice.', 'ms-settings:privacy-speech')
}
let silenceTimer = 0
/** Online speech ended with a fault once: offline is used until MeeAi restarts. */
let offlineOnly = false
const lang = () => WIN_LANG[settings().speechLang]

/** A voice problem must be seen: with only the top pill showing, it used to stay invisible. It opens MeeAi on the
 * message (with the button to the right Windows page), shows it as a caption and says it. */
function voiceFail(msg: string, fix = '') {
  view.voiceError = msg; view.voiceFix = fix; publish()
  if (!msg) return
  caption(msg, 'me')
  say("I can't hear you yet. I've opened MeeAi to show why.")
  void cmd.showMain().catch(() => {})
}

/** Runs beside the recognizer, never in its way: the level, the permission prompt, and the silence check. */
async function watchMic() {
  // A permission prompt waiting in the hidden window would never be seen: bring the window up for it.
  const prompt = window.setTimeout(() => { void cmd.showMain().catch(() => {}); caption('MeeAi needs your microphone. Click Allow.', 'me') }, 2500)
  const m = await micMeter((l) => {
    loudest = Math.max(loudest, l); level(l); void wordsWatch(l)
    if (l > 0.02 && view.voiceError.startsWith('I hear no sound')) voiceFail('')
  })
  clearTimeout(prompt)
  if (!view.listening) { if (!('error' in m)) m.stop(); return }
  if ('error' in m) return voiceFail(m.error, m.fix)
  meter = m
  loudest = 0
  // Digital silence (not a quiet room) means a muted or blocked microphone: say so instead of waiting forever.
  clearTimeout(silenceTimer)
  silenceTimer = window.setTimeout(() => {
    if (view.listening && loudest < 0.004) voiceFail('I hear no sound at all from the microphone. Check it is not muted and is the input chosen in Windows Settings, Sound.', 'ms-settings:sound')
  }, 7000)
}

export async function setListening(on: boolean) {
  view.voiceError = ''; view.voiceFix = ''
  if (!on) {
    voice?.stop(); voice = null
    meter?.stop(); meter = null; clearTimeout(silenceTimer)
    if (engine === 'windows') await invoke('speech_stop').catch(() => {})
    engine = null
    view.listening = false; view.holding = false; level(0); syncAura(); publish(); return
  }
  if (view.listening) return
  gotWords = false; talkMs = 0; lastLevelAt = Date.now()
  if (inTauri() && !(await whisperUp())) {
    engine = 'windows'
    view.listening = true; syncAura(); publish()
    void watchMic()
    try { await invoke('speech_start', { lang: lang(), offline: offlineOnly, allow_offline: !view.brain.stt_url }) } catch (e) {
      const [msg, page] = String(e).split('|')
      await setListening(false)
      // Windows speech refused: MeeAi's private voice takes over by itself.
      if (view.brain.stt_url) { caption("Windows speech is off, so I'm using MeeAi's private voice.", 'me'); return startWhisper() }
      voiceFail(msg, page ?? '')
    }
    return
  }
  return startWhisper()
}

async function startWhisper() {
  engine = 'whisper'
  voice = new VoiceListener({
    sttUrl: () => view.brain.stt_url || settings().sttUrl,
    language: () => settings().speechLang,
    onLevel: level,
    onError: (m) => { view.listening = false; voiceFail(m, /microphone|permission|NotAllowed/i.test(m) ? 'ms-settings:privacy-microphone' : '') },
    onText: heard,
    selfTalking: () => guard.talking(),
  })
  await voice.start()
  view.listening = !!voice.active
  syncAura()

  publish()
}

void bus.on<{ text: string; final: boolean }>('meeai://speech', (p) => heard(p.text, p.final))
// Windows ends a session after long silence: restart it. A fault in online speech switches to offline at once.
// Restarts are capped so a recognizer that keeps dying shows its reason instead of looping.
let restarts: number[] = []
void bus.on<{ ok: boolean; engine?: string; error?: string }>('meeai://speech-end', async (p) => {
  if (engine !== 'windows' || !view.listening) return
  restarts = [...restarts.filter((t) => Date.now() - t < 30000), Date.now()]
  const fail = async (e: unknown) => {
    const [msg, page] = String(e).split('|')
    await setListening(false); voiceFail(msg, page || 'ms-settings:privacy-speech')
  }
  if (p?.engine === 'online' && !p.ok && view.brain.stt_url) { caption(`${p.error} Switching to MeeAi's private voice.`, 'me'); await setListening(false); return startWhisper() }
  if (p?.engine === 'online' && !p.ok && !offlineOnly) { offlineOnly = true; caption(`${p.error} Switching to offline voice.`, 'me') }
  if (restarts.length > 4) return fail(`Voice keeps stopping. ${p?.error || ''}`.trim() + '|ms-settings:sound')
  await invoke('speech_start', { lang: lang(), offline: offlineOnly, allow_offline: !view.brain.stt_url }).catch(fail)
})
// Words Windows heard but was not sure of: say so instead of staying silent.
void bus.on<string>('meeai://speech-unsure', (t) => { gotWords = true; caption(`Not sure I heard that right: "${t}". Please say it again.`, 'me') })
void bus.on<string>('meeai://speech-engine', (e) => caption(e === 'offline' ? 'Listening (offline Windows voice, English).' : 'Listening.', 'me'))

/** Push to talk from the quick bar or the mic button: listen only while held. */
let holdStartedMic = false
export async function holdStart() {
  hush()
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
  if (holdStartedMic) { holdStartedMic = false; await setListening(false) }
  publish()
}

/** Checks GitHub for a newer build. Quiet on failure: being offline must not nag. */
export async function checkUpdate(manual = false) {
  if (!inTauri()) return
  try {
    view.update = await invoke<typeof view.update>('update_check')
    if (manual && !view.update) view.updating = 'You have the newest version.'
  } catch (e) { if (manual) view.updating = String(e) }
  changed()
}
export async function installUpdate() {
  if (!view.update) return
  view.updating = 'Downloading the update. MeeAi will close and the installer will open.'
  changed()
  try { await invoke('update_install', { url: view.update.url, shaUrl: view.update.sha_url }) } catch (e) { view.updating = String(e); changed() }
}
if (inTauri()) setTimeout(() => void checkUpdate(), 4000)
// Reading the Start menu takes a few seconds the first time; do it now so "open X" is instant later.
if (inTauri()) setTimeout(() => void bridge.apps?.().catch(() => {}), 1500)

// Hotkeys and the quick bar talk to this window through events.
void bus.on<{ down: boolean }>('meeai://ptt', (p) => void (p.down ? holdStart() : holdEnd()))
void bus.on('meeai://listen-toggle', () => void setListening(!view.listening))
void bus.on('meeai://stop', () => stop())
void bus.on<{ text: string; mode?: Mode }>('meeai://command', (p) => void run(p.text, p.mode ?? 'do'))
void bus.on<{ ok: boolean }>('meeai://answer', (p) => answer(p.ok))

/** CI runs the installed exe with MEEAI_SELFTEST set: do that task for real, report how it ended, quit. */
/** Starts the built-in AI, downloading its model the first time. Progress shows on Home. */
export function startBrain() {
  if (inTauri() && settings().builtinAi) void invoke('brain_prepare').catch(() => {})
}
void bus.on<typeof view.brain>('meeai://brain', (b) => {
  const was = view.brain.state
  view.brain = b
  if (b.state === 'ready' && was !== 'ready') caption('The built-in AI is ready.', 'me')
  changed()
})

/** Opens the Windows page that fixes a voice problem, straight away (not as a task, so nothing pauses). */
export const openFix = (page: string) => void bridge.openApp(page).catch(() => {})

export async function selfTest() {
  const task = await invoke<string | null>('selftest').catch(() => null)
  if (!task) return
  await new Promise((r) => setTimeout(r, 2000))
  void run(task)
  const t0 = Date.now()
  while (Date.now() - t0 < 120000 && !(view.task && ['done', 'stopped', 'failed'].includes(view.state))) await new Promise((r) => setTimeout(r, 250))
  await invoke('selftest_done', { report: JSON.stringify({ state: view.state, task: view.task, log: view.log, metrics: view.metrics }) })
}

/** Requests from other agents over MCP. Each task needs the person's OK, then runs like any typed command. */
export async function mcpCall(tool: string, arg: string): Promise<{ ok: boolean; text: string }> {
  if (tool === 'stop') { stop(); return { ok: true, text: 'Stopped.' } }
  if (tool === 'read_screen') {
    const screen = await bridge.screen()
    if (trustFor(screen.process, effectiveTrust()) === 'hands-off') return { ok: false, text: 'That program is set to hands-off.' }
    return { ok: true, text: redact(`${screen.windowTitle}\n${readable(screen)}`).slice(0, 8000) }
  }
  if (busy() || askResolve || !arg.trim()) return { ok: false, text: 'MeeAi is busy, or the instruction was empty.' }
  const allowed = await new Promise<boolean>((res) => {
    view.ask = { id: ++askId, question: `Another program asks MeeAi to: "${arg}". Allow?` }
    askResolve = res
    publish()
    if (inTauri()) void cmd.showMain()
  })
  if (!allowed) return { ok: false, text: 'The person said no.' }
  await run(arg)
  while (busy()) await new Promise((r) => setTimeout(r, 200))
  return { ok: view.state === 'done', text: redact(view.log.map((e) => e.text).join('\n')).slice(0, 8000) || view.state }
}
void bus.on<{ id: number; tool: string; arg: string }>('meeai://mcp', async ({ id, tool, arg }) => {
  const r = await mcpCall(tool, arg).catch((e) => ({ ok: false, text: String(e) }))
  await invoke('mcp_reply', { id, ...r })
})
if (inTauri() && settings().mcpToken) void invoke('mcp_set', { token: settings().mcpToken }).catch((e) => caption(String(e), 'me'))
