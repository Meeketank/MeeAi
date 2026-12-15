import { h, icon } from './dom'
import { view, stop, pause, resume, answer, nextLesson, pick, installUpdate, startBrain } from '../controller'
import { settings, update } from '../store'
import { suggestPlaybook } from '../core/skills'
import { addPlaybook } from '../core/playbooks'
import { BRAND } from '../core/brand'
import { busy, commandBox, orb, statePill } from './common'
import { go } from '../nav'
import { t } from '../i18n'

/** One screen: talk or type, watch it work, answer when asked, stop any time. */
export function homeView(): HTMLElement {
  const s = settings()
  const repeat = !busy() ? suggestPlaybook(s.history, s.playbooks) : null
  const active = busy() || view.log.length > 0
  return h('section', { class: `home ${active ? 'active' : ''}` },
    view.update ? h('div', { class: 'updatebar' },
      h('span', { class: 'porb' }), h('span', {}, view.updating || `${t('A new version of MeeAi is ready')} (build ${view.update.latest}).`),
      view.updating ? null : h('button', { class: 'btn primary small', onclick: () => void installUpdate() }, t('Update now')),
      view.updating ? null : h('button', { class: 'btn small', onclick: () => { view.update = null; document.getElementById('page')?.replaceChildren(homeView()) } }, t('Later'))) : null,
    ['downloading', 'checking', 'starting', 'error'].includes(view.brain.state) ? h('div', { class: 'updatebar' },
      h('span', { class: 'porb' }),
      h('span', {}, view.brain.state === 'downloading' ? `${t('Setting up the built-in AI and voice (one time)')}: ${view.brain.item}, ${view.brain.pct}%`
        : view.brain.state === 'checking' ? t('Checking the built-in AI download...') : view.brain.state === 'starting' ? t('Starting the built-in AI...') : view.brain.error),
      view.brain.state === 'error' ? h('button', { class: 'btn small', onclick: () => startBrain() }, t('Try again')) : null) : null,
    h('div', { class: 'hero' },
      orb(),
      active
        ? h('div', { class: 'taskline' }, h('h2', {}, view.task || t('Ready')), statePill(),
            busy() ? (view.state === 'paused'
              ? h('button', { class: 'btn small', onclick: resume }, icon('play'), t('Resume'))
              : h('button', { class: 'btn small', onclick: pause }, icon('pause'), t('Pause'))) : null)
        : h('h1', {}, t('What should I do?')),
      commandBox(),
      active ? null : h('p', { class: 'muted hint' }, `${t('Hold')} `, h('kbd', {}, BRAND.summonHotkey), ` ${t('anywhere to talk.')} `, h('kbd', {}, BRAND.stopHotkey), ` ${t('stops me.')}`),
    ),
    view.ask ? h('div', { class: 'ask' },
      h('div', { class: 'asktitle' }, t('Your OK needed')),
      h('p', {}, view.ask.question),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => answer(true) }, t('Allow this once')),
        h('button', { class: 'btn', onclick: () => answer(false) }, t('Skip it')),
        h('button', { class: 'btn danger', onclick: stop }, t('Stop everything')))) : null,
    view.choice ? h('div', { class: 'ask teach' },
      h('div', { class: 'asktitle' }, t('Which one did you mean?')),
      h('p', {}, view.choice.question),
      h('div', { class: 'row' },
        view.choice.options.map((o, i) => h('button', { class: 'btn', onclick: () => pick(i) }, o)),
        h('button', { class: 'btn danger', onclick: () => pick(-1) }, t('None of these')))) : null,
    view.lesson ? h('div', { class: 'ask teach' },
      h('div', { class: 'asktitle' }, `${view.lesson.n} / ${view.lesson.total}`),
      h('p', {}, view.lesson.step),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => nextLesson(true) }, t('Done, next step')),
        h('button', { class: 'btn', onclick: () => nextLesson(false) }, t('End lesson')))) : null,
    view.heard ? h('p', { class: 'heard' }, view.heard) : null,
    active ? h('div', { class: 'timeline' },
      [...view.log].reverse().map((e) => h('div', { class: 'ev' }, h('i', { class: `dot ${e.level}` }), h('span', { class: 'time' }, new Date(e.at).toLocaleTimeString()), h('span', { class: 'evtext' }, e.text)))) : null,
    repeat ? h('div', { class: 'suggestbar' },
      h('span', {}, t('You do this often:'), ' ', h('b', {}, repeat)),
      h('button', { class: 'btn small', onclick: () => { update({ playbooks: addPlaybook(s.playbooks, repeat.slice(0, 40), repeat) }); go('playbooks') } }, icon('plus'), t('Save as routine'))) : null,
  )
}
