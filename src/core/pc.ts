import type { Action } from './types'

const key = (combo: string): Action => ({ kind: 'key', combo })
const open = (app: string): Action => ({ kind: 'open', app })

const SETTINGS: Record<string, string> = {
  wifi: 'network-wifi', 'wi-fi': 'network-wifi', internet: 'network', network: 'network', bluetooth: 'bluetooth',
  display: 'display', screen: 'display', brightness: 'display', sound: 'sound', audio: 'sound', battery: 'batterysaver',
  power: 'powersleep', apps: 'appsfeatures', 'installed apps': 'appsfeatures', update: 'windowsupdate', 'windows update': 'windowsupdate',
  printers: 'printers', mouse: 'mousetouchpad', keyboard: 'typing', language: 'regionlanguage', time: 'dateandtime',
  date: 'dateandtime', storage: 'storagesense', notifications: 'notifications', privacy: 'privacy', camera: 'privacy-webcam',
  microphone: 'privacy-microphone', mic: 'privacy-microphone', speech: 'privacy-speech', volume: 'sound', 'default apps': 'defaultapps', startup: 'startupapps', 'night light': 'nightlight', wallpaper: 'personalization-background', background: 'personalization-background',
  themes: 'themes', 'dark mode': 'colors', colors: 'colors', vpn: 'network-vpn', hotspot: 'network-mobilehotspot', accounts: 'yourinfo',
}

/** Arithmetic only: digits, + - * / % ^ x and brackets. Anything else is not a sum. */
export function calc(expr: string): number | null {
  const e = expr.toLowerCase().replace(/\b(plus)\b/g, '+').replace(/\b(minus)\b/g, '-').replace(/\b(times|into|multiplied by)\b|×|(?<=\d)\s*x\s*(?=\d)/g, '*')
    .replace(/\b(divided by|by)\b|÷/g, '/').replace(/\bpercent of\b/g, '/100*').replace(/,/g, '').replace(/\^/g, '**').trim()
  if (!/^[\d\s+\-*/().%]+$/.test(e) || !/\d/.test(e)) return null
  try {
    const v = Function(`"use strict"; return (${e})`)() as unknown
    return typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 1e10) / 1e10 : null
  } catch { return null }
}

const enc = encodeURIComponent

/** A compose window, filled in but never sent: the person reads it and presses Send. */
export function draftMail(to: string, subject: string, body: string, where = ''): Action {
  const w = where.toLowerCase()
  if (w.includes('gmail')) return open(`https://mail.google.com/mail/?view=cm&fs=1&to=${enc(to)}&su=${enc(subject)}&body=${enc(body)}`)
  if (w.includes('outlook web') || w.includes('outlook.com') || w.includes('office')) return open(`https://outlook.office.com/mail/deeplink/compose?to=${enc(to)}&subject=${enc(subject)}&body=${enc(body)}`)
  return open(`mailto:${enc(to).replace(/%40/g, '@')}?subject=${enc(subject)}&body=${enc(body)}`)
}

/** Everyday PC jobs: sound, media, settings, files, mail, reading, sums, time. */
export function pcClause(s: string): Action[] | null {
  let m: RegExpMatchArray | null
  const t = s.toLowerCase().replace(/^(please|can you|could you|kindly)\s+/, '').replace(/\s+please$/, '').trim()

  if ((m = t.match(/^(?:turn|make)?\s*(?:the\s+)?(?:volume|sound)\s+(up|down|louder|quieter|higher|lower)(?:\s+(?:by\s+)?(\d+))?$/)) || (m = t.match(/^(?:volume|sound)\s+(up|down)$/)) || (m = t.match(/^(louder|quieter)$/)))
    return [{ kind: 'key', combo: /up|louder|higher/.test(m[1]) ? 'VolumeUp' : 'VolumeDown', times: Math.min(Math.ceil(Number(m[2] ?? 10) / 2), 50) }]
  if (/^(?:mute|unmute)(?:\s+(?:the\s+)?(?:sound|volume|audio|pc|computer))?$/.test(t)) return [key('VolumeMute')]
  if (/^(?:play|pause|resume|stop)\s+(?:the\s+)?(?:music|song|video|media|playback)$|^(?:play|pause)$/.test(t)) return [key('PlayPause')]
  if (/^(?:next|skip)\s+(?:song|track|video)$|^skip(?: this)?$/.test(t)) return [key('NextTrack')]
  if (/^(?:previous|last)\s+(?:song|track|video)$/.test(t)) return [key('PrevTrack')]
  if (/^lock\s+(?:the\s+|my\s+)?(?:pc|computer|screen|laptop)$/.test(t)) return [key('Win+L')]
  if (/^(?:take\s+a\s+)?(?:screenshot|screen shot|snip|snapshot)(?:\s+of\s+(?:the\s+)?screen)?$|^capture\s+(?:the\s+)?screen$/.test(t)) return [key('Win+Shift+S')]
  if (/^(?:minimi[sz]e|hide)\s+(?:all|everything|all windows)$/.test(t)) return [key('Win+D')]
  if (/^(?:open\s+)?(?:the\s+)?(?:emoji|emojis)(?:\s+(?:panel|picker|keyboard))?$/.test(t)) return [key('Win+.')]
  if (/^(?:open\s+)?(?:the\s+)?clipboard(?:\s+history)?$/.test(t)) return [key('Win+V')]
  if (/^(?:open\s+)?(?:the\s+)?(?:notification|action)\s+(?:center|centre|panel)$/.test(t)) return [key('Win+N')]
  if (/^(?:open\s+)?(?:the\s+)?(?:task view|all windows)$/.test(t)) return [key('Win+Tab')]
  if (/^(?:open\s+)?(?:the\s+)?run(?:\s+box|\s+dialog)?$/.test(t)) return [key('Win+R')]
  if (/^(?:open\s+)?(?:the\s+)?(?:start(?:\s+menu)?|windows\s+menu)$/.test(t)) return [key('Win')]
  if (/^(?:open\s+)?(?:file explorer|my files|this pc|my computer)$/.test(t)) return [key('Win+E')]
  if ((m = t.match(/^(?:open\s+|show\s+|go to\s+)?(?:the\s+)?(.+?)\s+settings?$/)) && SETTINGS[m[1]]) return [open(`ms-settings:${SETTINGS[m[1]]}`)]
  // "open mic setting in windows settings app": a settings topic named anywhere in a sentence about settings.
  if (/\bsettings?\b/.test(t) && /^(?:open|show|go to|take me to|check|change)\b/.test(t)) {
    const topic = Object.keys(SETTINGS).sort((a, b) => b.length - a.length).find((k) => new RegExp(`\\b${k}\\b`).test(t))
    if (topic) return [open(`ms-settings:${SETTINGS[topic]}`)]
    if (/^(?:open|show|go to)\s+(?:the\s+)?(?:windows\s+)?settings?(?:\s+app)?$/.test(t)) return [open('ms-settings:')]
  }
  if ((m = t.match(/^turn\s+(?:on|off)\s+(?:the\s+)?(wifi|wi-fi|bluetooth|night light|dark mode|hotspot)$/))) return [open(`ms-settings:${SETTINGS[m[1]]}`)]
  if ((m = s.match(/^(?:find|search(?:\s+for)?|look for)\s+(?:the\s+|my\s+)?(?:files?|documents?|folders?|pdfs?|photos?)\s+(?:named\s+|called\s+|for\s+|with\s+)?["“']?(.+?)["”']?$/i)) ||
      (m = s.match(/^(?:find|search(?:\s+for)?|look for)\s+["“']?(.+?)["”']?\s+(?:on|in)\s+(?:my\s+|this\s+|the\s+)?(?:pc|computer|laptop|files|drive)$/i)))
    return [open(`search-ms:query=${enc(m[1].trim())}`)]
  if (/^(?:set\s+(?:an?\s+)?)?(?:timer|alarm|stopwatch)(?:\s+.*)?$/.test(t) && /^(?:set|timer|alarm|stopwatch)/.test(t)) return [open('ms-clock:')]

  // Mail: "draft a mail to ravi@x.com about Friday saying the deck is ready" (opened, never sent).
  if ((m = s.match(/^(?:draft|write|compose|send|create|prepare|make)\s+(?:me\s+)?(?:an?\s+|the\s+)?(?:new\s+|short\s+|quick\s+)?(?:e-?mail|mail|message)\s*(.*)$/i))) {
    let rest = m[1]
    const where = (rest.match(/\s+(?:in|on|using|with)\s+(gmail|outlook(?:\s+web|\.com)?|office)\b/i) ?? [])[1] ?? ''
    rest = rest.replace(/\s+(?:in|on|using|with)\s+(gmail|outlook(?:\s+web|\.com)?|office)\b/i, '')
    const to = (rest.match(/\bto\s+([^\s,]+(?:\s*,\s*[^\s,]+@[^\s,]+)*)/i) ?? [])[1] ?? ''
    // The subject is named before the message words; "saying asking about the weather" is all message.
    const head = rest.split(/\s+(?:saying|that says|with body|body|message|and say|telling|writing|and write|with (?:the )?text|stating)\b/i)[0]
    const subject = (head.match(/\b(?:about|subject|regarding|re|titled)\s*:?\s+(.+)$/i) ?? [])[1] ?? ''
    const body = (rest.match(/\b(?:saying|that says|with body|body|message|and say|telling (?:them|him|her)|writing|and write|with (?:the )?text|stating)\s*:?\s+(.+)$/i) ?? [])[1] ?? ''
    return [draftMail(to, subject.trim(), body.trim().replace(/^(?:that\s+)/i, ''), where)]
  }

  if (/^(?:read|read out|read aloud)\s+(?:this|it|the screen|the page|this page|everything|what'?s on (?:the )?screen|out loud|aloud)$|^what(?:'s| is) on (?:the |my )?screen\??$|^read$/.test(t)) return [{ kind: 'read' }]
  if ((m = s.match(/^(?:scroll\s+(?:down\s+)?(?:until|till|to)\s+(?:you\s+)?(?:see|find|reach)?\s*|keep scrolling (?:until|till) (?:you )?(?:see|find)\s+|look for\s+)(?:the\s+)?["“']?(.+?)["”']?$/i)))
    return [{ kind: 'annotate', target: { name: m[1] }, label: m[1], seek: true }]
  if (/^what(?:'s| is)\s+(?:the\s+)?time(?: now)?\??$|^time\??$/.test(t)) return [{ kind: 'say', text: `It is ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` }]
  if (/^what(?:'s| is)\s+(?:the\s+|today'?s\s+)?(?:date|day)(?: today)?\??$/.test(t)) return [{ kind: 'say', text: `Today is ${new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.` }]
  if ((m = t.match(/^(?:what(?:'s| is)|calculate|compute|how much is)\s+(.+?)\??$/))) {
    const v = calc(m[1])
    if (v !== null) return [{ kind: 'say', text: `${m[1].trim()} = ${v.toLocaleString()}` }]
  }
  return null
}
