import { h } from './dom'
import { cmd, bridge, inTauri } from '../native'
import { isLoopback, splitArgs } from '../core/llm'
import { settings, update } from '../store'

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

export function enginesView(): HTMLElement {
  const root = h('section', {})
  const draw = () => {
    root.replaceChildren(
      h('h2', {}, 'Engines'),
      h('p', { class: 'muted' }, 'Everything below runs on this PC. Nothing is uploaded and nothing is downloaded for you. You choose and place the files.'),
      h('div', { class: 'card' },
        h('div', { class: 'rowitem' }, h('h3', {}, 'Reading the screen'), h('span', { class: 'pill done' }, h('i'), 'Built in')),
        h('p', { class: 'muted' }, 'Windows UI Automation gives the exact name and place of buttons, fields, menus and tables. Windows OCR reads text in apps that expose nothing. No model needed.'),
        h('p', { class: 'weak' }, 'Weaker than a cloud vision model: it does not understand charts or pictures, only text and controls.'),
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async () => {
          try { const s = await bridge.screen(); const o = await bridge.ocr().catch(() => []); note = `Controls seen in the front window: ${s.controls.length}. Text lines found by OCR: ${o.length}.` } catch (e) { note = String(e) } repaint() } }, 'Test reading')),
      ),
      engineCard('llm', 'Brain (optional)', 'A small local language model (GGUF) served by llama.cpp turns free-form requests into steps. Without it, MeeAi understands short step-by-step commands.', 'Weaker than a cloud model: keep tasks short and use Preview first. A 3 to 8 billion parameter model is the practical range.', '/health'),
      engineCard('stt', 'Voice (optional)', 'whisper.cpp turns your speech into text. It listens continuously, so you can interrupt by saying stop.', 'Accuracy drops with noise and strong accents. Use a small.en or larger model.', '/'),
      ...(note ? [h('div', { class: 'toast' }, note)] : []),
    )
  }
  document.addEventListener('engines', draw, { once: true })
  draw(); void refreshStatus().then(draw)
  return root
}
