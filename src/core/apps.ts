import { nameScore } from './locate'
import { APP_ALIASES } from './parser'

export interface AppEntry { name: string; target: string; from: string }

/** The names a person may have said for an app: "word" for winword, "vs code" for code. */
export function spokenNames(app: string): string[] {
  // "microsoft word", "ms excel", "google chrome": the maker's name is optional.
  const bare = app.replace(/^(?:microsoft|ms|google|adobe|mozilla)\s+(?:office\s+)?/i, '')
  return [...new Set([app, bare, ...Object.entries(APP_ALIASES).filter(([key, v]) => v === app || v === bare || key === bare).map(([key]) => key)])]
}

/** Best installed app for what was said. Ambiguous when two different apps fit about equally well. */
export function findApp(app: string, entries: AppEntry[]): { best: AppEntry | null; ambiguous: AppEntry[] } {
  const said = spokenNames(app)
  const scored = entries
    .map((e) => ({ e, s: Math.max(...said.map((w) => nameScore(e.name, w))) }))
    .filter((x) => x.s >= 0.6)
    .sort((a, b) => b.s - a.s || a.e.name.length - b.e.name.length)
  if (!scored.length) return { best: null, ambiguous: [] }
  const top = scored[0].s
  const close = scored.filter((x) => x.s >= top - 0.05)
  return { best: scored[0].e, ambiguous: top < 1 && close.length > 1 ? close.slice(0, 4).map((x) => x.e) : [] }
}

/** Opened directly, without looking it up: web links, settings pages, and known Windows tools. */
export const direct = (app: string) => /[:/\\]/.test(app) || TOOLS.has(app.toLowerCase().replace(/\.exe$/, ''))
/** Programs every Windows has, opened by their file name. */
const TOOLS = new Set(['notepad', 'calc', 'mspaint', 'cmd', 'powershell', 'explorer', 'taskmgr', 'control', 'wordpad', 'write', 'charmap', 'magnify', 'osk', 'snippingtool', 'msedge', 'winword', 'excel', 'powerpnt', 'outlook', 'onenote', 'msaccess', 'mspub', 'wt'])
