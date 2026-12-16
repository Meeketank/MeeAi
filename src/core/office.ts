import type { Action } from './types'

/**
 * App know-how for Excel, Word, PowerPoint and browsers. Each command becomes the keyboard
 * route a power user would take, because shortcuts and ribbon key tips are stable across
 * versions and languages, while button positions are not. Every step is still checked on screen.
 */

const key = (combo: string): Action => ({ kind: 'key', combo })
const type = (text: string): Action => ({ kind: 'type', text })
const pause = (ms = 350): Action => ({ kind: 'wait', ms })
/** Ribbon key tips: Alt, then letters one by one (Alt H O I = AutoFit column width). */
const tips = (...letters: string[]): Action[] => [key('Alt'), pause(250), ...letters.flatMap((l) => [key(l), pause(120)])]

const CELL = /^[a-z]{1,3}\d{1,7}$/i
const RANGE = /^([a-z]{1,3}\d{1,7})\s*(?::|to|se|से|till|until|-)\s*([a-z]{1,3}\d{1,7})$/i
const unq = (s: string) => s.trim().replace(/^["“'](.*)["”']$/, '$1')

function range(s: string): string | null {
  const t = s.trim().replace(/^(?:cells?|range)\s+/i, '')
  if (CELL.test(t)) return t.toUpperCase()
  const m = t.match(RANGE)
  return m ? `${m[1]}:${m[2]}`.toUpperCase() : null
}

const goTo = (ref: string): Action[] => [key('Ctrl+G'), pause(400), type(ref), key('Enter'), pause(200)]

const FN: Record<string, string> = { sum: 'SUM', total: 'SUM', average: 'AVERAGE', mean: 'AVERAGE', avg: 'AVERAGE', count: 'COUNT', max: 'MAX', maximum: 'MAX', highest: 'MAX', min: 'MIN', minimum: 'MIN', lowest: 'MIN' }

/** "an exact URL-safe query": letters, digits and a few marks; anything else is dropped rather than escaped. */
const q = (s: string) => unq(s).replace(/[^\p{L}\p{N} ._-]/gu, '').trim().replace(/\s+/g, '+')

const SITES: Record<string, (x: string) => string> = {
  google: (x) => `https://www.google.com/search?q=${x}`,
  youtube: (x) => `https://www.youtube.com/results?search_query=${x}`,
  wikipedia: (x) => `https://en.wikipedia.org/w/index.php?search=${x}`,
  amazon: (x) => `https://www.amazon.in/s?k=${x}`,
  flipkart: (x) => `https://www.flipkart.com/search?q=${x}`,
  github: (x) => `https://github.com/search?q=${x}`,
  bing: (x) => `https://www.bing.com/search?q=${x}`,
  maps: (x) => `https://www.google.com/maps/search/${x}`,
}

export function officeClause(raw: string): Action[] | null {
  const s = raw.trim().replace(/[.!]+$/, '')
  let m: RegExpMatchArray | null

  // Browser
  if ((m = s.match(/^(?:find|switch to|go to|open)\s+(?:the\s+)?(.+?)\s+tab$/i)) || (m = s.match(/^(?:find|search)\s+(?:the\s+)?tab\s+(?:for\s+|named\s+|called\s+)?(.+)$/i)))
    return [key('Ctrl+Shift+A'), pause(500), type(unq(m[1])), pause(300), key('Enter')]
  if ((m = s.match(/^(?:search|find|look)\s+(?:for\s+)?(.+?)\s+(?:on|in|inside)\s+(?:this|the)\s+(?:page|tab|site|document|doc|sheet|file|website)$/i)) ||
      (m = s.match(/^(?:find|search)\s+(?:in|inside|on)\s+(?:this\s+|the\s+)?(?:page|tab|document|sheet)\s+(?:for\s+)?(.+)$/i)))
    return [key('Ctrl+F'), pause(400), type(unq(m[1])), key('Enter')]
  if ((m = s.match(/^(?:search|look up|find)\s+(?:for\s+)?(.+?)\s+(?:on|in)\s+(google|youtube|wikipedia|amazon|flipkart|github|bing|maps)$/i)))
    return [{ kind: 'open', app: SITES[m[2].toLowerCase()](q(m[1])) }]
  if ((m = s.match(/^(?:search|look up)\s+(?:on\s+)?(google|youtube|wikipedia|amazon|flipkart|github|bing|maps)\s+(?:for\s+)?(.+)$/i)))
    return [{ kind: 'open', app: SITES[m[1].toLowerCase()](q(m[2])) }]
  // Any other site: a web search limited to it ("search usb hubs on croma", "find flights on makemytrip.com").
  if ((m = s.match(/^(?:search|look up|find)\s+(?:for\s+)?(.+?)\s+(?:on|in)\s+([a-z0-9-]+(?:\.[a-z0-9-]+)*)$/i)) && !/^(?:this|the|my|it|page|tab|pc|computer|excel|word|powerpoint|notepad|outlook|files?|folder|drive|chrome|edge|firefox|brave|opera|vivaldi|browser)$/i.test(m[2]))
    return [{ kind: 'open', app: SITES.google(`${q(m[1])}+site%3A${(m[2].includes('.') ? m[2] : `${m[2]}.com`).toLowerCase()}`) }]
  if ((m = s.match(/^(?:go to|open|visit)\s+(?:the\s+)?(?:website\s+|site\s+)?((?:https?:\/\/)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[\w./-]*)?)$/i)))
    return [{ kind: 'open', app: m[1].startsWith('http') ? m[1] : `https://${m[1]}` }]

  // A times table, one line per row from the cell named (or where the cursor is): "write the table of 2 starting from cell a1".
  if ((m = s.match(/^(?:write|type|make|create|put|enter|add|give)\s+(?:me\s+)?(?:the\s+|a\s+)?(?:multiplication\s+|times\s+)?table\s+(?:of|for)\s+(\d{1,4})(?:\s+(?:up\s+)?(?:to|till)\s+(\d{1,3}))?(?:\s+(?:starting\s+)?(?:from|at|in|on)\s+(?:cell\s+)?([a-z]{1,3}\d{1,7}))?$/i))) {
    const n = Number(m[1]), upto = Math.min(Number(m[2] ?? 10), 100)
    const rows = Array.from({ length: upto }, (_, i) => [type(`${n} x ${i + 1} = ${n * (i + 1)}`), key('Enter')]).flat()
    return [...(m[3] ? goTo(m[3].toUpperCase()) : []), ...rows]
  }

  // Excel
  if ((m = s.match(/^(?:go to|select|jump to)\s+(?:cell\s+|range\s+)?(.+)$/i)) && range(m[1])) return goTo(range(m[1])!)
  if ((m = s.match(/^(?:put\s+|write\s+|add\s+)?(?:the\s+)?(sum|total|average|mean|avg|count|max|maximum|highest|min|minimum|lowest)\s+(?:of\s+)?(.+?)\s+(?:in|into|at)\s+(?:cell\s+)?([a-z]{1,3}\d{1,7})$/i)) && range(m[2]))
    return [...goTo(m[3].toUpperCase()), type(`=${FN[m[1].toLowerCase()]}(${range(m[2])})`), key('Enter')]
  if ((m = s.match(/^(?:type|write|put|enter)\s+(.+?)\s+(?:in|into|at)\s+(?:cell\s+)?([a-z]{1,3}\d{1,7})$/i)))
    return [...goTo(m[2].toUpperCase()), type(unq(m[1])), key('Enter')]
  if ((m = s.match(/^(?:enter|make|create|type)\s+(?:a\s+)?table\s*:?\s*(.+)$/i)))
    return tableActions(m[1])
  if (/^(?:make|insert|create|add)\s+(?:a\s+)?chart$/i.test(s)) return [key('Alt+F1')]
  if (/^(?:auto ?fit|fit)\s+(?:the\s+)?columns?$/i.test(s)) return [key('Ctrl+A'), ...tips('H', 'O', 'I')]
  if (/^(?:add|turn on|apply)\s+(?:a\s+)?filters?$/i.test(s)) return [key('Ctrl+Shift+L')]
  if (/^sort\s+(?:a to z|ascending|smallest to largest)$/i.test(s)) return tips('A', 'S', 'A')
  if (/^sort\s+(?:z to a|descending|largest to smallest)$/i.test(s)) return tips('A', 'S', 'D')
  if (/^freeze\s+(?:the\s+)?top\s+row$/i.test(s)) return tips('W', 'F', 'R')
  if (/^insert\s+(?:a\s+)?row$/i.test(s)) return [key('Shift+Space'), key('Ctrl+Shift+Plus')]
  if (/^insert\s+(?:a\s+)?column$/i.test(s)) return [key('Ctrl+Space'), key('Ctrl+Shift+Plus')]
  if (/^(?:new|add|insert)\s+(?:a\s+)?(?:sheet|worksheet)$/i.test(s)) return [key('Shift+F11')]

  // Word and any text editor
  if ((m = s.match(/^(?:add|make|write|type)\s+(?:a\s+)?heading\s+(.+)$/i))) return [type(unq(m[1])), key('Home'), key('Shift+End'), key('Ctrl+Alt+1'), key('End'), key('Enter')]
  if ((m = s.match(/^(?:add|make|write|type)\s+(?:a\s+)?(?:sub ?heading|subtitle)\s+(.+)$/i))) return [type(unq(m[1])), key('Home'), key('Shift+End'), key('Ctrl+Alt+2'), key('End'), key('Enter')]
  if ((m = s.match(/^replace\s+(.+?)\s+with\s+(.+)$/i))) return [key('Ctrl+H'), pause(500), type(unq(m[1])), key('Alt+I'), type(unq(m[2])), key('Alt+A'), pause(400), key('Esc')]
  if (/^(?:new|next)\s+(?:line|paragraph)$/i.test(s)) return [key('Enter')]
  if (/^(?:bullet|bulleted)\s+list$|^(?:start|add)\s+(?:a\s+)?bullet(?:ed)?\s+list$/i.test(s)) return [key('Ctrl+Shift+L')]
  if (/^(?:bold|make (?:it|this) bold)$/i.test(s)) return [key('Ctrl+B')]
  if (/^(?:italic|make (?:it|this) italic)$/i.test(s)) return [key('Ctrl+I')]
  if (/^(?:underline|underline (?:it|this))$/i.test(s)) return [key('Ctrl+U')]
  if (/^(?:centre|center)\s*(?:it|this|align|text|the text)?$/i.test(s)) return [key('Ctrl+E')]
  if (/^(?:select|highlight)\s+(?:the\s+)?(?:line|this line)$/i.test(s)) return [key('Home'), key('Shift+End')]
  if (/^(?:select|highlight)\s+(?:the\s+)?(?:word|previous word)$/i.test(s)) return [key('Ctrl+Shift+Left')]
  if ((m = s.match(/^save\s+(?:it\s+|this\s+)?as\s+(.+)$/i))) return [key('F12'), pause(900), type(unq(m[1])), key('Enter')]

  // PowerPoint: placeholders are found by their own visible names, so this works on any layout.
  if (/^(?:new|add|insert)\s+(?:a\s+)?slide$/i.test(s)) return [key('Ctrl+M')]
  if ((m = s.match(/^(?:slide\s+)?title\s+(?:is\s+)?(.+)$/i)) || (m = s.match(/^(?:set|add|write)\s+(?:the\s+)?(?:slide\s+)?title\s+(?:to\s+)?(.+)$/i)))
    return [{ kind: 'click', target: { name: 'Click to add title' } }, type(unq(m[1])), key('Esc')]
  if ((m = s.match(/^(?:slide\s+)?(?:text|points?|body)\s+(.+)$/i)) || (m = s.match(/^(?:add|write)\s+(?:slide\s+)?(?:text|points?|bullets?)\s+(.+)$/i)))
    return [{ kind: 'click', target: { name: 'Click to add text' } }, ...unq(m[1]).split(/\s*;\s*|\s*\|\s*/).flatMap((p, i) => (i ? [key('Enter'), type(p)] : [type(p)])), key('Esc')]
  if (/^(?:start|play|begin)\s+(?:the\s+)?(?:slide ?show|presentation)$/i.test(s)) return [key('F5')]
  if (/^next slide$/i.test(s)) return [key('PageDown')]
  if (/^previous slide$/i.test(s)) return [key('PageUp')]
  return null
}

/** "Month, Amount; Jan, 1200; Feb, 900": rows split by ; or new lines, cells by commas. Values are typed exactly as given. */
export function tableActions(spec: string): Action[] {
  const rows = spec.split(/\s*;\s*|\n/).map((r) => r.split(/\s*,\s*|\t/).map((c) => unq(c))).filter((r) => r.some(Boolean))
  const out: Action[] = []
  for (const r of rows) {
    r.forEach((c, i) => { if (i) out.push(key('Tab')); if (c) out.push(type(c)) })
    out.push(key('Enter'))
  }
  return out
}
