import { h } from './dom'
import { parseRules } from '../core/rules'
import { DEFAULT_TRUST, type Trust } from '../core/trust'
import { settings, update } from '../store'
import { forgetApp } from '../core/memory'

const GUARDS = [
  'Asks before anything that deletes, sends, pays, orders, or can not be undone.',
  'Never types into password fields and never acts on login, banking, UPI or card screens.',
  'Stops the moment you touch the mouse or keyboard.',
  'Stop button, tray menu and Ctrl+Alt+X always work.',
  'Programs that hold secrets, such as password managers, are hands-off.',
]

export function safetyView(): HTMLElement {
  const area = h('textarea', { rows: 7, value: settings().rules, spellcheck: false })
  const preview = h('div', { class: 'ruleprev' })
  const paint = () => preview.replaceChildren(...parseRules(area.value).map((r) =>
    h('div', { class: 'rowitem' }, h('span', { class: `tag ${r.kind}` }, r.kind === 'block' ? 'Never' : r.kind === 'confirm' ? 'Ask first' : 'Note'), h('span', {}, r.text))))
  area.addEventListener('input', () => { update({ rules: area.value }); paint() })
  paint()

  const proc = h('input', { placeholder: 'Program name, for example excel' })
  const level = h('select', {}, [['normal', 'Normal'], ['ask', 'Ask before every step'], ['hands-off', 'Hands-off']].map(([v, l]) => h('option', { value: v }, l)))
  const entries = Object.entries({ ...DEFAULT_TRUST, ...settings().trust })

  return h('section', {},
    h('h2', {}, 'Rules and trust'),
    h('div', { class: 'card' }, h('h3', {}, 'Always on'), h('ul', {}, GUARDS.map((g) => h('li', {}, g))), h('p', { class: 'muted' }, 'Your own rules can add to these. They can never switch them off.')),
    h('div', { class: 'card' },
      h('h3', {}, 'Your rules, in plain English'),
      h('p', { class: 'muted' }, 'One per line. Start with "Ask before ..." or "Never ...". Other lines are kept as preferences for the local brain.'),
      area, preview),
    h('div', { class: 'card' },
      h('h3', {}, 'Trust per program'),
      h('div', { class: 'fields' }, proc, level, h('button', { class: 'btn', onclick: () => { const k = proc.value.trim().toLowerCase().replace(/\.exe$/, ''); if (k) update({ trust: { ...settings().trust, [k]: level.value as Trust } }) } }, 'Set')),
      entries.map(([k, v]) => h('div', { class: 'rowitem' }, h('b', {}, k), h('span', { class: `tag ${v}` }, v === 'hands-off' ? 'Hands-off' : v === 'ask' ? 'Ask each step' : 'Normal'),
        settings().trust[k] ? h('button', { class: 'btn small', onclick: () => { const t = { ...settings().trust }; delete t[k]; update({ trust: t }) } }, 'Reset') : null))),
    h('div', { class: 'card' },
      h('h3', {}, 'What MeeAi has learned'),
      h('p', { class: 'muted' }, 'Which control worked for which request in each program, so it finds things faster and asks you less. Only names and rough positions are kept, never screen contents.'),
      Object.values(settings().memory).length
        ? Object.values(settings().memory).sort((a, b) => b.last - a.last).slice(0, 60).map((e) => h('div', { class: 'rowitem' },
            h('b', {}, e.app), h('span', {}, `"${e.want}" is "${e.name}" (${e.role})`), h('span', { class: 'muted' }, `${e.ok} worked, ${e.bad} failed`), h('span', { class: 'spacer' }),
            h('button', { class: 'btn small', onclick: () => update({ memory: forgetApp(settings().memory, e.app) }) }, `Forget ${e.app}`)))
        : h('p', { class: 'muted' }, 'Nothing learned yet.'),
      Object.values(settings().memory).length ? h('button', { class: 'btn', onclick: () => update({ memory: {} }) }, 'Forget everything') : null),
  )
}
