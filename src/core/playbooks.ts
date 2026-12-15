export interface Playbook {
  id: string
  name: string
  /** Plain English, may contain {placeholders} that are asked for at run time. */
  text: string
  uses: number
  created: number
}

const PLACEHOLDER = /\{([a-z][a-z0-9 _-]{0,30})\}/gi

export function variables(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1]))]
}

export function fill(text: string, values: Record<string, string>): string {
  return text.replace(PLACEHOLDER, (all, k: string) => values[k] ?? all)
}

export function addPlaybook(list: Playbook[], name: string, text: string, now = Date.now()): Playbook[] {
  const n = name.trim()
  const t = text.trim()
  if (!n || !t) return list
  const rest = list.filter((p) => p.name.toLowerCase() !== n.toLowerCase())
  return [{ id: `${now}-${rest.length}`, name: n, text: t, uses: 0, created: now }, ...rest]
}

export function markUsed(list: Playbook[], id: string): Playbook[] {
  return list.map((p) => (p.id === id ? { ...p, uses: p.uses + 1 } : p))
}

/** A spoken or typed "run X" matches a saved playbook by name. */
export function findByName(list: Playbook[], said: string): Playbook | undefined {
  const s = said.toLowerCase().replace(/^(run|start|do|play|use)\s+(the\s+)?/, '').replace(/\s+(playbook|routine|workflow)$/, '').trim()
  return list.find((p) => p.name.toLowerCase() === s) ?? list.find((p) => s.length > 2 && p.name.toLowerCase().includes(s))
}
