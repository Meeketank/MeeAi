import { getCurrentWindow } from '@tauri-apps/api/window'
import { h, icon, icons } from './ui/dom'
import { BRAND } from './core/brand'
import { inTauri } from './native'
import { onChange } from './controller'
import { settings, subscribe, update } from './store'
import { homeView } from './ui/home'
import { liveView } from './ui/live'
import { playbooksView } from './ui/playbooks'
import { skillsView } from './ui/skills'
import { safetyView } from './ui/safety'
import { enginesView } from './ui/engines'
import { activityView } from './ui/activity'
import { settingsView } from './ui/settings'
import { onboarding } from './ui/onboarding'
import { setNav } from './nav'
import { t } from './i18n'

const NAV = [
  ['home', 'Home', 'home', homeView],
  ['live', 'Live', 'live', liveView],
  ['skills', 'Skills', 'cap', skillsView],
  ['playbooks', 'Playbooks', 'book', playbooksView],
  ['safety', 'Rules and trust', 'shield', safetyView],
  ['engines', 'Engines', 'chip', enginesView],
  ['activity', 'Activity', 'list', activityView],
  ['settings', 'Settings', 'gear', settingsView],
] as const

type Id = (typeof NAV)[number][0]
let page: Id = 'home'
const app = document.getElementById('app')!

function nav(id: string) { page = id as Id; draw() }
setNav(nav)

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
subscribe(() => { if (page === 'home' || page === 'activity' || page === 'playbooks') refresh() })

draw()
