import type { Control } from './types'

/**
 * Operational memory: which control worked for which request in which program.
 * It only stores names and roles of controls the agent used, never screen contents,
 * and the person can see and clear it.
 */
export interface Learned { app: string; want: string; name: string; role: string; id?: string; x: number; y: number; ok: number; bad: number; last: number }
export type AppMemory = Record<string, Learned>

const k = (app: string, want: string) => `${app.toLowerCase()}|${want.toLowerCase().trim()}`

export function remember(m: AppMemory, app: string, want: string, c: Control, ok: boolean, now = Date.now()): AppMemory {
  const key = k(app, want)
  const prev = m[key]
  const same = prev && prev.name === c.name && prev.role === c.role && Math.abs(prev.x - c.x) + Math.abs(prev.y - c.y) < 60
  const base = same ? prev : { app, want, name: c.name, role: c.role, id: c.id, x: c.x, y: c.y, ok: 0, bad: 0, last: now }
  return { ...m, [key]: { ...base, x: c.x, y: c.y, ok: base.ok + (ok ? 1 : 0), bad: base.bad + (ok ? 0 : 1), last: now } }
}

/** Bonus for a control that matched this request before. Grows with successes, shrinks with failures. */
export function bonus(m: AppMemory, app: string, want: string): (c: Control) => number {
  const e = m[k(app, want)]
  if (!e) return () => 0
  const trust = (e.ok + 1) / (e.ok + e.bad + 2) - 0.5 // -0.5 .. 0.5, starts near 0
  return (c) => {
    if (e.id && c.id === e.id) return 0.4 * trust + 0.1
    if (c.name !== e.name || c.role !== e.role) return 0
    // Same name in several places: the one near where it was last time is the one that was meant.
    const near = Math.abs(c.x - e.x) + Math.abs(c.y - e.y) < 60
    return near ? 0.4 * trust + 0.1 : 0
  }
}

export function forgetApp(m: AppMemory, app: string): AppMemory {
  return Object.fromEntries(Object.entries(m).filter(([, v]) => v.app.toLowerCase() !== app.toLowerCase()))
}
