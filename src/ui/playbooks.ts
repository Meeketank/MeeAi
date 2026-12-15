import { h, icon } from './dom'
import { t } from '../i18n'
import { addPlaybook, variables } from '../core/playbooks'
import { runPlaybook } from '../controller'
import { settings, update } from '../store'
import { go } from '../nav'

export function playbooksView(): HTMLElement {
  const name = h('input', { placeholder: 'Name, for example Monthly report' })
  const text = h('textarea', { rows: 4, placeholder: 'Steps in plain English. Use {month} style blanks to be asked at run time.\nopen excel, then open the file {file}, then press ctrl+s' })
  const add = () => { update({ playbooks: addPlaybook(settings().playbooks, name.value, text.value) }); name.value = ''; text.value = '' }
  return h('section', {},
    h('h2', {}, t('Routines')),
    h('p', { class: 'muted' }, t('Save a routine once, run it any time. Say "run monthly report". Every step still passes the safety guard.')),
    h('div', { class: 'card' }, h('h3', {}, t('New routine')), name, text, h('button', { class: 'btn primary', onclick: add }, icon('plus'), t('Save routine'))),
    settings().playbooks.length ? settings().playbooks.map((p) => {
      const vars = variables(p.text)
      const fields = vars.map((v) => h('input', { placeholder: v, 'data-var': v }))
      const values = () => Object.fromEntries(fields.map((f) => [f.getAttribute('data-var')!, f.value]))
      return h('div', { class: 'card' },
        h('div', { class: 'rowitem' }, h('b', {}, p.name), h('span', { class: 'muted' }, `used ${p.uses} times`), h('span', { class: 'spacer' }),
          h('button', { class: 'btn small', onclick: () => update({ playbooks: settings().playbooks.filter((x) => x.id !== p.id) }) }, icon('trash'))),
        h('p', { class: 'mono' }, p.text),
        fields.length ? h('div', { class: 'fields' }, fields) : null,
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', onclick: () => { void runPlaybook(p.id, values()); go('live') } }, icon('play'), 'Run'),
          h('button', { class: 'btn', onclick: () => { void runPlaybook(p.id, values(), 'preview'); go('live') } }, icon('eye'), 'Preview'),
          h('button', { class: 'btn', onclick: () => { void runPlaybook(p.id, values(), 'teach'); go('live') } }, icon('cap'), 'Teach me')),
      )
    }) : h('p', { class: 'muted' }, t('No routines yet. Save one here, or from Home when you repeat a task.')),
  )
}
