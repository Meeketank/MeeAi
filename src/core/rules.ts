import type { Action, Verdict } from './types'
import { describe } from './safety'

export interface Rule {
  text: string
  kind: 'block' | 'confirm' | 'note'
  words: string[]
}

const STOP = new Set(['a', 'an', 'the', 'any', 'anything', 'my', 'me', 'to', 'of', 'without', 'with', 'approval', 'permission', 'asking', 'first', 'my', 'before', 'ever', 'ask', 'on', 'in', 'it', 'them', 'files', 'file', 'and', 'or', 'i', 'you', 'please', 'always'])

const SYNONYMS: Record<string, string[]> = {
  delete: ['delete', 'remove', 'erase', 'discard'],
  send: ['send', 'submit', 'post', 'reply', 'forward'],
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
    if (kind === 'block' && /without (my )?(approval|permission|asking)/.test(lower)) kind = 'confirm'
    const words = rest
      .split(/[^a-z0-9]+/)
      .filter((w) => w && !STOP.has(w))
      .map((w) => w.replace(/(ing|ed|s)$/, ''))
      .flatMap(expand)
    rules.push({ text: line, kind, words: [...new Set(words)] })
  }
  return rules
}

export function checkRules(rules: Rule[], a: Action): Verdict | null {
  const hay = describe(a).toLowerCase() + ' ' + (a.kind === 'type' ? a.text.toLowerCase() : '')
  let result: Verdict | null = null
  for (const r of rules) {
    if (r.kind === 'note' || r.words.length === 0) continue
    if (!r.words.some((w) => hay.includes(w))) continue
    if (r.kind === 'block') return { risk: 'blocked', reason: `Your rule: "${r.text}"` }
    result = { risk: 'confirm', reason: `Your rule: "${r.text}"` }
  }
  return result
}

/** Rules a person wrote that are not enforceable by matching, shown to the planner as guidance. */
export function notes(rules: Rule[]): string[] {
  return rules.filter((r) => r.kind === 'note').map((r) => r.text)
}
