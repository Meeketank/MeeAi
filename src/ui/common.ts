import { h, icon } from './dom'
import { view, run, stop, setListening, holdStart, holdEnd, type Mode } from '../controller'
import { t } from '../i18n'

const STATE_TEXT: Record<string, string> = {
  idle: 'Ready', running: 'Working', waiting: 'Waiting for you', paused: 'Paused', done: 'Done', stopped: 'Stopped', failed: 'Stopped by an error',
}

export const stateLabel = (s: string) => t(STATE_TEXT[s] ?? s)
export const busy = () => ['running', 'waiting', 'paused'].includes(view.state)

export function orb(): HTMLElement {
  const mood = view.state === 'waiting' ? 'ask' : busy() ? 'work' : view.listening || view.holding ? 'listen' : 'idle'
  return h('div', { class: `orb ${mood}`, style: `--lvl:${view.level}` }, h('i'), h('i'), h('i'))
}

export function statePill(): HTMLElement {
  return h('span', { class: `pill ${view.state}` }, h('i'), stateLabel(view.state))
}

/** Tap to listen continuously, press and hold to talk once. */
export function micButton(): HTMLElement {
  let down = 0
  const b = h('button', { class: `btn icon mic ${view.listening ? 'hot' : ''} ${view.holding ? 'holding' : ''}`, title: t('Hold to talk') + ' / tap: always listen' }, icon('mic'))
  b.addEventListener('pointerdown', (e) => { down = performance.now(); b.setPointerCapture(e.pointerId); setTimeout(() => { if (down) void holdStart() }, 280) })
  b.addEventListener('pointerup', () => {
    const held = performance.now() - down
    down = 0
    if (held >= 280) void holdEnd()
    else void setListening(!view.listening)
  })
  return b
}

export function commandBox(onRun?: () => void): HTMLElement {
  let mode: Mode = 'do'
  const input = h('input', { class: 'cmd', placeholder: busy() ? t('Correct me or say stop') : t('Tell MeeAi what to do, for example: open notepad, then type "hello"'), spellcheck: false })
  const modes = h('div', { class: 'seg' })
  const paintModes = () => modes.replaceChildren(...([['do', 'Do it'], ['preview', 'Preview first'], ['teach', 'Teach me']] as const).map(([m, l]) =>
    h('button', { class: m === mode ? 'on' : '', onclick: () => { mode = m; paintModes() } }, t(l))))
  paintModes()
  const go = () => { const v = input.value; input.value = ''; void run(v, mode); onRun?.() }
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go() })
  return h('div', { class: 'cmdbox' },
    h('div', { class: 'cmdrow' },
      input,
      micButton(),
      h('button', { class: 'btn primary', onclick: go }, icon('send'), t('Go')),
      busy() ? h('button', { class: 'btn danger', onclick: stop }, icon('stop'), t('Stop')) : null,
    ),
    h('div', { class: 'cmdsub' }, modes, view.voiceError ? h('span', { class: 'err' }, view.voiceError) : null),
  )
}
