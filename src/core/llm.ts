import type { Action } from './types'

/** The planner may only talk to a server on this same PC. Anything else is refused. */
export function isLoopback(url: string): boolean {
  try {
    const h = new URL(url).hostname
    return h === '127.0.0.1' || h === 'localhost' || h === '[::1]'
  } catch { return false }
}

const SYSTEM = `You turn one instruction into a JSON array of steps for a Windows PC. Reply with JSON only.
Step shapes: {"kind":"open","app":string} {"kind":"click","target":{"name":string}} {"kind":"type","text":string}
{"kind":"key","combo":"Ctrl+S"} {"kind":"scroll","dy":number} {"kind":"wait","ms":number} {"kind":"say","text":string}
Use short steps. Never invent passwords. Do not include steps that were not asked for.`

const KINDS = new Set(['open', 'click', 'type', 'key', 'scroll', 'wait', 'annotate', 'say'])

/** Keeps only well-formed steps so a confused model cannot smuggle in anything else. */
export function validate(raw: unknown): Action[] {
  if (!Array.isArray(raw)) return []
  const out: Action[] = []
  for (const r of raw.slice(0, 40)) {
    if (!r || typeof r !== 'object' || !KINDS.has((r as { kind: string }).kind)) continue
    const a = r as Record<string, any>
    switch (a.kind) {
      case 'open': if (typeof a.app === 'string') out.push({ kind: 'open', app: a.app }); break
      case 'click': if (a.target && typeof a.target.name === 'string') out.push({ kind: 'click', target: { name: a.target.name }, double: !!a.double, button: a.button === 'right' ? 'right' : 'left' }); break
      case 'type': if (typeof a.text === 'string') out.push({ kind: 'type', text: a.text }); break
      case 'key': if (typeof a.combo === 'string') out.push({ kind: 'key', combo: a.combo }); break
      case 'scroll': if (Number.isFinite(a.dy)) out.push({ kind: 'scroll', dy: a.dy }); break
      case 'wait': if (Number.isFinite(a.ms)) out.push({ kind: 'wait', ms: Math.min(Math.max(a.ms, 0), 30000) }); break
      case 'annotate': if (a.target && typeof a.target.name === 'string') out.push({ kind: 'annotate', target: { name: a.target.name }, label: String(a.label ?? a.target.name) }); break
      case 'say': if (typeof a.text === 'string') out.push({ kind: 'say', text: a.text }); break
    }
  }
  return out
}

export function extractJson(text: string): unknown {
  const m = text.match(/\[[\s\S]*\]/)
  if (!m) return null
  try { return JSON.parse(m[0]) } catch { return null }
}

/** Planner backed by a llama.cpp style server on 127.0.0.1 (OpenAI compatible). Returns null when unreachable. */
export function localPlanner(baseUrl: string, notes: () => string[], fetcher: typeof fetch = fetch) {
  return async (text: string, screen?: string): Promise<Action[] | null> => {
    if (!baseUrl || !isLoopback(baseUrl)) return null
    const rules = notes().length ? `\nThe person's preferences:\n- ${notes().join('\n- ')}` : ''
    try {
      const res = await fetcher(`${baseUrl.replace(/\/$/, '')}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ temperature: 0, max_tokens: 400, messages: [{ role: 'system', content: SYSTEM + rules }, { role: 'user', content: screen ? `On screen now:\n${screen}\n\nInstruction: ${text}` : text }] }),
        signal: AbortSignal.timeout(20000),
      })
      if (!res.ok) return null
      const j = await res.json()
      const steps = validate(extractJson(String(j?.choices?.[0]?.message?.content ?? '')))
      return steps.length ? steps : null
    } catch { return null }
  }
}

/** Splits a command line the way a person typed it: spaces separate, double quotes group. */
export function splitArgs(line: string): string[] {
  return [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2])
}
