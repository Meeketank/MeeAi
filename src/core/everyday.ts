import type { Action } from './types'

/**
 * Windows, chats, mail and folders: jobs that work the same in any app, through Windows' own keys
 * (snap, maximise) or through what every chat app has (a search box, then Enter). App names stay as
 * the person said them, so any installed app works.
 */
const key = (combo: string, times?: number): Action => (times ? { kind: 'key', combo, times } : { kind: 'key', combo })
const wait = (ms: number): Action => ({ kind: 'wait', ms })
const toFront = (app: string): Action => ({ kind: 'switch', app })
const THIS = /^(?:this|the|current|this app|the app|it|that)?\s*(?:window|app)?$/

/** Places Windows can open by name. */
const FOLDERS: Record<string, string> = {
  downloads: 'shell:Downloads', download: 'shell:Downloads', documents: 'shell:Personal', document: 'shell:Personal', desktop: 'shell:Desktop',
  pictures: 'shell:My Pictures', photos: 'shell:My Pictures', music: 'shell:My Music', videos: 'shell:My Video', 'recycle bin': 'shell:RecycleBinFolder', recent: 'shell:Recent',
}

export function everydayClause(raw: string): Action[] | null {
  const s = raw.trim().replace(/[.!?]+$/, '')
  const t = s.toLowerCase()
  let m: RegExpMatchArray | null

  // Two apps side by side: "split screen word and chrome", "put chrome on the left and word on the right".
  if ((m = t.match(/^(?:split(?:\s+the)?\s+screen|side by side|snap)\s+(?:with\s+|between\s+)?(.+?)\s+(?:and|with|&)\s+(.+?)(?:\s+side by side)?$/)) ||
      (m = t.match(/^(?:put|place|show|open)\s+(.+?)\s+(?:and|with)\s+(.+?)\s+side by side$/)))
    return split(m[1], m[2])
  if ((m = t.match(/^(?:put|move|snap|place)\s+(.+?)\s+(?:on|to)\s+(?:the\s+)?left(?:\s+side)?\s+and\s+(.+?)\s+(?:on|to)\s+(?:the\s+)?right(?:\s+side)?$/))) return split(m[1], m[2])
  if ((m = t.match(/^(?:put|move|snap|place)\s+(.+?)\s+(?:on|to)\s+(?:the\s+)?right(?:\s+side)?\s+and\s+(.+?)\s+(?:on|to)\s+(?:the\s+)?left(?:\s+side)?$/))) return split(m[2], m[1])
  if ((m = t.match(/^(?:snap|move|put)\s+(.+?)\s+(?:to\s+|on\s+)?(?:the\s+)?(left|right)(?:\s+side|\s+half)?$/))) {
    const app = m[1].replace(/\s+window$/, '')
    return [...(THIS.test(app) ? [] : [toFront(app)]), key(m[2] === 'left' ? 'Win+Left' : 'Win+Right'), wait(500), key('Escape')]
  }

  // One window: maximise, minimise, restore, close, full screen.
  if ((m = t.match(/^(?:maximi[sz]e|make\s+(?:it\s+|this\s+)?(?:bigger|full\s*screen|fill the screen))(?:\s+(.+))?$/))) return [...target(m[1]), key('Win+Up')]
  if ((m = t.match(/^(?:minimi[sz]e|hide)(?:\s+(.+))?$/)) && !/^(?:all|everything|all windows)$/.test(m[1] ?? '')) return [...target(m[1]), key('Win+Down', 2)]
  if ((m = t.match(/^restore(?:\s+(.+))?$/))) return [...target(m[1]), key('Win+Down')]
  if (/^(?:close|exit|quit)\s+(?:this|the|current)?\s*(?:window|app)?$|^close it$/.test(t)) return [key('Alt+F4')]
  if (/^(?:go\s+)?full\s*screen$|^(?:enter|exit|leave)\s+full\s*screen$/.test(t)) return [key('F11')]

  // Tabs in any browser or tabbed app.
  if (/^(?:go to\s+(?:the\s+)?)?next tab$|^switch tab$/.test(t)) return [key('Ctrl+Tab')]
  if (/^(?:go to\s+(?:the\s+)?)?(?:previous|last|prior) tab$/.test(t)) return [key('Ctrl+Shift+Tab')]
  if (/^(?:reopen|restore|bring back)\s+(?:the\s+)?(?:closed|last closed)\s+tab$/.test(t)) return [key('Ctrl+Shift+T')]
  if ((m = t.match(/^(?:open|start)\s+(?:a\s+)?new\s+(.+?)\s+(tab|window)$/))) return [toFront(m[1]), key(m[2] === 'tab' ? 'Ctrl+T' : 'Ctrl+N')]
  if ((m = t.match(/^(?:go to|open)\s+tab\s+(\d)$/))) return [key(`Ctrl+${m[1]}`)]

  // A chat in any chat app: "open whatsapp chat with rahul", "message amit on teams saying hi".
  if ((m = t.match(/^(?:open|start|show|go to)\s+(?:a\s+|the\s+|my\s+)?(?:(.+?)\s+)?(?:chat|conversation|messages?)\s+(?:with|of|for)\s+(.+?)(?:\s+(?:on|in)\s+(.+?))?$/)))
    return chat(m[3] ?? m[1], m[2])
  if ((m = t.match(/^(?:open|show)\s+(.+?)(?:'s|s')\s+chat(?:\s+(?:on|in)\s+(.+))?$/))) return chat(m[2], m[1])
  if ((m = s.match(/^(?:message|text|ping|chat with|send a message to|write to)\s+(.+?)\s+(?:on|in)\s+(\S+(?:\s+\S+)?)(?:\s+(?:saying|that|and say)\s+(.+))?$/i))) return chat(m[2].toLowerCase(), m[1], m[3])

  // Mail apps and folders.
  if (/^(?:open|check|show|go to)\s+(?:my\s+)?(?:mail|email|e-mail|inbox|mails|emails)(?:\s+app)?$/.test(t)) return [{ kind: 'open', app: 'outlook' }]
  if (/^(?:open|check|show|go to)\s+(?:my\s+)?gmail$/.test(t)) return [{ kind: 'open', app: 'https://mail.google.com' }]
  if ((m = t.match(/^(?:open|show|go to)\s+(?:my\s+|the\s+)?(downloads?|documents?|desktop|pictures|photos|music|videos|recycle bin|recent)(?:\s+folder)?$/))) return [{ kind: 'open', app: FOLDERS[m[1]] }]

  if (/^what(?:'s| is)?\s+(?:the\s+)?time(?:\s+is\s+it)?(?: now)?$|^what time is it(?: now)?$/.test(t))
    return [{ kind: 'say', text: `It is ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` }]
  return null
}

function target(app?: string): Action[] {
  return !app || THIS.test(app.trim()) ? [] : [toFront(app.replace(/\s+window$/, ''))]
}

/** Windows snap: first app to the left half, second to the right. Escape closes the "pick another window" panel. */
function split(a: string, b: string): Action[] {
  return [toFront(a), key('Win+Left'), wait(600), key('Escape'), toFront(b), key('Win+Right'), wait(600), key('Escape')]
}

/** Every chat app has a search box: find the person and open the chat. A message is typed, never sent. */
function chat(app: string | undefined, who: string, message?: string): Action[] {
  const steps: Action[] = app ? [toFront(app.replace(/\s+app$/, '')), wait(1200)] : []
  steps.push({ kind: 'click', target: { name: 'Search', role: 'edit' } }, { kind: 'type', text: who }, wait(1200), key('Enter'))
  if (message) steps.push(wait(800), { kind: 'type', text: message }, { kind: 'say', text: 'The message is typed. Say "send it" to send.' })
  return steps
}
