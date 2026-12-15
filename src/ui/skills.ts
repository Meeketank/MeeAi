import { h, icon } from './dom'
import { SKILLS } from '../core/skills'
import { run } from '../controller'
import { go } from '../nav'
import { t } from '../i18n'
import { bridge } from '../native'

/** Everything MeeAi understands offline, grouped by app. Click to try, or preview first. */
export function skillsView(): HTMLElement {
  const mine = h('div', { class: 'chips left' }, h('span', { class: 'muted' }, t('Looking for your apps...')))
  void bridge.apps?.().then((list) => mine.replaceChildren(...(list.length ? list.slice(0, 120).map((a) =>
    h('button', { class: 'chip', title: a.from === 'desktop' ? t('On your desktop') : t('In the Start menu'), onclick: () => { void run(`open ${a.name}`); go('live') } }, a.name))
    : [h('span', { class: 'muted' }, t('No apps found.'))]))).catch(() => mine.replaceChildren(h('span', { class: 'muted' }, t('No apps found.'))))
  return h('section', {},
    h('h2', {}, t('Skills')),
    h('p', { class: 'muted' }, t('Things you can say or type, no engine needed. Chain them with "then". Click one to run it, or the eye to preview without touching anything.')),
    h('div', { class: 'card' }, h('h3', {}, t('Your apps')),
      h('p', { class: 'muted' }, t('Every app in your Start menu and on your desktop. Say "open" and its name, in any words close to it.')), mine),
    h('div', { class: 'grid2' }, SKILLS.map((s) =>
      h('div', { class: 'card' },
        h('h3', {}, s.app), h('p', { class: 'muted' }, s.about),
        h('div', { class: 'chips left' }, s.examples.map((ex) =>
          h('span', { class: 'chipgroup' },
            h('button', { class: 'chip', title: t('Run'), onclick: () => { void run(ex); go('live') } }, ex),
            h('button', { class: 'chip icononly', title: t('Preview'), onclick: () => { void run(ex, 'preview'); go('live') } }, icon('eye')))))))),
  )
}
