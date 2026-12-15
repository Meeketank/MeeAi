import { h, icon } from './dom'
import { BRAND } from '../core/brand'
import { view, run } from '../controller'
import { settings, update } from '../store'
import { suggestPlaybook } from '../core/skills'
import { addPlaybook } from '../core/playbooks'
import { commandBox, orb, statePill } from './common'
import { go } from '../nav'
import { t } from '../i18n'

const IDEAS: [string, string][] = [
  ['Open Notepad and write a note', 'open notepad, then type "Meeting notes"'],
  ['Show me where Save is', 'where is Save'],
  ['Search the web', 'open edge, then search for weather today'],
  ['Number everything I can click', 'show numbers'],
  ['Go back to my spreadsheet', 'switch to excel'],
]

export function homeView(): HTMLElement {
  const s = settings()
  const recent = s.history.slice(0, 5)
  const repeat = suggestPlaybook(s.history, s.playbooks)
  return h('section', { class: 'home' },
    h('div', { class: 'hero' },
      orb(),
      h('h1', {}, t('What should I do?')),
      h('p', { class: 'muted' }, `${BRAND.tagline} Everything runs on this PC. You stay in charge: move the mouse or press ${BRAND.stopHotkey} and I stop.`),
      commandBox(() => go('live')),
      h('div', { class: 'chips' }, IDEAS.map(([label, cmd]) => h('button', { class: 'chip', onclick: () => { void run(cmd, label.startsWith('Show') ? 'preview' : 'do'); go('live') } }, label))),
    ),
    h('div', { class: 'grid3' },
      h('div', { class: 'card' }, h('h3', {}, t('Right now')), statePill(), h('p', { class: 'muted' }, view.log.at(-1)?.text ?? t('Nothing is running.'))),
      h('div', { class: 'card' }, h('h3', {}, t('Summon me anywhere')), h('p', {}, h('kbd', {}, BRAND.summonHotkey), t(' opens the quick bar')), h('p', {}, h('kbd', {}, BRAND.stopHotkey), t(' stops everything at once'))),
      h('div', { class: 'card clickable', onclick: () => go('engines') }, h('h3', {}, 'Engines'), h('p', { class: 'muted' }, 'Reading the screen works out of the box. Add a local brain and voice for free-form requests and speaking.')),
    ),
    repeat ? h('div', { class: 'card suggest' },
      h('h3', {}, t('You do this often')),
      h('p', { class: 'mono' }, repeat),
      h('button', { class: 'btn primary', onclick: () => { update({ playbooks: addPlaybook(s.playbooks, repeat.slice(0, 40), repeat) }); go('playbooks') } }, icon('plus'), t('Save as playbook'))) : null,
    h('div', { class: 'card' },
      h('h3', {}, t('Recent tasks')),
      recent.length
        ? recent.map((r) => h('div', { class: 'rowitem' }, h('span', {}, r.task), h('span', { class: 'muted' }, new Date(r.at).toLocaleString()), h('button', { class: 'btn small', onclick: () => { void run(r.task); go('live') } }, icon('play'), t('Again'))))
        : h('p', { class: 'muted' }, t('Tasks you run show up here.')),
    ),
  )
}
