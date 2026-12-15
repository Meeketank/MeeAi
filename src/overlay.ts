import { bus } from './native'
import { load } from './store'

interface Note { x: number; y: number; label: string }
const scale = window.devicePixelRatio || 1

bus.on<Note>('annotate', ({ x, y, label }) => {
  const s = load()
  document.body.style.setProperty('--c', s.noteBackground)
  document.body.style.setProperty('--t', s.noteColor)
  document.body.style.setProperty('--b', s.noteBackground)
  document.body.style.setProperty('--s', `${s.noteSize}px`)
  const px = x / scale, py = y / scale
  const ring = document.createElement('div')
  ring.className = 'ring'
  Object.assign(ring.style, { left: `${px - 28}px`, top: `${py - 28}px`, width: '56px', height: '56px' })
  const tag = document.createElement('div')
  tag.className = 'tag'
  tag.textContent = label
  Object.assign(tag.style, { left: `${Math.min(px + 36, innerWidth - 360)}px`, top: `${Math.max(py - 14, 8)}px` })
  document.body.replaceChildren(ring, tag)
})
bus.on('clear', () => document.body.replaceChildren())
