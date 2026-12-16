import type { Action } from './types'
import { fromHindi, HINDI_STOP } from './hindi'
import { officeClause } from './office'
import { everydayClause, isWebName, site } from './everyday'
import { pcClause } from './pc'

export interface Parsed {
  actions: Action[]
  /** Parts of the sentence the offline parser could not read. */
  unknown: string[]
}

export const APP_ALIASES: Record<string, string> = {
  excel: 'excel', word: 'winword', powerpoint: 'powerpnt', notepad: 'notepad', calculator: 'calc',
  calc: 'calc', paint: 'mspaint', chrome: 'chrome', edge: 'msedge', firefox: 'firefox',
  explorer: 'explorer', 'file explorer': 'explorer', files: 'explorer', terminal: 'wt',
  cmd: 'cmd', powershell: 'powershell', code: 'code', 'vs code': 'code', outlook: 'outlook',
  settings: 'ms-settings:', 'task manager': 'taskmgr', 'control panel': 'control', 'snipping tool': 'snippingtool',
}

/** Everyday phrases that are really a shortcut. */
const EVERYDAY: Record<string, string> = {
  copy: 'Ctrl+C', paste: 'Ctrl+V', cut: 'Ctrl+X', undo: 'Ctrl+Z', redo: 'Ctrl+Y', 'select all': 'Ctrl+A', save: 'Ctrl+S',
  'save as': 'Ctrl+Shift+S', 'blank document': 'Ctrl+N', 'new blank document': 'Ctrl+N', 'open a blank document': 'Ctrl+N', 'open blank document': 'Ctrl+N', 'go to new blank document': 'Ctrl+N', 'new blank page': 'Ctrl+N', 'blank workbook': 'Ctrl+N', 'new blank workbook': 'Ctrl+N', 'blank presentation': 'Ctrl+N', 'new blank presentation': 'Ctrl+N', 'create a new document': 'Ctrl+N', 'new tab': 'Ctrl+T', 'close tab': 'Ctrl+W', 'new file': 'Ctrl+N', 'new window': 'Ctrl+N',
  'new workbook': 'Ctrl+N', 'new document': 'Ctrl+N', find: 'Ctrl+F', print: 'Ctrl+P', refresh: 'F5', reload: 'F5',
  'go back': 'Alt+Left', 'go forward': 'Alt+Right', 'maximize window': 'Win+Up', 'maximise window': 'Win+Up', maximize: 'Win+Up',
  'minimize window': 'Win+Down', 'minimise window': 'Win+Down', minimize: 'Win+Down', 'show desktop': 'Win+D',
  'switch window': 'Alt+Tab', 'next field': 'Tab', 'previous field': 'Shift+Tab', 'zoom in': 'Ctrl+Plus', 'zoom out': 'Ctrl+Minus',
}

const KEYWORDS: Record<string, string> = {
  enter: 'Enter', return: 'Enter', escape: 'Esc', esc: 'Esc', tab: 'Tab', space: 'Space',
  delete: 'Delete', backspace: 'Backspace', 'page down': 'PageDown', 'page up': 'PageUp',
}

function cleanApp(s: string): string {
  const key = s.trim().toLowerCase().replace(/^(the|my)\s+/, '').replace(/\s+(app|application|program|browser|web browser)$/, '')
  const bare = key.replace(/^(?:microsoft|ms)\s+(?:office\s+)?/, '')
  if (APP_ALIASES[bare]) return APP_ALIASES[bare]
  return APP_ALIASES[key] ?? key
}

function combo(s: string): string {
  const parts = s.toLowerCase().replace(/\bcontrol\b/g, 'ctrl').split(/\s*\+\s*|\s+/).filter(Boolean)
  return parts.map((p) => KEYWORDS[p] ?? (p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1))).join('+')
}

const BROWSER = '(google chrome|chrome|microsoft edge|edge|firefox|brave|opera|vivaldi)'
/**
 * A question or a search for the web: "who is X", "what is the capital of France", "search best phones on chrome",
 * "google X". Opens a Google search, in the browser named if there is one.
 */
export function webSearch(s: string): Action[] | null {
  const m = s.trim().replace(/[?.!]+$/, '').match(new RegExp(`^(.+?)(?:\\s+(?:on|in|using|with)\\s+(?:the\\s+)?${BROWSER}(?:\\s+browser)?)?$`, 'i'))!
  const [body, browser] = [m[1].trim(), m[2]?.toLowerCase()]
  let q: string | null = null
  let x: RegExpMatchArray | null
  // A bare "search for X" stays a search inside the app in front, unless a browser is named.
  const verbs = `search\\s+(?:the\\s+(?:web|internet|net)|online|google)|google|bing|look up|find out|do a (?:google |web )?search|browse${browser ? '|search' : ''}`
  if ((x = body.match(new RegExp(`^(?:${verbs})\\s+(?:for\\s+|about\\s+|on\\s+)?(.+)$`, 'i')))) q = x[1]
  else if ((x = body.match(/^(?:tell me|let me know|show me|explain|teach me)\s+(?:about|what|who|how|why|when|where)\s+(.+)$/i))) q = body.replace(/^(?:tell me|let me know|show me|explain|teach me)\s+(?:about\s+)?/i, '')
  else if (/^(?:who|what|whats|what's|where|when|why|how|which|whose|whom|define|meaning of|is there|are there|latest|news|price of|how much|how many)\b/i.test(body) && body.split(/\s+/).length >= 2) q = body
  if (!q || /^(?:this|it|that|here)$/i.test(q)) return null
  const url = `https://www.google.com/search?q=${encodeURIComponent(q.trim()).replace(/%20/g, '+')}`
  return [browser ? { kind: 'open', app: url, in: browser } : { kind: 'open', app: url }]
}

function clause(c: string): Action[] | null {
  const s = c.trim().replace(/[.!]+$/, '')
  let m: RegExpMatchArray | null
  const ev = everydayClause(s)
  if (ev) return ev
  const office = officeClause(s)
  if (office) return office
  const pc = pcClause(s)
  if (pc) return pc
  const k = EVERYDAY[s.toLowerCase().replace(/\s+(it|this|that|the file|the window|everything|this text|the text|this page|the page|this document|the document|the selection|this file|this tab|the tab)$/, '')]
  if (k) return [{ kind: 'key', combo: k }]
  if ((m = s.match(/^close\s+(?:the\s+)?(.+?)(?:\s+window)?$/i)) && !/^(it|this|that|window)$/i.test(m[1])) return [{ kind: 'switch', app: cleanApp(m[1]) }, { kind: 'key', combo: 'Alt+F4' }]
  if ((m = s.match(/^(?:drag|move)\s+(?:the\s+)?(.+?)\s+(?:to|onto|into|on)\s+(?:the\s+)?(.+)$/i))) return [{ kind: 'drag', from: { name: tidy(m[1]) }, to: { name: tidy(m[2]) } }]
  if (/^(?:show|display)\s+(?:the\s+)?(?:numbers|marks|labels|hints)$/i.test(s)) return [{ kind: 'marks', show: true }]
  if (/^(?:hide|clear|remove)\s+(?:the\s+)?(?:numbers|marks|labels|hints)$/i.test(s)) return [{ kind: 'marks', show: false }]
  if ((m = s.match(/^(?:(double[- ]?click|right[- ]?click|click|tap|press|choose|pick)\s+)?(?:on\s+)?(?:number\s+|#)?(\d{1,3})$/i))) {
    const verb = (m[1] ?? '').toLowerCase()
    return [{ kind: 'click', target: { mark: Number(m[2]) }, double: verb.startsWith('double'), button: verb.startsWith('right') ? 'right' : 'left' }]
  }
  if ((m = s.match(/^(?:switch|go|go back|return|come back)\s+to\s+(?:the\s+)?(.+?)(?:\s+window)?$/i))) return [{ kind: 'switch', app: cleanApp(m[1]).replace(/^(spreadsheet|workbook)$/, 'excel').replace(/^(document)$/, 'winword').replace(/^(browser)$/, 'msedge') }]
  const web = webSearch(s)
  if (web) return web
  if ((m = s.match(/^(?:please\s+)?(?:open|launch|start|run)\s+(.+)$/i))) return [{ kind: 'open', app: cleanApp(m[1]) }]
  // "type hello in the search box", "enter my name in the Name field": click the field, then type.
  if ((m = s.match(/^(?:type|write|enter|fill)\s+["“']?(.+?)["”']?\s+(?:in|into|on)\s+(?:the\s+)?(.+?)\s+(box|field|bar)$/i)) || (m = s.match(/^(?:type|write|enter)\s+["“']?(.+?)["”']?\s+(?:in|into)\s+(?:the\s+)?(search|address bar|subject|to)$/i)))
    return [{ kind: 'click', target: { name: m[2], role: 'edit' } }, { kind: 'type', text: m[1] }]
  if ((m = s.match(/^(?:type|write|enter)\s+["“'](.+)["”']$/i)) || (m = s.match(/^(?:type|write|enter)\s+(.+)$/i)))
    return [{ kind: 'type', text: m[1] }]
  // The app's own search box (WhatsApp, Outlook, Settings, a browser page): clicked by its name, then the words.
  if ((m = s.match(/^(?:search|find|look)(?: for)?\s+(.+)$/i))) return [{ kind: 'click', target: { name: 'Search', role: 'edit' } }, { kind: 'type', text: m[1] }, { kind: 'wait', ms: 600 }, { kind: 'key', combo: 'Enter' }]
  if ((m = s.match(/^(?:press|hit)\s+(.+)$/i))) return [{ kind: 'key', combo: combo(m[1]) }]
  if ((m = s.match(/^double[- ]?click(?: on)?\s+(?:the\s+)?(.+)$/i))) return [{ kind: 'click', target: { name: tidy(m[1]) }, double: true }]
  if ((m = s.match(/^right[- ]?click(?: on)?\s+(?:the\s+)?(.+)$/i))) return [{ kind: 'click', target: { name: tidy(m[1]) }, button: 'right' }]
  if ((m = s.match(/^(?:click|tap|select|choose|press the)(?: on)?\s+(?:the\s+)?(.+)$/i))) return [{ kind: 'click', target: { name: tidy(m[1]) } }]
  if ((m = s.match(/^(?:where is|show me|point (?:at|to)|find)\s+(?:the\s+)?(.+)$/i))) return [{ kind: 'annotate', target: { name: tidy(m[1]) }, label: tidy(m[1]) }]
  if ((m = s.match(/^scroll\s+(up|down)(?:\s+(\d+))?/i))) return [{ kind: 'scroll', dy: (m[1].toLowerCase() === 'down' ? 1 : -1) * Number(m[2] ?? 3) }]
  if ((m = s.match(/^(?:wait|pause)(?: for)?\s+(\d+(?:\.\d+)?)\s*(s|sec|seconds?|ms|milliseconds?)?/i)))
    return [{ kind: 'wait', ms: Number(m[1]) * (m[2]?.toLowerCase().startsWith('ms') || m[2]?.toLowerCase().startsWith('milli') ? 1 : 1000) }]
  if ((m = s.match(/^(?:say|tell me)\s+(.+)$/i))) return [{ kind: 'say', text: m[1] }]
  return null
}

function tidy(s: string): string {
  return s.replace(/\s+(button|icon|menu|option|tab|link|field|folder)$/i, '').replace(/^["“']|["”']$/g, '').trim()
}

/** Splits quoted text away first so "type 'a, then b'" stays whole. */
/** fallback reads a clause the rules do not know, using what is on screen (see general.ts). */
export function parse(input: string, fallback?: (clause: string) => Action[] | null): Parsed {
  input = fromHindi(input).replace(/\b(?:broswer|browzer|brouser|browswer|bowser|brwoser|borwser)\b/gi, 'browser')
  // A table or a list of slide points uses ; between rows, so everything after its keyword stays one clause.
  const block = input.match(/^(.*?)(?:,?\s+(?:then|and then)\s+|^)((?:enter|make|create|type)\s+(?:a\s+)?table\s*:?.+|(?:add|write)\s+(?:slide\s+)?(?:text|points?|bullets?)\s+.+)$/is)
  if (block) {
    const head = block[1].trim() ? parse(block[1], fallback) : { actions: [], unknown: [] }
    const tail = officeClause(block[2])
    return tail ? { actions: [...head.actions, ...tail], unknown: head.unknown } : { actions: head.actions, unknown: [...head.unknown, block[2]] }
  }
  const quoted: string[] = []
  const masked = input.replace(/["“]([^"”]*)["”]/g, (_, q) => { quoted.push(q); return `"\u0000${quoted.length - 1}\u0000"` })
  const parts = masked.split(/\s*(?:,?\s+and then\s+|,?\s+then\s+|,?\s+and\s+(?=(?:open|click|type|write|press|scroll|search|switch|go to|copy|paste|close|save|select|bold|snap|maximi[sz]e|minimi[sz]e|draft|send|start|play|turn|google|look up|tell me|find out|find)\b)|;\s*|\.\s+|,\s+(?=(?:open|click|type|write|press|scroll|wait|search|switch|go|copy|paste|close|drag|play|send|make|draft|save)\b)|\s+(?=(?:(?:draft|compose|write|prepare)\s+(?:me\s+)?(?:an?\s+|the\s+)?|send\s+(?:me\s+)?an?\s+)(?:new\s+|short\s+|quick\s+)?(?:e-?mail|mail|letter)\b))/i).filter((p) => p.trim())
  const actions: Action[] = []
  const unknown: string[] = []
  for (const p of parts) {
    const restored = dropFiller(p).replace(/\u0000(\d+)\u0000/g, (_, i) => quoted[Number(i)])
    let r = clause(restored) ?? fallback?.(restored.trim()) ?? null
    // "open gmail in chrome, draft a mail to ...": the draft goes to that Gmail, in that browser, in place of the inbox.
    const prev = actions.at(-1)
    const inbox = prev?.kind === 'open' && /^https:\/\/(mail\.google\.com|outlook\.office\.com\/mail)\/?$/.test(prev.app) ? prev : null
    if (inbox && r?.length === 1 && r[0].kind === 'open' && r[0].app.startsWith('mailto:') && !/\b(?:in|on|using|with)\s+(?:gmail|outlook)\b/i.test(restored)) {
      r = clause(`${restored} in ${inbox.app.includes('google') ? 'gmail' : 'outlook web'}`) ?? r
      if (r[0].kind === 'open' && inbox.in) r = [{ ...r[0], in: inbox.in }]
      actions.pop()
    }
    // "open whatsapp and find neel shah": right after opening an app, find/search means its own search box.
    const app = prev && (prev.kind === 'open' || prev.kind === 'switch') && !/^(?:https?:|mailto:|ms-|shell:|search-ms:)/i.test(prev.app) ? prev.app : null
    const look = restored.match(/^(?:find|search(?:\s+for)?|look for|look up)\s+(.+)$/i)
    if (app && !/^(?:google chrome|chrome|microsoft edge|edge|msedge|firefox|brave|opera|vivaldi)$/i.test(app) && look && !/\b(?:files?|folders?|documents?|pdfs?)\b/i.test(look[1]))
      r = [{ kind: 'wait', ms: 1500 }, { kind: 'click', target: { name: 'Search', role: 'edit' } }, { kind: 'type', text: look[1] }, { kind: 'wait', ms: 800 }, { kind: 'key', combo: 'Enter' }]
    // "open chrome and go to youtube": the site opens in that browser.
    const browser = prev?.kind === 'open' && /^(?:google chrome|chrome|microsoft edge|edge|msedge|firefox|brave|opera|vivaldi)$/i.test(prev.app) ? prev.app : null
    // "go to/visit X" is always a site; "open X" only for a known web app or a domain, so "open word" still opens Word.
    const goTo = restored.match(/^(go to|visit|open)\s+(.+)$/i)
    if (browser && goTo && site(goTo[2]) && (goTo[1].toLowerCase() !== 'open' || isWebName(goTo[2]))) r = [{ kind: 'open', app: site(goTo[2])! }]
    // "open chrome and google X": any web link that follows a browser opens in that browser, in place of a blank window.
    if (browser && r?.length === 1 && r[0].kind === 'open' && /^https?:/.test(r[0].app) && !r[0].in) { actions.pop(); r = [{ ...r[0], in: browser }] }
    if (r) actions.push(...r)
    else unknown.push(restored.trim())
  }
  return { actions, unknown }
}

/** Polite and pointing words that change nothing: "open blank document in it", "please save it now". */
export function dropFiller(clause: string): string {
  let c = clause.trim().replace(/^(?:please|pls|kindly|can you|could you|would you|will you|hey meeai|meeai)\s+/i, '')
  for (let prev = ''; prev !== c;) { prev = c; c = c.replace(/\s+(?:in it|in there|in here|here|there|for me|please|now|right now|in this(?: app| window| document| file)?|on (?:the )?screen)[.!?]*$/i, '') }
  return c.trim() || clause.trim()
}

/** Words that mean "interrupt me now" while a task is running. */
/** "no, the other file" or "wait, open Excel": a change of mind mid-task, not a plain stop. "wait 5 seconds" is a command. */
export const REDIRECT = /^(?:no|wait|hold on)\b[,.!]?\s+(?!\d|for\b|until\b|a (?:sec|second|moment|minute|bit)\b)\S/i

export function isStopWord(s: string): boolean {
  return /^(stop|cancel|abort|halt|wait|hold on|enough|no)\b/i.test(s.trim()) || HINDI_STOP.test(s.trim())
}
