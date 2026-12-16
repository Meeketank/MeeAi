import { getCurrentWindow } from '@tauri-apps/api/window'
import { bus, inTauri } from './native'
import { load } from './store'

interface Note { x: number; y: number; label: string }
const scale = window.devicePixelRatio || 1
const layer = document.getElementById('notes')!
const aura = document.getElementById('aura')!
const caption = document.getElementById('caption')!

// The overlay spans all monitors and may start left of or above the main screen; positions arrive in screen pixels.
// shortcut: one scale factor for all monitors, wrong by the ratio on mixed-DPI setups; per-monitor mapping would fix it.
let origin = { x: 0, y: 0 }
async function refreshOrigin() {
  if (inTauri()) { const p = await getCurrentWindow().outerPosition(); origin = { x: p.x, y: p.y } }
}
const at = (x: number, y: number) => ({ x: (x - origin.x) / scale, y: (y - origin.y) / scale })

function paint() {
  const s = load()
  document.body.style.setProperty('--c', s.noteBackground)
  document.body.style.setProperty('--t', s.noteColor)
  document.body.style.setProperty('--b', s.noteBackground)
  document.body.style.setProperty('--s', `${s.noteSize}px`)
}

const buddy = document.getElementById('buddy')!
const bubble = document.getElementById('bubble')!
// Sits just below and right of the spot, so it never covers what is being clicked.
function moveTo(p: { x: number; y: number }) {
  buddy.style.transform = `translate(${Math.min(p.x + 18, innerWidth - 56)}px, ${Math.min(p.y + 24, innerHeight - 56)}px)`
  buddy.classList.toggle('flip', p.x > innerWidth - 380)
}
// While it is aimed at a target it stays there; otherwise it follows your pointer.
let aimed = false
let pointer = { x: 0, y: 0 }
function flyTo(p: { x: number; y: number }) {
  aimed = true
  buddy.classList.add('flying')
  moveTo(p)
  setTimeout(() => buddy.classList.remove('flying'), 500)
}
function flyHome() { aimed = false; moveTo(pointer) }
bus.on<{ x: number; y: number }>('cursor', async ({ x, y }) => {
  if (!buddy.classList.contains('on')) return
  pointer = at(x, y)
  if (!aimed) moveTo(pointer)
})
function say(text: string) {
  bubble.textContent = text
  bubble.classList.toggle('on', !!text)
}

bus.on<Note>('annotate', async ({ x, y, label }) => {
  await refreshOrigin(); paint()
  const p = at(x, y)
  const ring = document.createElement('div')
  ring.className = 'ring'
  Object.assign(ring.style, { left: `${p.x - 28}px`, top: `${p.y - 28}px`, width: '56px', height: '56px' })
  const tag = document.createElement('div')
  tag.className = 'tag'
  tag.textContent = label
  Object.assign(tag.style, { left: `${Math.min(p.x + 36, innerWidth - 360)}px`, top: `${Math.max(p.y - 14, 8)}px` })
  layer.replaceChildren(ring, tag)
  flyTo(p)
})

bus.on<Note[]>('marks', async (marks) => {
  await refreshOrigin(); paint()
  const s = load()
  layer.replaceChildren(...marks.map((m) => {
    const p = at(m.x, m.y)
    const b = document.createElement('div')
    b.className = 'mark'
    b.textContent = m.label
    Object.assign(b.style, { left: `${p.x - 13}px`, top: `${p.y - 11}px`, background: s.noteBackground, color: s.noteColor })
    return b
  }))
})

bus.on('clear', () => { layer.replaceChildren(); flyHome() })

const pill = document.getElementById('pill')!
const pillText = document.getElementById('pilltext')!
const PILL: Record<string, string> = { thinking: 'Thinking', paused: 'Paused', done: 'Done', error: 'Needs a look', listening: 'Listening', dictating: 'Typing what you say', acting: 'Working', asking: 'Needs you' }
bus.on<{ on: boolean; mode: string; edge?: boolean }>('aura', ({ on, mode, edge }) => {
  aura.className = on && edge !== false ? `aura on ${mode}` : 'aura'
  // shortcut: centred on the overlay, which spans every monitor; with two side by side it sits between them.
  pill.className = on ? `pill on ${mode}` : 'pill'
  const flip = buddy.classList.contains('flip') ? ' flip' : ''
  buddy.className = on ? `buddy on ${mode}${flip}` : 'buddy'
  if (on) void refreshOrigin()
  else { say(''); aimed = false }
  if (on) pillText.textContent = PILL[mode] ?? ''
  buddy.style.setProperty('--lvl', '0')
  if (!on) caption.classList.remove('on')
})

// Voice level drives the thickness and brightness of the glow, so it breathes with your voice.
bus.on<{ level: number }>('aura-level', ({ level }) => {
  aura.style.setProperty('--lvl', String(Math.min(1, level)))
  pill.style.setProperty('--lvl', String(Math.min(1, level)))
  buddy.style.setProperty('--lvl', String(Math.min(1, level)))
})

let hideCaption = 0
bus.on<{ text: string; kind?: string }>('caption', ({ text, kind }) => {
  if (buddy.classList.contains('on')) {
    say(text)
    clearTimeout(hideCaption)
    hideCaption = window.setTimeout(() => say(''), 4500)
    return
  }
  caption.textContent = text
  caption.className = `caption on ${kind ?? ''}`
  clearTimeout(hideCaption)
  hideCaption = window.setTimeout(() => caption.classList.remove('on'), 4500)
})
