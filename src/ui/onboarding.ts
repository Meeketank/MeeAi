import { h } from './dom'
import { BRAND } from '../core/brand'
import { t } from '../i18n'

const STEPS: [string, string, string[]][] = [
  [`Meet ${BRAND.name}`, 'An assistant that lives in your tray and can use your PC for you, while you watch.', [
    'Say or type what you want, even in several steps.',
    'It reads the screen, moves the pointer, types and presses keys.',
    'It points at things with on-screen circles and notes.',
  ]],
  ['You stay in charge', 'Supervision is built in, not a setting.', [
    'Touch the mouse or keyboard and it pauses at once.',
    `Press ${BRAND.stopHotkey} or the Stop button any time.`,
    'It asks before deleting, sending, paying, or anything that cannot be undone.',
    'It stays away from passwords, banking and login screens.',
  ]],
  ['Private by design', 'It all runs on this PC.', [
    'Screen reading uses Windows itself, so no screenshots leave the machine.',
    'The optional brain and voice engines run locally on files you choose.',
    'Honest limit: small local models are weaker than the big cloud ones. Use Preview first for anything new.',
  ]],
  ['Ready', 'It keeps running in the background.', [
    `${BRAND.summonHotkey} opens the quick bar from anywhere.`,
    'Closing this window hides it to the tray.',
    'Open Engines later to add the voice and brain.',
  ]],
]

export function onboarding(done: () => void): HTMLElement {
  let i = 0
  const box = h('div', { class: 'welcome' })
  const draw = () => {
    const [title, sub, points] = STEPS[i]
    box.replaceChildren(
      h('div', { class: 'orb big idle' }, h('i'), h('i'), h('i')),
      h('h1', {}, title), h('p', { class: 'lead' }, sub),
      h('ul', { class: 'points' }, points.map((p) => h('li', {}, p))),
      h('div', { class: 'dots' }, STEPS.map((_, k) => h('i', { class: k === i ? 'on' : '' }))),
      h('div', { class: 'row center' },
        i > 0 ? h('button', { class: 'btn', onclick: () => { i--; draw() } }, t('Back')) : null,
        h('button', { class: 'btn primary big', onclick: () => (i < STEPS.length - 1 ? (i++, draw()) : done()) }, i < STEPS.length - 1 ? t('Next') : t('Start using MeeAi'))),
    )
  }
  draw()
  return h('main', { class: 'welcomewrap' }, box)
}
