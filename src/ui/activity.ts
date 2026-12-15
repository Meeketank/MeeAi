import { h } from './dom'
import { receipt } from '../core/audit'
import { cmd, inTauri } from '../native'
import { forget } from '../controller'
import { settings, update } from '../store'
import type { StepMetric } from '../core/session'

function pct(xs: number[], p: number) { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] }
const ms = (n: number) => `${Math.round(n)} ms`

/** Real measurements from tasks run on this PC. Nothing here is estimated. */
function performance(all: StepMetric[]): HTMLElement {
  if (!all.length) return h('p', { class: 'muted' }, 'Run a few tasks to see measured timings here.')
  const acted = all.filter((m) => m.outcome !== 'skipped' && m.outcome !== 'refused')
  const share = (o: StepMetric['outcome']) => acted.length ? Math.round((acted.filter((m) => m.outcome === o).length / acted.length) * 100) : 0
  const row = (label: string, k: 'readMs' | 'findMs' | 'actMs' | 'settleMs') => { const xs = all.map((m) => m[k]).filter((x) => x > 0); return h('tr', {}, h('td', {}, label), h('td', {}, ms(pct(xs, 50))), h('td', {}, ms(pct(xs, 95))), h('td', {}, String(xs.length))) }
  return h('div', {},
    h('div', { class: 'stats' },
      h('div', {}, h('b', {}, `${share('verified')}%`), h('span', {}, 'steps checked on screen')),
      h('div', {}, h('b', {}, `${share('unverified')}%`), h('span', {}, 'done, not confirmed')),
      h('div', {}, h('b', {}, `${share('failed')}%`), h('span', {}, 'failed and stopped')),
      h('div', {}, h('b', {}, String(acted.length)), h('span', {}, 'steps measured'))),
    h('table', { class: 'perf' }, h('tr', {}, h('th', {}, 'Phase'), h('th', {}, 'Median'), h('th', {}, '95th percentile'), h('th', {}, 'Samples')),
      row('Read the screen', 'readMs'), row('Find the control', 'findMs'), row('Act', 'actMs'), row('Wait for the app to settle', 'settleMs')))
}

let saved = ''

export function activityView(): HTMLElement {
  const items = settings().history
  return h('section', {},
    h('h2', {}, 'Activity'),
    h('p', { class: 'muted' }, 'A receipt of every task: what was done, what was asked, what was refused. Screen contents are never stored.'),
    h('div', { class: 'row' },
      h('button', { class: 'btn', onclick: () => { update({ history: [] }); forget() } }, 'Clear history and reset memory')),
    saved ? h('div', { class: 'toast' }, `Saved to ${saved}`) : null,
    h('div', { class: 'card' }, h('h3', {}, 'Performance on this PC'), performance(items.flatMap((i) => i.metrics ?? []))),
    items.length ? items.map((it) => h('div', { class: 'card' },
      h('div', { class: 'rowitem' }, h('b', {}, it.task), h('span', { class: 'muted' }, new Date(it.at).toLocaleString()), h('span', { class: 'spacer' }),
        h('button', { class: 'btn small', onclick: async () => {
          const text = receipt(it.task, it.log)
          if (inTauri()) { saved = await cmd.writeText(`receipt-${it.id}.txt`, text); document.getElementById('page')?.replaceChildren(activityView()) }
          else void navigator.clipboard.writeText(text)
        } }, 'Save receipt')),
      h('div', { class: 'ev-list' }, it.log.slice(-8).map((e) => h('div', { class: 'ev' }, h('i', { class: `dot ${e.level}` }), h('span', {}, e.text)))))) : h('p', { class: 'muted' }, 'No tasks yet.'),
  )
}
