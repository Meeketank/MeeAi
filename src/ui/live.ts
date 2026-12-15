import { h, icon } from './dom'
import { view, stop, pause, resume, answer, nextLesson } from '../controller'
import { busy, commandBox, orb, statePill } from './common'

export function liveView(): HTMLElement {
  const dot = (l: string) => `dot ${l}`
  return h('section', { class: 'live' },
    h('div', { class: 'livehead' },
      orb(),
      h('div', {}, h('h2', {}, view.task || 'Nothing running'), statePill()),
      h('div', { class: 'spacer' }),
      busy() ? (view.state === 'paused'
        ? h('button', { class: 'btn', onclick: resume }, icon('play'), 'Resume')
        : h('button', { class: 'btn', onclick: pause }, icon('pause'), 'Pause')) : null,
      h('button', { class: 'btn danger big', onclick: stop }, icon('stop'), 'Stop'),
    ),
    view.ask ? h('div', { class: 'ask' },
      h('div', { class: 'asktitle' }, 'Your OK needed'),
      h('p', {}, view.ask.question),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => answer(true) }, 'Allow this once'),
        h('button', { class: 'btn', onclick: () => answer(false) }, 'Skip it'),
        h('button', { class: 'btn danger', onclick: stop }, 'Stop everything'),
      )) : null,
    view.lesson ? h('div', { class: 'ask teach' },
      h('div', { class: 'asktitle' }, `Step ${view.lesson.n} of ${view.lesson.total}`),
      h('p', {}, `Try it yourself: ${view.lesson.step}. I am pointing at it on screen.`),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => nextLesson(true) }, 'Done, next step'),
        h('button', { class: 'btn', onclick: () => nextLesson(false) }, 'End lesson'),
      )) : null,
    commandBox(),
    h('div', { class: 'timeline' },
      view.log.length
        ? [...view.log].reverse().map((e) => h('div', { class: 'ev' }, h('i', { class: dot(e.level) }), h('span', { class: 'time' }, new Date(e.at).toLocaleTimeString()), h('span', {}, e.text)))
        : h('p', { class: 'muted' }, 'Every step I take is listed here as it happens.')),
  )
}
