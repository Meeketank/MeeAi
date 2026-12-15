import { h } from './dom'
import { enable, disable, isEnabled } from '@tauri-apps/plugin-autostart'
import { BRAND } from '../core/brand'
import { inTauri } from '../native'
import { settings, update } from '../store'

let autostart = false
if (inTauri()) void isEnabled().then((v) => { autostart = v })

export function settingsView(): HTMLElement {
  const s = settings()
  const pace = h('input', { type: 'range', min: 0, max: 1200, step: 50, value: s.pace })
  pace.addEventListener('input', () => update({ pace: Number(pace.value) }))
  const color = (k: 'noteColor' | 'noteBackground', label: string) => {
    const i = h('input', { type: 'color', value: s[k] })
    i.addEventListener('input', () => update({ [k]: i.value } as never))
    return h('label', { class: 'field' }, label, i)
  }
  const check = (label: string, on: boolean, fn: (v: boolean) => void) => {
    const c = h('input', { type: 'checkbox', checked: on })
    c.addEventListener('change', () => fn(c.checked))
    return h('label', { class: 'check' }, c, label)
  }
  return h('section', {},
    h('h2', {}, 'Settings'),
    h('div', { class: 'card' }, h('h3', {}, 'Speed'),
      h('label', { class: 'field' }, 'Pause between steps (faster on the left, easier to follow on the right)', pace),
      h('p', { class: 'muted' }, 'The pointer always glides so you can see where it goes and grab it.')),
    h('div', { class: 'card' }, h('h3', {}, 'On-screen notes'),
      h('div', { class: 'fields' }, color('noteBackground', 'Background'), color('noteColor', 'Text')),
      h('label', { class: 'field' }, 'Text size', (() => { const i = h('input', { type: 'range', min: 12, max: 28, value: s.noteSize }); i.addEventListener('input', () => update({ noteSize: Number(i.value) })); return i })())),
    h('div', { class: 'card' }, h('h3', {}, 'Background and voice'),
      check('Start MeeAi quietly when I sign in to Windows', autostart, (v) => { autostart = v; if (inTauri()) void (v ? enable() : disable()) }),
      check('Speak warnings and questions aloud with an installed Windows voice', s.speakReplies, (v) => update({ speakReplies: v })),
      check('Start on the first part of a spoken request before I finish the sentence', s.actWhileSpeaking, (v) => update({ actWhileSpeaking: v })),
      h('p', { class: 'muted' }, `Closing the window keeps ${BRAND.name} running in the tray. Quit from the tray menu.`)),
    h('div', { class: 'card' }, h('h3', {}, 'About'),
      h('p', {}, `${BRAND.name} 0.1.0. Alternative name idea: ${BRAND.altName}.`),
      h('p', { class: 'muted' }, 'Works offline. No account, no analytics, no updates fetched behind your back.'),
      h('button', { class: 'btn', onclick: () => { update({ onboarded: false }) ; location.reload() } }, 'Show the welcome tour again')),
  )
}
