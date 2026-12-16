import { DEFAULT_TRUST, type TrustMap } from './core/trust'
import type { Playbook } from './core/playbooks'
import type { LogEntry } from './core/types'
import type { AppMemory } from './core/memory'
import type { StepMetric } from './core/session'

export interface HistoryItem { id: string; task: string; at: number; log: LogEntry[]; metrics?: StepMetric[] }

export interface Settings {
  onboarded: boolean
  rules: string
  trust: TrustMap
  playbooks: Playbook[]
  history: HistoryItem[]
  llmUrl: string
  sttUrl: string
  llmExe: string
  llmArgs: string
  sttExe: string
  sttArgs: string
  /** Pause between steps in ms. Lower is faster. */
  pace: number
  speakReplies: boolean
  /** Say short status aloud while working ("Opening Word", "One moment"). */
  speakStatus: boolean
  /** The built-in AI (llama.cpp + a small model on this PC) reads sentences the rules do not know. */
  builtinAi: boolean
  /** Work inside the window behind MeeAi without moving the pointer. */
  background: boolean
  /** Empty: the AI on this PC. Otherwise the person's own cloud account; the key is kept by Windows, not here. */
  cloudProvider: '' | 'openai' | 'anthropic' | 'gemini' | 'openrouter'
  cloudModel: string
  /** Set while the MCP server is on. */
  mcpToken: string
  hearAlways: boolean
  noteColor: string
  noteBackground: string
  noteSize: number
  /** Learned controls per program. Only names, roles and rough positions. */
  memory: AppMemory
  /** Act on finished parts of a spoken sentence before it ends. */
  actWhileSpeaking: boolean
  uiLang: 'en' | 'hi'
  /** Glowing screen edge while listening or working. */
  edgeGlow: boolean
  /** Live captions of what you said and what MeeAi is doing. */
  captions: boolean
  /** Language passed to the speech engine. auto lets it detect English or Hindi. */
  speechLang: 'auto' | 'en' | 'hi'
  /** auto: local whisper when it runs, else Windows speech. */
  speechEngine: 'auto' | 'windows' | 'whisper'
  /** The key that starts and stops listening. */
  listenKey: string
}

export const DEFAULTS: Settings = {
  onboarded: false,
  rules: 'Ask before deleting anything\nNever send an email without my approval\nNever touch passwords or banking pages',
  trust: {},
  playbooks: [],
  history: [],
  llmUrl: 'http://127.0.0.1:8080',
  sttUrl: 'http://127.0.0.1:8081',
  llmExe: '',
  llmArgs: '',
  sttExe: '',
  sttArgs: '',
  pace: 100,
  speakReplies: false,
  speakStatus: true,
  builtinAi: true,
  background: false,
  cloudProvider: '',
  cloudModel: '',
  mcpToken: '',
  hearAlways: false,
  noteColor: '#ffffff',
  noteBackground: '#6d5ae6',
  noteSize: 16,
  memory: {},
  actWhileSpeaking: true,
  uiLang: 'en',
  edgeGlow: false,
  captions: true,
  speechLang: 'auto',
  speechEngine: 'auto',
  listenKey: 'Ctrl+Alt+Space',
}

const KEY = 'meeai.settings.v1'

export function load(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch { return { ...DEFAULTS } }
}

let current = load()
const listeners = new Set<() => void>()

export const settings = () => current
export function update(patch: Partial<Settings>) {
  current = { ...current, ...patch }
  localStorage.setItem(KEY, JSON.stringify(current))
  listeners.forEach((f) => f())
}
export function subscribe(f: () => void) { listeners.add(f); return () => listeners.delete(f) }
export const effectiveTrust = (): TrustMap => ({ ...DEFAULT_TRUST, ...current.trust })
