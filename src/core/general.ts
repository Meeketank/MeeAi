import type { Action, ScreenInfo } from './types'
import { nameScore } from './locate'
import { actionable } from './session'

const VERB = /^(?:please\s+)?(?:click|press|hit|tap|choose|select|pick|do|use|go to|open|turn on|turn off|toggle|apply|enable|disable)\s+(?:on\s+)?(?:the\s+)?/i
const OFFICE = /^(winword|excel|powerpnt|outlook|onenote|olk|msaccess|mspub|visio)$/i

/**
 * For a sentence the rules do not know, look at the screen instead of a list of commands:
 * 1. a visible button, menu item, tab or link with that name is clicked;
 * 2. in Office, the app's own search box (Alt+Q) finds any command by name, in any version.
 * Anything else is left for the local model, or reported.
 */
export function screenFallback(screen: ScreenInfo): (clause: string) => Action[] | null {
  const controls = actionable(screen.controls)
  return (clause) => {
    const want = clause.replace(VERB, '').replace(/\s+(button|option|menu|tab|link|icon)$/i, '').trim()
    if (!want || want.length > 60) return null
    const best = controls.map((c) => ({ c, s: nameScore(c.name, want) })).sort((a, b) => b.s - a.s)[0]
    if (best && best.s >= 0.85) return [{ kind: 'click', target: { name: best.c.name } }]
    if (OFFICE.test(screen.process)) return [{ kind: 'key', combo: 'Alt+Q' }, { kind: 'wait', ms: 400 }, { kind: 'type', text: clause }, { kind: 'wait', ms: 900 }, { kind: 'key', combo: 'Enter' }]
    return null
  }
}
