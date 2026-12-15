import { bus, cmd } from './native'
import { invoke } from '@tauri-apps/api/core'
import { h, icon } from './ui/dom'
import type { Ask } from './controller'
import { t } from './i18n'

const root = document.getElementById('bar')!
const input = h('input', { class: 'bar-input', placeholder: t('Tell MeeAi what to do'), autofocus: true, spellcheck: false })
const heard = h('div', { class: 'bar-heard hidden' })
const status = h('div', { class: 'bar-status' }, t('Ready'))
const ask = h('div', { class: 'bar-ask hidden' })
const orb = h('div', { class: 'siri' }, h('i'), h('i'), h('i'), h('b'))

const send = (mode: 'do' | 'preview') => {
  const text = input.value.trim()
  if (!text) return
  void bus.emit('meeai://command', { text, mode })
  input.value = ''
  status.textContent = t('Working')
}

input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') send(e.shiftKey ? 'preview' : 'do')
  if (e.key === 'Escape') void cmd.hideBar()
})

// Tap the mic or the orb to start listening, tap again to stop (same as Ctrl+Alt+Space). The main window listens.
const mic = h('button', { class: 'bar-btn', title: t('Talk (Ctrl+Alt+Space)') }, icon('mic'))
for (const el of [mic, orb] as HTMLElement[]) el.addEventListener('click', () => void bus.emit('meeai://listen-toggle'))
const fix = h('div', { class: 'bar-fix hidden' })

root.append(
  h('div', { class: 'bar' },
    orb,
    h('div', { class: 'bar-mid' }, input, heard),
    mic,
    h('button', { class: 'bar-btn stop', title: t('Stop everything'), onclick: () => { void cmd.stopAll(); void cmd.hideBar() } }, icon('stop')),
  ),
  h('div', { class: 'bar-foot' }, status, h('span', { class: 'bar-hint' }, t('Enter to run, Shift+Enter to preview, Esc to close'))),
  fix,
  ask,
)

bus.on('bar-focus', () => { input.focus(); input.select() })
window.addEventListener('focus', () => input.focus())
bus.on<{ level: number }>('aura-level', ({ level }) => orb.style.setProperty('--lvl', level.toFixed(2)))

let autoHide = 0
bus.on<{ state: string; last: string; ask: Ask | null; listening: boolean; holding: boolean; heard: string; voiceError?: string; fix?: string }>('meeai://state', (s) => {
  const mode = s.state === 'waiting' ? 'asking' : ['running', 'paused'].includes(s.state) ? 'acting' : s.holding || s.listening ? 'listening' : 'idle'
  orb.className = `siri ${mode}`
  mic.classList.toggle('hot', s.listening)
  // A voice problem says what to change and opens the right Windows page.
  fix.classList.toggle('hidden', !s.voiceError)
  fix.replaceChildren(...(s.voiceError ? [h('span', {}, s.voiceError), s.fix ? h('button', { class: 'btn small', onclick: () => void invoke('open_app', { app: s.fix }).catch(() => {}) }, t('Open settings')) : null].filter(Boolean) as HTMLElement[] : []))
  // Finished and not listening: the bar gets out of the way unless you are typing in it.
  clearTimeout(autoHide)
  if (['done', 'stopped', 'failed'].includes(s.state) && !s.listening && !s.voiceError && !input.value) autoHide = window.setTimeout(() => void cmd.hideBar(), 2500)
  const talking = s.holding || s.listening
  input.classList.toggle('hidden', talking)
  heard.classList.toggle('hidden', !talking)
  heard.textContent = s.heard || t('Listening')
  status.textContent = s.last || t(s.state === 'idle' ? 'Ready' : s.state)
  ask.classList.toggle('hidden', !s.ask)
  ask.replaceChildren()
  if (s.ask) ask.append(
    h('div', {}, s.ask.question),
    h('div', { class: 'row' },
      h('button', { class: 'btn primary small', onclick: () => void bus.emit('meeai://answer', { ok: true }) }, t('Allow this once')),
      h('button', { class: 'btn small', onclick: () => void bus.emit('meeai://answer', { ok: false }) }, t('Skip it')),
    ),
  )
})
