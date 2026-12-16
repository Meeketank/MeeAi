import { getCurrentWindow } from '@tauri-apps/api/window'
import { h, icon, icons } from './ui/dom'
import { BRAND } from './core/brand'
import { inTauri } from './native'
import { onChange, selfTest, startBrain } from './controller'
import { setupScreen } from './ui/setup'
import { invoke } from '@tauri-apps/api/core'
import { settings, subscribe, update } from './store'
import { homeView } from './ui/home'
import { playbooksView } from './ui/playbooks'
import { settingsView, setTab } from './ui/settings'
import { onboarding } from './ui/onboarding'
import { setNav } from './nav'
import { t } from './i18n'

const NAV = [
  ['home', 'Home', 'home', homeView],
  ['playbooks', 'Routines', 'book', playbooksView],
  ['settings', 'Settings', 'gear', settingsView],
] as const

type Id = (typeof NAV)[number][0]
let page: Id = 'home'
const app = document.getElementById('app')!
let setupMode = false

// Old page names land where their content lives now.
function nav(id: string) {
  if (id === 'live') id = 'home'
  if (id === 'safety' || id === 'engines' || id === 'activity') { setTab(id); id = 'settings' }
  page = id as Id; draw()

}
setNav(nav)

// Keeps this hidden window from being frozen while MeeAi works from the tray (with the browser flags in tauri.conf.json).
void navigator.locks?.request('meeai-awake', () => new Promise(() => {}))
if (inTauri()) void selfTest()
// Run by the installer: only the model download screen, then close.
if (inTauri()) void invoke<boolean>('setup_mode').then((on) => { if (on) { setupMode = true; setupScreen(app) } })
// Started a little after the window so the first screen is not slowed down.
if (inTauri()) setTimeout(() => { if (!setupMode) startBrain() }, 3000)
// The listen key the person chose in Settings.
if (inTauri() && settings().listenKey !== 'Ctrl+Alt+Space') void invoke('set_listen_key', { combo: settings().listenKey }).catch(() => {})

function titlebar() {
  const win = inTauri() ? getCurrentWindow() : null
  return h('header', { class: 'titlebar', 'data-tauri-drag-region': true },
    h('div', { class: 'brand', 'data-tauri-drag-region': true }, h('span', { class: 'logo' }), h('b', {}, BRAND.name)),
    h('div', { class: 'win' },
      h('button', { class: 'wbtn', title: 'Minimise', onclick: () => void win?.minimize() }, h('span', { html: icons.min })),
      h('button', { class: 'wbtn', title: 'Hide to tray (MeeAi keeps running)', onclick: () => void win?.hide() }, h('span', { html: icons.close })),
    ),
  )
}

function draw() {
  if (setupMode) return
  if (!settings().onboarded) { app.replaceChildren(titlebar(), onboarding(() => { update({ onboarded: true }); draw() })); return }
  const active = NAV.find((n) => n[0] === page)!
  app.replaceChildren(
    titlebar(),
    h('div', { class: 'shell' },
      h('nav', { class: 'rail' }, NAV.map(([id, label, ic]) =>
        h('button', { class: `nav ${id === page ? 'on' : ''}`, onclick: () => nav(id) }, icon(ic), h('span', {}, t(label))))),
      h('main', { class: 'page', id: 'page' }, active[3]()),
    ),
  )
}

// Views repaint themselves when the session or settings change; the nav only on navigation.
function refresh() {
  if (setupMode) return
  const el = document.getElementById('page')
  if (!el || !settings().onboarded) return
  const active = NAV.find((n) => n[0] === page)!
  const keep = document.activeElement as HTMLInputElement | null
  const typing = keep && (keep.tagName === 'INPUT' || keep.tagName === 'TEXTAREA')
  // Pages with forms repaint only when nothing is being typed; the command box keeps its text.
  if (typing && !keep.classList.contains('cmd')) return
  const saved = typing ? keep.value : ''
  el.replaceChildren(active[3]())
  if (typing) { const c = el.querySelector<HTMLInputElement>('.cmd'); if (c) { c.value = saved; c.focus() } }
}
onChange(refresh)
subscribe(() => { if (page === 'home' || page === 'settings' || page === 'playbooks') refresh() })

draw()
