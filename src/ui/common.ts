import { h, icon } from './dom'
import { view, run, stop, setListening, type Mode } from '../controller'

const STATE_TEXT: Record<string, string> = {
  idle: 'Ready', running: 'Working', waiting: 'Waiting for you', paused: 'Paused', done: 'Done', stopped: 'Stopped', failed: 'Stopped by an error',
}

export const stateLabel = (s: string) => STATE_TEXT[s] ?? s
export const busy = () => ['running', 'waiting', 'paused'].includes(view.state)

export function orb(): HTMLElement {
  const mood = view.state === 'waiting' ? 'ask' : busy() ? 'work' : view.listening ? 'listen' : 'idle'
  return h('div', { class: `orb ${mood}`, style: `--lvl:${view.level}` }, h('i'), h('i'), h('i'))
}

export function statePill(): HTMLElement {
  return h('span', { class: `pill ${view.state}` }, h('i'), stateLabel(view.state))
}

export function commandBox(onRun?: () => void): HTMLElement {
  let mode: Mode = 'do'
  const input = h('input', { class: 'cmd', placeholder: busy() ? 'Correct me or say stop' : 'Tell MeeAi what to do, for example: open notepad, then type "hello"', spellcheck: false })
  const modes = h('div', { class: 'seg' })
  const paintModes = () => modes.replaceChildren(...([['do', 'Do it'], ['preview', 'Preview first'], ['teach', 'Teach me']] as const).map(([m, l]) =>
    h('button', { class: m === mode ? 'on' : '', onclick: () => { mode = m; paintModes() } }, l)))
  paintModes()
  const go = () => { const v = input.value; input.value = ''; void run(v, mode); onRun?.() }
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go() })
  return h('div', { class: 'cmdbox' },
    h('div', { class: 'cmdrow' },
      input,
      h('button', { class: `btn icon ${view.listening ? 'hot' : ''}`, title: view.listening ? 'Stop listening' : 'Listen (needs the voice engine)', onclick: () => void setListening(!view.listening) }, icon('mic')),
      h('button', { class: 'btn primary', onclick: go }, icon('send'), 'Go'),
      busy() ? h('button', { class: 'btn danger', onclick: stop }, icon('stop'), 'Stop') : null,
    ),
    h('div', { class: 'cmdsub' }, modes, view.voiceError ? h('span', { class: 'err' }, view.voiceError) : null),
  )
}
