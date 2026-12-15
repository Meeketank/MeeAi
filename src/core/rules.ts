import type { Action, Verdict } from './types'
import { describe } from './safety'

export interface Rule {
  text: string
  kind: 'block' | 'confirm' | 'note'
  words: string[]
  /** Alternatives; each is a list of word groups that must all appear (any synonym in a group). */
  all: string[][][]
}

const STOP = new Set(['karne', 'karo', 'ko', 'se', 'ka', 'ki', 'ke', 'kuch', 'bhi', 'करने', 'को', 'a', 'an', 'the', 'any', 'anything', 'my', 'me', 'to', 'of', 'without', 'with', 'approval', 'permission', 'asking', 'first', 'my', 'before', 'ever', 'ask', 'on', 'in', 'it', 'them', 'files', 'file', 'and', 'or', 'i', 'you', 'please', 'always'])

/** Verbs that say nothing about which action is meant ("never touch passwords"). */
const VAGUE = new Set(['touch', 'do', 'use', 'go', 'open', 'click', 'karo', 'kar'])

const SYNONYMS: Record<string, string[]> = {
  delete: ['delete', 'remove', 'erase', 'discard', 'hatao', 'mitao', 'हटाओ', 'मिटाओ'],
  send: ['send', 'submit', 'post', 'reply', 'forward', 'bhejo', 'bhejna', 'भेजो', 'भेजें'],
  email: ['email', 'mail'],
  pay: ['pay', 'payment', 'purchase', 'buy', 'checkout', 'order'],
  overwrite: ['overwrite', 'replace', 'save'],
}

function expand(word: string): string[] {
  for (const group of Object.values(SYNONYMS)) if (word.length > 2 && group.some((g) => g.startsWith(word) || word.startsWith(g))) return group
  return [word]
}

/** Turns plain-English lines into rules. "Ask before deleting" asks; "Never send" blocks; anything else is a note. */
export function parseRules(text: string): Rule[] {
  const rules: Rule[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const lower = line.toLowerCase().replace(/[.!]+$/, '')
    let kind: Rule['kind'] = 'note'
    let rest = ''
    let m: RegExpMatchArray | null
    if ((m = lower.match(/^(?:never|do not|don't|dont)\s+(.*)$/))) { kind = 'block'; rest = m[1] }
    else if ((m = lower.match(/^(?:ask|check|confirm)(?: with me)?\s+before\s+(.*)$/))) { kind = 'confirm'; rest = m[1] }
    else if ((m = lower.match(/^(?:always )?ask me (?:before|first before)\s+(.*)$/))) { kind = 'confirm'; rest = m[1] }
    else if ((m = lower.match(/^(.*?)\s+(?:karne\s+)?(?:se\s+pehle|से\s+पहले)\s+(?:pucho|puchna|poochho|puchiye|पूछो|पूछना|पूछिए)$/))) { kind = 'confirm'; rest = m[1] }
    else if (/(?:^|\s)(?:mat|मत|kabhi\s+nahi|कभी\s+नहीं|na\s+karo|ना\s+करो)(?:\s|$)/.test(lower)) { kind = 'block'; rest = lower.replace(/(?:^|\s)(?:kabhi|कभी|mat|मत|nahi|नहीं|na|ना)(?=\s|$)/g, ' ') }
    if (kind === 'block' && /without (my )?(approval|permission|asking)|bina\s+puche|बिना\s+पूछे/.test(lower)) kind = 'confirm'
    // "passwords or banking pages": either alternative; within one, every word must apply.
    const all = rest.split(/\s+(?:or|ya|या)\s+|,\s*/).map((alt) => alt
      .split(/[^a-z0-9\u0900-\u097F]+/)
      .filter((w) => w && !STOP.has(w) && !VAGUE.has(w))
      .map((w) => expand(w.replace(/(ing|ed|s)$/, ''))))
      .filter((alt) => alt.length)
    rules.push({ text: line, kind, words: [...new Set(all.flat(2))], all })
  }
  return rules
}

export function checkRules(rules: Rule[], a: Action): Verdict | null {
  const hay = describe(a).toLowerCase() + ' ' + (a.kind === 'type' ? a.text.toLowerCase() : '')
  let result: Verdict | null = null
  for (const r of rules) {
    if (r.kind === 'note' || r.all.length === 0) continue
    if (!r.all.some((alt) => alt.every((group) => group.some((w) => hay.includes(w))))) continue
    if (r.kind === 'block') return { risk: 'blocked', reason: `Your rule: "${r.text}"` }
    result = { risk: 'confirm', reason: `Your rule: "${r.text}"` }
  }
  return result
}

/** Rules a person wrote that are not enforceable by matching, shown to the planner as guidance. */
export function notes(rules: Rule[]): string[] {
  return rules.filter((r) => r.kind === 'note').map((r) => r.text)
}
