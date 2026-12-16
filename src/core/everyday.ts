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

/** Well-known web apps by the name people say; any other single word or domain becomes its .com site. */
const WEB: Record<string, string> = {
  gmail: 'https://mail.google.com', 'google mail': 'https://mail.google.com', mail: 'https://mail.google.com', youtube: 'https://www.youtube.com', google: 'https://www.google.com',
  'google drive': 'https://drive.google.com', drive: 'https://drive.google.com', 'google docs': 'https://docs.google.com', 'google sheets': 'https://sheets.google.com',
  'google maps': 'https://maps.google.com', maps: 'https://maps.google.com', 'google calendar': 'https://calendar.google.com', calendar: 'https://calendar.google.com',
  'whatsapp web': 'https://web.whatsapp.com', whatsapp: 'https://web.whatsapp.com', 'outlook web': 'https://outlook.office.com/mail', outlook: 'https://outlook.office.com/mail',
  chatgpt: 'https://chatgpt.com', twitter: 'https://x.com', x: 'https://x.com', 'new tab': 'about:blank',
}
/** A name that is clearly a website: a known web app or a domain. */
export const isWebName = (name: string) => { const n = name.trim().toLowerCase(); return !!WEB[n] || /\.[a-z]{2,}(\/|$)/.test(n) }
export function site(name: string): string | null {
  const n = name.trim().toLowerCase().replace(/^(?:the|my)\s+/, '').replace(/\s+(?:website|site|web|page)$/, '')
  if (WEB[n]) return WEB[n] === 'about:blank' ? null : WEB[n]
  if (/^https?:\/\/\S+$/.test(n)) return n
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/.test(n)) return `https://${n}`
  if (/^[a-z0-9-]{2,30}$/.test(n)) return `https://www.${n}.com`
  return null
}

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
  if ((m = s.match(/^(?:send|say)\s+["“']?(.+?)["”']?\s+to\s+(.+?)\s+(?:on|in)\s+(\S+(?:\s+\S+)?)$/i))) return chat(m[3].toLowerCase(), m[2], m[1])
  if ((m = s.match(/^(video\s+call|voice\s+call|call)\s+(.+?)\s+(?:on|in)\s+(\S+(?:\s+\S+)?)$/i))) return [...chat(m[3].toLowerCase(), m[2]), wait(800), { kind: 'click', target: { name: /video/i.test(m[1]) ? 'Video call' : 'Voice call' } }]

  // "open excel a blank sheet", "open word with a new document": the app, then a new blank file.
  if ((m = t.match(/^(?:open|start|launch)\s+(?:ms\s+|microsoft\s+)?(excel|word|powerpoint|ppt)\s+(?:and\s+|with\s+)?(?:open\s+|create\s+|make\s+)?(?:a\s+|an\s+)?(?:new|blank|empty|fresh)\s+(?:sheet|spreadsheet|workbook|document|doc|file|page|presentation|deck|slide)s?$/)))
    return [{ kind: 'open', app: { excel: 'excel', word: 'winword', powerpoint: 'powerpnt', ppt: 'powerpnt' }[m[1]]! }, wait(3000), key('Ctrl+N')]

  // A site in a named browser: "open gmail in chrome", "open youtube.com on edge", "open chrome and go to gmail".
  if ((m = t.match(/^(?:open|go to|show)\s+(?:my\s+|the\s+)?(.+?)\s+(?:in|on|using|with)\s+(?:the\s+)?(google chrome|chrome|microsoft edge|edge|firefox|mozilla firefox|brave|opera|vivaldi)(?:\s+browser)?$/)) && site(m[1]))
    return [{ kind: 'open', app: site(m[1])!, in: m[2] }]
  if ((m = t.match(/^open\s+(google chrome|chrome|microsoft edge|edge|firefox|brave|opera|vivaldi)\s+(?:and\s+)?(?:go to|open|visit)\s+(.+)$/)) && site(m[2]))
    return [{ kind: 'open', app: site(m[2])!, in: m[1] }]

  // Mail apps and folders.
  if (/^(?:open|check|show|go to)\s+(?:my\s+)?(?:mail|email|e-mail|inbox|mails|emails)(?:\s+app)?$/.test(t)) return [{ kind: 'open', app: 'outlook' }]
  if (/^(?:open|check|show|go to)\s+(?:my\s+)?gmail$/.test(t)) return [{ kind: 'open', app: 'https://mail.google.com' }]
  if ((m = t.match(/^(?:open|show|go to)\s+(?:my\s+|the\s+)?(downloads?|documents?|desktop|pictures|photos|music|videos|recycle bin|recent)(?:\s+folder|\s+files)?$/))) return [{ kind: 'open', app: FOLDERS[m[1]] }]

  // Writing: the built-in AI drafts it and it is typed where the cursor is.
  if (/^(?:write|draft|compose|create|type)\s+(?:me\s+)?(?:a|an|the|some|my)?\s*(?:short\s+|long\s+|formal\s+|polite\s+)?(letter|paragraph|essay|note|poem|story|summary|application|report|speech|caption|bio|description|cover letter|introduction|leave application|article|blog|post|answer|reply text|message text|points?|bullet points?|list|tweet|thank you note|invitation)\b/.test(t))
    return [{ kind: 'write', prompt: s }]

  // Media and search on any site or app.
  if ((m = s.match(/^play\s+(.+?)\s+(?:on|in)\s+youtube$/i))) return [{ kind: 'open', app: `https://www.youtube.com/results?search_query=${encodeURIComponent(m[1])}` }]
  if ((m = s.match(/^play\s+(.+?)\s+(?:on|in)\s+(.+)$/i))) return [toFront(m[2].toLowerCase()), wait(800), { kind: 'click', target: { name: 'Search', role: 'edit' } }, { kind: 'type', text: m[1] }, wait(1500), key('Enter')]
  if ((m = t.match(/^(?:what(?:'s| is)\s+the\s+|how(?:'s| is)\s+the\s+|show(?: me)?\s+the\s+)?weather(?:\s+(?:in|at|for)\s+(.+?))?(?:\s+today|\s+now|\s+tomorrow)?$/)))
    return [{ kind: 'open', app: `https://www.google.com/search?q=${encodeURIComponent(`weather ${m[1] ?? ''}`.trim())}` }]
  if ((m = t.match(/^set\s+(?:the\s+)?volume\s+(?:to|at)\s+(\d{1,3})\s*%?$/))) return [key('VolumeDown', 50), key('VolumeUp', Math.round(Math.min(100, Number(m[1])) / 2))]
  if (/^(?:increase|decrease|raise|lower|reduce|set|change|adjust)\s+(?:the\s+)?(?:screen\s+)?brightness|^brightness\s+(?:up|down)$/.test(t))
    return [{ kind: 'open', app: 'ms-settings:display' }, { kind: 'say', text: 'Brightness is on this page. Move the slider, or say "click Brightness".' }]

  // The PC itself. Shutting down always asks first (safety.ts).
  if ((m = t.match(/^(shut ?down|turn off|power off|restart|reboot|sleep|sign out|log ?off|log ?out)\s*(?:the\s+|my\s+|this\s+)?(?:pc|computer|laptop|system|windows)?$/))) {
    const what = /shut|turn|power/.test(m[1]) ? 'Shut down' : /restart|reboot/.test(m[1]) ? 'Restart' : m[1] === 'sleep' ? 'Sleep' : 'Sign out'
    return [key('Win+X'), wait(500), { kind: 'click', target: { name: 'Shut down or sign out' } }, wait(400), { kind: 'click', target: { name: what } }]
  }
  if (/^empty\s+(?:the\s+|my\s+)?recycle bin$/.test(t)) return [{ kind: 'open', app: 'shell:RecycleBinFolder' }, wait(1200), { kind: 'click', target: { name: 'Empty Recycle Bin' } }]
  if (/^(?:check for|install|get)\s+(?:windows\s+)?updates?$|^update windows$/.test(t)) return [{ kind: 'open', app: 'ms-settings:windowsupdate' }]
  if (/^(?:connect to|join)\s+(?:my\s+|a\s+|the\s+)?(?:wifi|wi-fi|network|internet)$/.test(t)) return [{ kind: 'open', app: 'ms-settings:network-wifi' }]
  if (/^(?:start\s+)?(?:record|recording)\s+(?:my\s+|the\s+)?screen$|^screen record(?:ing)?$/.test(t)) return [key('Win+Shift+R')]
  if ((m = t.match(/^remind me\s+(?:to\s+)?(.+?)(?:\s+(?:at|in|on)\s+(.+))?$/))) return [{ kind: 'open', app: 'ms-clock:' }, { kind: 'say', text: `Add an alarm${m[2] ? ` for ${m[2]}` : ''} named "${m[1]}" here.` }]

  // Files in File Explorer.
  if ((m = s.match(/^(?:create|make)\s+(?:a\s+)?new\s+folder(?:\s+(?:called|named)\s+(.+))?$/i))) return [key('Ctrl+Shift+N'), wait(600), ...(m[1] ? [{ kind: 'type', text: m[1] } as Action, key('Enter')] : [])]
  if ((m = s.match(/^rename\s+(?:this|it|the file|this file|this folder|the folder)\s+(?:to|as)\s+(.+)$/i))) return [key('F2'), wait(300), { kind: 'type', text: m[1] }, key('Enter')]
  if (/^delete\s+(?:this|it|the file|this file|this folder|the selected files?)$/.test(t)) return [key('Delete')]

  // Writing apps: the same keys in Word, Outlook, WordPad and most editors.
  if ((m = t.match(/^(?:change|set|make)\s+(?:the\s+)?font\s+size\s+(?:to\s+)?(\d{1,3})$/))) return [key('Ctrl+Shift+P'), wait(300), { kind: 'type', text: m[1] }, key('Enter')]
  if ((m = s.match(/^(?:change|set)\s+(?:the\s+)?font\s+(?:to\s+)?(.+)$/i))) return [key('Ctrl+Shift+F'), wait(300), { kind: 'type', text: m[1] }, key('Enter')]
  if (/^(?:center|centre)\s+align(?:\s+(?:this|it|the text))?$|^align\s+(?:this\s+|it\s+|the text\s+)?(?:to\s+the\s+)?(?:center|centre)$/.test(t)) return [key('Ctrl+E')]
  if (/^(?:left\s+align|align\s+(?:this\s+|it\s+)?(?:to\s+the\s+)?left)(?:\s+this|\s+it)?$/.test(t)) return [key('Ctrl+L')]
  if (/^(?:right\s+align|align\s+(?:this\s+|it\s+)?(?:to\s+the\s+)?right)(?:\s+this|\s+it)?$/.test(t)) return [key('Ctrl+R')]
  if (/^justify(?:\s+this|\s+it|\s+the text)?$/.test(t)) return [key('Ctrl+J')]
  if (/^(?:add|insert|new)\s+(?:a\s+)?(?:new\s+)?slide$/.test(t)) return [key('Ctrl+M')]
  if (/^(?:add|insert|create|new)\s+(?:a\s+)?(?:new\s+)?(?:sheet|worksheet)$/.test(t)) return [key('Shift+F11')]
  if (/^(?:sum|total|autosum|add up)\s+(?:this|the|these)?\s*(?:column|row|cells|numbers)?$/.test(t)) return [key('Alt+Shift+=')]
  if (/^(?:add\s+|turn on\s+|apply\s+)?filters?(?:\s+(?:to\s+)?(?:this|the)\s+(?:column|table|data))?$|^filter\s+(?:this|the)\s+(?:column|table|data)$/.test(t)) return [key('Ctrl+Shift+L')]
  if (/^(?:insert|add|make|create)\s+(?:a\s+)?chart$/.test(t)) return [key('Alt+F1')]

  // Mail and browser.
  if (/^(?:compose|write|start|new|create)\s+(?:a\s+)?(?:new\s+)?(?:mail|email|e-mail)$/.test(t)) return [{ kind: 'open', app: 'mailto:' }]
  if (/^attach\s+(?:a\s+)?(?:file|document|photo|picture)$/.test(t)) return [{ kind: 'click', target: { name: 'Attach' } }]
  if (/^bookmark\s+(?:this|the)?\s*(?:page|site|tab)?$/.test(t)) return [key('Ctrl+D')]
  if (/^(?:open|show)\s+(?:the\s+)?downloads\s+(?:in|on)\s+(?:the\s+)?(?:browser|chrome|edge|firefox)$/.test(t)) return [key('Ctrl+J')]
  if (/^(?:read|speak)\s+(?:the\s+)?(?:selected|highlighted)\s+(?:text|part)$/.test(t)) return [{ kind: 'read' }]

  if (/^(?:what can you do|help|what do you do|how do i use (?:you|this)|commands)$/.test(t))
    return [{ kind: 'say', text: 'I open any app, click and type in any window, split the screen, open chats, draft mails, write letters, search, control volume and media, open settings and files, and read the screen. Just say it as you would to a person.' }]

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
