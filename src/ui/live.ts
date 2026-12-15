import { h, icon } from './dom'
import { view, stop, pause, resume, answer, nextLesson, pick } from '../controller'
import { busy, commandBox, orb, statePill } from './common'
import { t } from '../i18n'

export function liveView(): HTMLElement {
  const dot = (l: string) => `dot ${l}`
  return h('section', { class: 'live' },
    h('div', { class: 'livehead' },
      orb(),
      h('div', {}, h('h2', {}, view.task || t('Nothing running')), statePill()),
      h('div', { class: 'spacer' }),
      busy() ? (view.state === 'paused'
        ? h('button', { class: 'btn', onclick: resume }, icon('play'), t('Resume'))
        : h('button', { class: 'btn', onclick: pause }, icon('pause'), t('Pause'))) : null,
      h('button', { class: 'btn danger big', onclick: stop }, icon('stop'), t('Stop')),
    ),
    view.ask ? h('div', { class: 'ask' },
      h('div', { class: 'asktitle' }, t('Your OK needed')),
      h('p', {}, view.ask.question),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => answer(true) }, t('Allow this once')),
        h('button', { class: 'btn', onclick: () => answer(false) }, t('Skip it')),
        h('button', { class: 'btn danger', onclick: stop }, t('Stop everything')),
      )) : null,
    view.choice ? h('div', { class: 'ask teach' },
      h('div', { class: 'asktitle' }, t('Which one did you mean?')),
      h('p', {}, view.choice.question + ' The numbers are shown on screen too.'),
      h('div', { class: 'row' },
        view.choice.options.map((o, i) => h('button', { class: 'btn', onclick: () => pick(i) }, o)),
        h('button', { class: 'btn danger', onclick: () => pick(-1) }, t('None of these')),
      )) : null,
    view.heard ? h('p', { class: 'heard' }, h('span', { class: 'muted' }, 'Heard: '), view.heard) : null,
    view.lesson ? h('div', { class: 'ask teach' },
      h('div', { class: 'asktitle' }, `Step ${view.lesson.n} of ${view.lesson.total}`),
      h('p', {}, `Try it yourself: ${view.lesson.step}. I am pointing at it on screen.`),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => nextLesson(true) }, t('Done, next step')),
        h('button', { class: 'btn', onclick: () => nextLesson(false) }, t('End lesson')),
      )) : null,
    commandBox(),
    h('div', { class: 'legend muted' }, h('i', { class: 'dot verified' }), t('checked on screen'), h('i', { class: 'dot unverified' }), t('done, not confirmed'), h('i', { class: 'dot warn' }), t('problem'), h('i', { class: 'dot blocked' }), t('refused')),
    h('div', { class: 'timeline' },
      view.log.length
        ? [...view.log].reverse().map((e) => h('div', { class: 'ev' }, h('i', { class: dot(e.level) }), h('span', { class: 'time' }, new Date(e.at).toLocaleTimeString()), h('span', {}, e.text)))
        : h('p', { class: 'muted' }, t('Every step I take is listed here as it happens.'))),
  )
}
