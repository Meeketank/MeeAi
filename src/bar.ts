import { bus, cmd } from './native'
import { h, icon } from './ui/dom'
import type { Ask } from './controller'
import { t } from './i18n'

const root = document.getElementById('bar')!
const input = h('input', { class: 'bar-input', placeholder: t('Tell MeeAi what to do'), autofocus: true, spellcheck: false })
const status = h('div', { class: 'bar-status' }, 'Ready')
const ask = h('div', { class: 'bar-ask hidden' })

const send = (mode: 'do' | 'preview') => {
  const text = input.value.trim()
  if (!text) return
  void bus.emit('meeai://command', { text, mode })
  input.value = ''
  status.textContent = 'Working on it'
}

input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') send(e.shiftKey ? 'preview' : 'do')
  if (e.key === 'Escape') void cmd.hideBar()
})

root.append(
  h('div', { class: 'bar' },
    h('div', { class: 'bar-orb' }),
    input,
    h('button', { class: 'btn danger small', title: 'Stop everything', onclick: () => void cmd.stopAll() }, icon('stop')),
  ),
  status,
  ask,
  h('div', { class: 'bar-hint' }, t('Enter to run, Shift+Enter to preview, Esc to close')),
)

bus.on('bar-focus', () => { input.focus(); input.select() })
window.addEventListener('focus', () => input.focus())

bus.on<{ state: string; last: string; ask: Ask | null }>('meeai://state', (s) => {
  status.textContent = s.last || (s.state === 'idle' ? 'Ready' : s.state)
  ask.classList.toggle('hidden', !s.ask)
  ask.replaceChildren()
  if (s.ask) ask.append(
    h('div', {}, s.ask.question),
    h('div', { class: 'row' },
      h('button', { class: 'btn primary small', onclick: () => void bus.emit('meeai://answer', { ok: true }) }, 'Allow'),
      h('button', { class: 'btn small', onclick: () => void bus.emit('meeai://answer', { ok: false }) }, 'Skip'),
    ),
  )
})
