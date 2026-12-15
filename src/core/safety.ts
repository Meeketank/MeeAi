import type { Action, ScreenInfo, Verdict } from './types'

const IRREVERSIBLE = /\b(shut down|shutdown|restart|sign out|log off|delete|remove|erase|wipe|format|uninstall|empty|discard|permanently|shred|overwrite|reset|recycle bin|trash|bin)\b|हटाएं|हटाओ|मिटाएं|डिलीट/i
const OUTWARD = /\b(call|video call|voice call|send|submit|post|publish|reply|forward|share|upload|tweet|email|mail)\b|भेजें|भेजो|शेयर/i
const MONEY = /\b(pay|payment|purchase|buy|checkout|order|transfer|donate|subscribe|place order|confirm order|withdraw|invest)\b|भुगतान|खरीदें|ऑर्डर/i
const SENSITIVE_WINDOW = /(पासवर्ड|लॉग इन|लॉगिन|बैंक|password|passcode|sign in|log ?in|banking|netbanking|bank|upi|payment|card number|cvv|otp|two-factor|2fa|credential|vault|keychain|wallet)/i
const DANGEROUS_KEYS = /^(shift\+delete|ctrl\+shift\+delete|alt\+f4|ctrl\+alt\+delete)$/i
const RISKY_SHELL = /\b(rm\s+-rf|del\s+\/|rmdir|format\s+[a-z]:|shutdown|reg\s+delete|diskpart|remove-item)\b/i

function norm(combo: string): string {
  return combo.toLowerCase().replace(/\s+/g, '')
}

export function describe(a: Action): string {
  switch (a.kind) {
    case 'open': {
      const to = decodeURIComponent((a.app.match(/^mailto:([^?]*)|[?&]to=([^&]*)/) ?? []).slice(1).find(Boolean) ?? '')
      if (/^mailto:|mail\.google\.com\/mail\/\?view=cm|outlook\.office\.com\/mail\/deeplink\/compose/.test(a.app)) return `open a mail draft${to ? ` to ${to}` : ''} (not sent)`
      return `open ${a.app}${a.in ? ` in ${a.in}` : ''}`
    }
    case 'click': return `${a.double ? 'double-click' : a.button === 'right' ? 'right-click' : 'click'} ${a.target.name ?? (a.target.mark !== undefined ? `number ${a.target.mark}` : 'a control')}`
    case 'type': return `type "${a.text.length > 60 ? a.text.slice(0, 57) + '...' : a.text}"`
    case 'key': return `press ${a.combo}${(a.times ?? 1) > 1 ? ` ${a.times} times` : ''}`
    case 'scroll': return `scroll ${a.dy > 0 ? 'down' : 'up'}`
    case 'wait': return `wait ${Math.round(a.ms / 100) / 10}s`
    case 'annotate': return `${a.seek ? 'scroll to' : 'point at'} ${a.target.name ?? 'a control'}`
    case 'say': return `say "${a.text}"`
    case 'read': return 'read the screen aloud'
    case 'switch': return `switch to ${a.app}`
    case 'marks': return a.show ? 'show numbers on controls' : 'hide the numbers'
    case 'drag': return `drag ${a.from.name ?? 'an item'} to ${a.to.name ?? 'a place'}`
    case 'write': return `write ${a.prompt.replace(/^(?:write|draft|compose|create)\s+/i, '')}`
  }
}

/**
 * Built-in guard rails. These run before every action and cannot be switched off.
 * Custom rules (rules.ts) can only make them stricter.
 */
export function assess(a: Action, screen: ScreenInfo): Verdict {
  if (a.kind === 'say' || a.kind === 'wait' || a.kind === 'annotate' || a.kind === 'marks') return { risk: 'safe', reason: '' }

  const sensitiveScreen = SENSITIVE_WINDOW.test(screen.windowTitle)
  if (sensitiveScreen && a.kind !== 'scroll') {
    return { risk: 'blocked', reason: `"${screen.windowTitle}" looks like a password, login or banking screen. Please do this part yourself.` }
  }

  if (a.kind === 'type') {
    const focused = screen.controls.find((c) => c.password)
    if (focused) return { risk: 'blocked', reason: 'A password field is on screen. I never type into those.' }
    if (RISKY_SHELL.test(a.text)) return { risk: 'confirm', reason: 'This text looks like a command that can remove data.' }
    return { risk: 'safe', reason: '' }
  }

  if (a.kind === 'key') {
    if (DANGEROUS_KEYS.test(norm(a.combo))) return { risk: 'confirm', reason: `${a.combo} can close things or delete data without a bin.` }
    return { risk: 'safe', reason: '' }
  }

  if (a.kind === 'click') {
    const name = a.target.name ?? ''
    const hit = screen.controls.find((c) => c.password && c.name === name)
    if (hit) return { risk: 'blocked', reason: 'That is a password field.' }
    if (IRREVERSIBLE.test(name)) return { risk: 'confirm', reason: `"${name}" may delete or change something permanently.` }
    if (OUTWARD.test(name)) return { risk: 'confirm', reason: `"${name}" sends something to other people.` }
    if (MONEY.test(name)) return { risk: 'confirm', reason: `"${name}" involves money or an order.` }
  }

  if (a.kind === 'drag') {
    const to = a.to.name ?? ''
    if (IRREVERSIBLE.test(to)) return { risk: 'confirm', reason: `Dropping onto "${to}" may delete something.` }
    if (OUTWARD.test(to)) return { risk: 'confirm', reason: `Dropping onto "${to}" may send or share it.` }
  }

  if (a.kind === 'open' && RISKY_SHELL.test(a.app)) return { risk: 'confirm', reason: 'That is a risky command.' }
  return { risk: 'safe', reason: '' }
}
