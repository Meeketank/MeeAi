import type { Action, Control } from './types'

/** Edit distance, capped for speed. Used to forgive small typos and speech errors in control names. */
export function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 3) return 99
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      // Swapped neighbours ("exprot") count as one slip, which is how people and recognisers err.
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  return d[a.length][b.length]
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim()
const words = (s: string) => norm(s).split(' ').filter(Boolean)

/** How well a visible name matches what the person said, from 0 to 1. */
export function nameScore(name: string, want: string): number {
  const n = norm(name), w = norm(want)
  if (!n || !w) return 0
  if (n === w) return 1
  if (n.startsWith(w + ' ') || n.startsWith(w)) return 0.85
  const nw = words(n), ww = words(w)
  const overlap = ww.filter((x) => nw.includes(x)).length / ww.length
  if (overlap === 1) return 0.75
  const fuzzy = distance(n, w)
  if (fuzzy <= Math.max(1, Math.floor(w.length / 5))) return 0.7
  if (n.includes(w)) return 0.6
  return overlap * 0.5
}

const CLICKABLE = new Set(['button', 'menuitem', 'link', 'tabitem', 'listitem', 'checkbox', 'radio', 'treeitem', 'combobox', 'image'])

export function roleFit(role: string, kind: Action['kind']): number {
  if (kind === 'click') return CLICKABLE.has(role) ? 0.12 : role === 'text' || role === 'ocr' ? 0 : 0.04
  if (kind === 'type') return role === 'edit' ? 0.15 : 0
  return 0
}

export interface Candidate { control: Control; score: number }
export interface Located { best: Control | null; confidence: number; ambiguous: Candidate[]; candidates: Candidate[] }

/**
 * Picks the control a person meant from everything on screen, using several signals
 * (name, role, enabled state, what worked before) and says how sure it is.
 * When two different controls score nearly the same, it reports them instead of guessing.
 */
export function locate(controls: Control[], want: string, kind: Action['kind'], learned: (c: Control) => number = () => 0, role?: string): Located {
  const cands: Candidate[] = []
  for (const c of controls) {
    const ns = nameScore(c.name, want)
    if (ns < 0.45) continue
    let score = ns + roleFit(c.role, kind) + learned(c) + (role && c.role === role ? 0.2 : 0)
    if (c.enabled === false) score -= 0.4
    if (c.password) score -= 1
    cands.push({ control: c, score })
  }
  cands.sort((a, b) => b.score - a.score || a.control.w * a.control.h - b.control.w * b.control.h)
  if (!cands.length) return { best: null, confidence: 0, ambiguous: [], candidates: [] }
  const top = cands[0]
  const far = (a: Control, b: Control) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > 24
  // Same name and role in different places is a real ambiguity; a label sitting on its own button is not.
  const close = cands.filter((c, i) => i > 0 && top.score - c.score < 0.08 && far(c.control, top.control) && c.control.role === top.control.role)
  const confidence = Math.max(0, Math.min(1, top.score / 1.12))
  return { best: top.control, confidence, ambiguous: close.length ? [top, ...close].slice(0, 5) : [], candidates: cands.slice(0, 8) }
}
