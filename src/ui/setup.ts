import { h } from './dom'
import { invoke } from '@tauri-apps/api/core'
import { bus } from '../native'
import { BRAND } from '../core/brand'

type Brain = { state: string; item: string; pct: number; error: string }

/** Shown when the installer runs `meeai --setup`: the one-time download of the AI and voice models. */
export function setupScreen(root: HTMLElement) {
  const title = h('h2', {}, `Setting up ${BRAND.name}`)
  const what = h('p', { class: 'muted' }, 'Downloading the built-in AI and the private voice model. This happens once; updates keep them.')
  const bar = h('div', { class: 'setup-bar' }, h('i'))
  const line = h('p', {}, 'Starting...')
  const buttons = h('div', { class: 'row' })
  root.replaceChildren(h('section', { class: 'setup' }, h('span', { class: 'logo big' }), title, what, bar, line, buttons))
  const show = (b: Brain) => {
    ;(bar.firstChild as HTMLElement).style.width = `${b.pct}%`
    buttons.replaceChildren()
    if (b.state === 'downloading') line.textContent = `${b.item}: ${b.pct}%`
    else if (b.state === 'checking') line.textContent = `Checking ${b.item}...`
    else if (b.state === 'installed') { line.textContent = 'All set. MeeAi is ready.'; setTimeout(() => void invoke('setup_done'), 1200) }
    else if (b.state === 'error') {
      line.textContent = b.error
      buttons.replaceChildren(
        h('button', { class: 'btn primary', onclick: () => void invoke('setup_start') }, 'Try again'),
        h('button', { class: 'btn', onclick: () => void invoke('setup_done') }, 'Skip, finish later in the app'))
    }
  }
  void bus.on<Brain>('meeai://brain', show)
  void invoke('setup_start')
}
