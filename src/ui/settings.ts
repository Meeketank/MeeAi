import { h } from './dom'
import { enable, disable, isEnabled } from '@tauri-apps/plugin-autostart'
import { BRAND } from '../core/brand'
import { inTauri } from '../native'
import { settings, update } from '../store'
import { t } from '../i18n'
import { invoke } from '@tauri-apps/api/core'
import { checkUpdate, startBrain, view } from '../controller'
import { go } from '../nav'
import { safetyView } from './safety'
import { enginesView } from './engines'
import { activityView } from './activity'

let autostart = false
let build = 0
if (inTauri()) void invoke<number>('app_build').then((b) => { build = b })
if (inTauri()) void isEnabled().then((v) => { autostart = v })

type Tab = 'general' | 'safety' | 'engines' | 'activity'
let tab: Tab = 'general'
export const setTab = (t: string) => { tab = t as Tab }

export function settingsView(): HTMLElement {
  const tabs = h('div', { class: 'seg tabs' }, ([['general', 'General'], ['safety', 'Rules and trust'], ['engines', 'Engines'], ['activity', 'History']] as const).map(([id, l]) =>
    h('button', { class: id === tab ? 'on' : '', onclick: () => { tab = id; document.getElementById('page')?.replaceChildren(settingsView()) } }, t(l))))
  const body = tab === 'safety' ? safetyView() : tab === 'engines' ? enginesView() : tab === 'activity' ? activityView() : general()
  return h('section', {}, tabs, body)
}

function general(): HTMLElement {
  const s = settings()
  const pace = h('input', { type: 'range', min: 0, max: 1200, step: 50, value: s.pace })
  pace.addEventListener('input', () => update({ pace: Number(pace.value) }))
  const color = (k: 'noteColor' | 'noteBackground', label: string) => {
    const i = h('input', { type: 'color', value: s[k] })
    i.addEventListener('input', () => update({ [k]: i.value } as never))
    return h('label', { class: 'field' }, label, i)
  }
  const sel = (opts: string[][], value: string, fn: (v: string) => void) => {
    const e = h('select', {}, opts.map(([v, l]) => h('option', { value: v, selected: v === value }, l)))
    e.addEventListener('change', () => fn(e.value))
    return e
  }
  const check = (label: string, on: boolean, fn: (v: boolean) => void) => {
    const c = h('input', { type: 'checkbox', checked: on })
    c.addEventListener('change', () => fn(c.checked))
    return h('label', { class: 'check' }, c, label)
  }
  return h('section', {},
    h('h2', {}, 'Settings'),
    h('div', { class: 'card' }, h('h3', {}, t('Language')),
      h('div', { class: 'fields' },
        h('label', { class: 'field' }, t('Interface language'), sel([['en', 'English'], ['hi', 'हिन्दी (Hindi)']], s.uiLang, (v) => { update({ uiLang: v as 'en' | 'hi' }); location.reload() })),
        h('label', { class: 'field' }, t('Voice engine'), sel([['auto', t('Best available: Windows speech, else MeeAi private voice')], ['windows', t('Windows speech only (fastest, sent to Microsoft)')], ['whisper', t('MeeAi private voice only (stays on this PC)')]], s.speechEngine, (v) => update({ speechEngine: v as 'auto' | 'windows' | 'whisper' }))),
        h('label', { class: 'field' }, t('Speech language'), sel([['auto', 'Auto: English and Hindi'], ['en', 'English'], ['hi', 'हिन्दी (Hindi)']], s.speechLang, (v) => update({ speechLang: v as 'auto' | 'en' | 'hi' })))),
      h('p', { class: 'muted' }, 'Commands work in English, Hindi and Hinglish, typed or spoken: "notepad kholo phir namaste likho", "सेव पर क्लिक करो". For Hindi speech use a multilingual whisper model (ggml-small.bin, not .en). Spoken Hindi replies need the Hindi voice from Windows Settings, Time and language, Speech.')),
    h('div', { class: 'card' }, h('h3', {}, 'Speed'),
      h('label', { class: 'field' }, 'Pause between steps (faster on the left, easier to follow on the right)', pace),
      h('p', { class: 'muted' }, 'The pointer always glides so you can see where it goes and grab it.')),
    h('div', { class: 'card' }, h('h3', {}, 'On-screen notes'),
      h('div', { class: 'fields' }, color('noteBackground', 'Background'), color('noteColor', 'Text')),
      h('label', { class: 'field' }, 'Text size', (() => { const i = h('input', { type: 'range', min: 12, max: 28, value: s.noteSize }); i.addEventListener('input', () => update({ noteSize: Number(i.value) })); return i })())),
    h('div', { class: 'card' }, h('h3', {}, 'Background and voice'),
      check('Start MeeAi quietly when I sign in to Windows', autostart, (v) => { autostart = v; if (inTauri()) void (v ? enable() : disable()) }),
      check(`Built-in AI on this PC for sentences I do not know yet (${view.brain.state === 'ready' ? 'ready' : view.brain.state === 'downloading' ? `downloading ${view.brain.pct}%` : view.brain.state})`, s.builtinAi, (v) => { update({ builtinAi: v }); if (v) startBrain(); else void invoke('brain_stop').catch(() => {}) }),
      check('Work in the background: use the window behind me without taking your mouse (buttons and text boxes only)', s.background, (v) => update({ background: v })),
      check('Say what I am doing aloud ("Opening Word", "One moment, it is loading")', s.speakStatus, (v) => update({ speakStatus: v })),
      check('Speak warnings and questions aloud with an installed Windows voice', s.speakReplies, (v) => update({ speakReplies: v })),
      check('Start on the first part of a spoken request before I finish the sentence', s.actWhileSpeaking, (v) => update({ actWhileSpeaking: v })),
      check('Glow around the screen edge while listening or working', s.edgeGlow, (v) => update({ edgeGlow: v })),
      check('Live captions of what I hear and do', s.captions, (v) => update({ captions: v })),
      listenKeyField(),
      h('p', { class: 'muted' }, `Press ${s.listenKey} to start listening and again to stop. Commands run as you say them.`),
      h('p', { class: 'muted' }, `Closing the window keeps ${BRAND.name} running in the tray. Quit from the tray menu.`)),
    h('div', { class: 'card' }, h('h3', {}, 'About'),
      h('p', {}, `${BRAND.name} 0.1.0${build ? `, build ${build}` : ''}. Alternative name idea: ${BRAND.altName}.`),
      h('p', { class: 'muted' }, t('No account, no analytics. On start it asks GitHub whether a newer build exists and offers it; nothing installs without your click.')),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { void checkUpdate(true).then(() => { if (view.update) go('home') }) } }, t('Check for updates')), view.updating ? h('span', { class: 'muted' }, view.updating) : null),
      h('button', { class: 'btn', onclick: () => { update({ onboarded: false }) ; location.reload() } }, 'Show the welcome tour again')),
  )
}

/** A key name from a key press, in the form the shortcut setter reads ("Ctrl+Alt+K"); null for a lone modifier. */
export function comboFrom(e: { ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean; code: string }): string | null {
  if (/^(Control|Alt|Shift|Meta|OS)(Left|Right)?$/.test(e.code)) return null
  const main = e.code.replace(/^Key/, '').replace(/^Digit/, '')
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super', main].filter(Boolean).join('+')
}

/** Click Change, press the keys you want; it is saved only if Windows lets MeeAi have them. */
function listenKeyField() {
  const msg = h('span', { class: 'muted' }, '')
  const btn = h('button', { class: 'btn small' }, settings().listenKey) as HTMLButtonElement
  btn.addEventListener('click', () => {
    btn.textContent = 'Press the keys now...'
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      const combo = comboFrom(e)
      if (!combo) return
      window.removeEventListener('keydown', onKey, true)
      void invoke('set_listen_key', { combo }).then(() => { update({ listenKey: combo }); btn.textContent = combo; msg.textContent = 'Saved.' })
        .catch((err) => { btn.textContent = settings().listenKey; msg.textContent = String(err) })
    }
    window.addEventListener('keydown', onKey, true)
  })
  return h('div', { class: 'row' }, h('span', {}, 'Listen key'), btn, msg)
}
