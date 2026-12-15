import type { Playbook } from './playbooks'

/** What MeeAi can do offline, per app. Every example must parse fully (see skills.test.ts). */
export const SKILLS: { app: string; about: string; examples: string[] }[] = [
  { app: 'Windows', about: 'Any app on your PC by its name, plus windows, keys, mouse and the clipboard.', examples: [
    'open notepad', 'open spotify', 'open whatsapp', 'switch to excel', 'close notepad', 'maximize window', 'show desktop', 'copy', 'paste', 'undo',
    'press ctrl+shift+esc', 'scroll down', 'show numbers', 'click 3', 'where is Save', 'drag "Report" to "Archive"'] },
  { app: 'Browser', about: 'Tabs, pages and searching inside them.', examples: [
    'find tab youtube', 'search in page price', 'search youtube for lofi music', 'search google for weather today',
    'open website github.com', 'new tab', 'close tab', 'go back', 'refresh'] },
  { app: 'Excel', about: 'Cells, formulas, tables, charts and sheet tools.', examples: [
    'go to B4', 'put 500 in cell C2', 'sum of A1:A10 in A11', 'average of B2:B20 in B21', 'insert chart',
    'autofit columns', 'sort ascending', 'add filter', 'freeze top row', 'insert row', 'new sheet'] },
  { app: 'Word', about: 'Writing, headings, formatting and replace.', examples: [
    'add heading Quarterly report', 'replace draft with final', 'bold', 'italic', 'center text', 'save as'] },
  { app: 'PowerPoint', about: 'Slides, titles, points and the slideshow.', examples: [
    'new slide', 'slide title Our plan', 'slide text Grow sales by 20 percent', 'start slideshow'] },
  { app: 'Typing', about: 'Type anything, or dictate hands free.', examples: [
    'type "Hello team, see you at 5"', 'start dictation', 'stop dictation'] },
  { app: 'हिंदी / Hinglish', about: 'Speak or type in Hindi, Hinglish or English.', examples: [
    'notepad kholo', 'नोटपैड खोलो', 'save pe click karo', 'excel pe jao', 'B4 pe jao'] },
]

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()

/** A task typed or said 3+ times that is not yet a playbook is worth saving as one. */
export function suggestPlaybook(history: { task: string }[], playbooks: Playbook[], min = 3): string | null {
  const saved = new Set(playbooks.flatMap((p) => [norm(p.text), norm(p.name)]))
  const count = new Map<string, number>()
  for (const { task } of history) {
    const k = norm(task)
    if (k.split(' ').length < 3 || saved.has(k)) continue
    count.set(k, (count.get(k) ?? 0) + 1)
  }
  const best = [...count].filter(([, n]) => n >= min).sort((a, b) => b[1] - a[1])[0]
  return best ? history.find((h) => norm(h.task) === best[0])!.task : null
}
