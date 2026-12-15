import type { LogEntry } from './types'

const LABEL: Record<LogEntry['level'], string> = { info: 'Note', action: 'Did', warn: 'Warning', confirm: 'Asked you', blocked: 'Refused', verified: 'Did and checked', unverified: 'Did, not confirmed' }

/** A plain receipt of what MeeAi did, for the person to keep or check. No screen contents are included. */
export function receipt(task: string, log: LogEntry[], finished = new Date()): string {
  const lines = log.map((e) => `- ${new Date(e.at).toLocaleTimeString()}  ${LABEL[e.level]}: ${e.text}`)
  const counts = log.reduce<Record<string, number>>((m, e) => ((m[e.level] = (m[e.level] ?? 0) + 1), m), {})
  return [
    `MeeAi receipt`,
    `Task: ${task}`,
    `Finished: ${finished.toLocaleString()}`,
    `Actions: ${(counts.action ?? 0) + (counts.verified ?? 0) + (counts.unverified ?? 0)}, checked on screen: ${counts.verified ?? 0}, questions asked: ${counts.confirm ?? 0}, refused: ${counts.blocked ?? 0}`,
    '',
    ...lines,
    '',
  ].join('\n')
}
