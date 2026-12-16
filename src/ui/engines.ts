import { h } from './dom'
import { cmd, bridge, inTauri } from '../native'
import { isLoopback, splitArgs } from '../core/llm'
import { settings, update } from '../store'
import { view, startBrain } from '../controller'

let status: Record<string, boolean> = {}
let note = ''
const repaint = () => document.dispatchEvent(new Event('engines'))

async function refreshStatus() {
  if (!inTauri()) return
  status = Object.fromEntries((await cmd.engineStatus()).map((s) => [s.name, s.running]))
}

async function ping(url: string, path: string): Promise<boolean> {
  if (!isLoopback(url)) return false
  try { return (await fetch(url.replace(/\/$/, '') + path, { signal: AbortSignal.timeout(2500) })).status < 500 } catch { return false }
}

function engineCard(key: 'llm' | 'stt', title: string, blurb: string, weak: string, health: string) {
  const s = settings()
  const exe = h('input', { placeholder: key === 'llm' ? 'Path to llama-server.exe' : 'Path to whisper-server.exe', value: key === 'llm' ? s.llmExe : s.sttExe })
  const args = h('input', { placeholder: key === 'llm' ? 'Arguments, for example -m C:\\models\\qwen2.5-3b-instruct-q4.gguf' : 'Arguments, for example -m C:\\models\\ggml-small.en.bin', value: key === 'llm' ? s.llmArgs : s.sttArgs })
  const url = h('input', { value: key === 'llm' ? s.llmUrl : s.sttUrl })
  const save = () => update(key === 'llm' ? { llmExe: exe.value, llmArgs: args.value, llmUrl: url.value } : { sttExe: exe.value, sttArgs: args.value, sttUrl: url.value })
  const port = () => Number(new URL(url.value).port || 8080)
  return h('div', { class: 'card' },
    h('div', { class: 'rowitem' }, h('h3', {}, title), h('span', { class: `pill ${status[key] ? 'running' : 'idle'}` }, h('i'), status[key] ? 'Running' : 'Off')),
    h('p', { class: 'muted' }, blurb), h('p', { class: 'weak' }, weak),
    exe, args, url,
    h('div', { class: 'row' },
      h('button', { class: 'btn primary', onclick: async () => { save(); try { await cmd.engineStart(key, exe.value, splitArgs(args.value), port()); note = 'Starting. Large models can take a minute to load.' } catch (e) { note = String(e) } await refreshStatus(); repaint() } }, 'Start'),
      h('button', { class: 'btn', onclick: async () => { await cmd.engineStop(key); await refreshStatus(); repaint() } }, 'Stop'),
      h('button', { class: 'btn', onclick: async () => { save(); note = (await ping(url.value, health)) ? 'The engine answers on this PC.' : 'No answer yet. Check the path, model file and port.'; repaint() } }, 'Test'),
    ),
  )
}

/** The built-in brain and voice: real state from the app, nothing to fill in. */
function builtinCard() {
  const b = view.brain
  const label = b.state === 'ready' ? 'Ready' : b.state === 'downloading' ? `Downloading ${b.pct}%` : b.state === 'error' ? 'Stopped' : b.state === 'off' ? 'Off' : 'Starting'
  const cls = b.state === 'ready' ? 'running' : b.state === 'error' ? 'failed' : 'idle'
  return h('div', { class: 'card' },
    h('div', { class: 'rowitem' }, h('h3', {}, 'Built-in brain and voice'), h('span', { class: `pill ${cls}` }, h('i'), label)),
    h('p', { class: 'muted' }, b.state === 'ready' ? `Brain: ${b.item}. Voice: ${b.stt_url ? 'MeeAi private voice (Whisper) is running.' : 'Windows speech (the private voice did not start).'}` : b.error || 'MeeAi starts its brain and voice by itself.'),
    h('div', { class: 'row' },
      h('button', { class: 'btn', onclick: () => { startBrain(); note = 'Restarting the built-in brain and voice.'; repaint() } }, 'Restart'),
      h('button', { class: 'btn', onclick: async () => {
        const ok = await Promise.all([b.url ? ping(b.url, '/health') : false, b.stt_url ? ping(b.stt_url, '/') : false])
        note = `Brain ${ok[0] ? 'answers' : 'does not answer'}. Private voice ${ok[1] ? 'answers' : 'does not answer'}.`; repaint() } }, 'Test')),
  )
}

export function enginesView(): HTMLElement {
  const root = h('section', {})
  const draw = () => {
    root.replaceChildren(
      h('h2', {}, 'Engines'),
      h('p', { class: 'muted' }, 'Everything below runs on this PC. Nothing is uploaded.'),
      h('div', { class: 'card' },
        h('div', { class: 'rowitem' }, h('h3', {}, 'Reading the screen'), h('span', { class: 'pill done' }, h('i'), 'Built in')),
        h('p', { class: 'muted' }, 'Windows UI Automation gives the exact name and place of buttons, fields, menus and tables. Windows OCR reads text in apps that expose nothing. No model needed.'),
        h('p', { class: 'weak' }, 'Weaker than a cloud vision model: it does not understand charts or pictures, only text and controls.'),
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async () => {
          try { const s = await bridge.screen(); const o = await bridge.ocr().catch(() => []); note = `Controls seen in the front window: ${s.controls.length}. Text lines found by OCR: ${o.length}.` } catch (e) { note = String(e) } repaint() } }, 'Test reading')),
      ),
      builtinCard(),
      h('details', { class: 'card' },
        h('summary', {}, 'Use your own engines instead (advanced)'),
        h('p', { class: 'muted' }, 'Only needed if you want a different model. MeeAi already runs its own brain and voice.'),
        engineCard('llm', 'Your brain engine', 'A language model (GGUF) served by llama.cpp.', 'Leave empty to use the built-in brain.', '/health'),
        engineCard('stt', 'Your voice engine', 'whisper.cpp server.', 'Leave empty to use the built-in voice.', '/'),
      ),
      ...(note ? [h('div', { class: 'toast' }, note)] : []),
    )
  }
  document.addEventListener('engines', draw, { once: true })
  draw(); void refreshStatus().then(draw)
  return root
}
