import { h } from './dom'
import { receipt } from '../core/audit'
import { cmd, inTauri } from '../native'
import { forget } from '../controller'
import { settings, update } from '../store'

let saved = ''

export function activityView(): HTMLElement {
  const items = settings().history
  return h('section', {},
    h('h2', {}, 'Activity'),
    h('p', { class: 'muted' }, 'A receipt of every task: what was done, what was asked, what was refused. Screen contents are never stored.'),
    h('div', { class: 'row' },
      h('button', { class: 'btn', onclick: () => { update({ history: [] }); forget() } }, 'Clear history and reset memory')),
    saved ? h('div', { class: 'toast' }, `Saved to ${saved}`) : null,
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
