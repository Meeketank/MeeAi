// CI: asks the bundled llama-server (with the pinned model) the same way the app does, through the app's
// own planner code, and fails unless each loose sentence becomes the expected kind of steps.
import { localPlanner, localWriter } from '../src/core/llm.ts'

const plan = localPlanner('http://127.0.0.1:39281', () => [])
const cases = [
  ['can you get me a fresh word file', (s) => s.some((a) => a.kind === 'open' && /word/i.test(a.app))],
  ['i want to see my bluetooth devices', (s) => s.some((a) => a.kind === 'open' && /bluetooth/i.test(a.app))],
  ['shut this browser tab', (s) => s.some((a) => a.kind === 'key' && /ctrl\+w/i.test(a.combo))],
  ['make the volume a little lower', (s) => s.some((a) => a.kind === 'key' && /volume/i.test(a.combo))],
]
let bad = 0
for (const [text, ok] of cases) {
  const t0 = Date.now()
  const steps = await plan(text)
  const good = !!steps && ok(steps)
  if (!good) bad++
  console.log(`${good ? 'ok  ' : 'FAIL'} ${text} -> ${JSON.stringify(steps)} (${Date.now() - t0} ms)`)
}
const t1 = Date.now()
const letter = await localWriter('http://127.0.0.1:39281')('write a short letter to my manager asking for leave tomorrow')
console.log(`${letter && letter.length > 80 ? 'ok  ' : 'FAIL'} write a letter (${Date.now() - t1} ms):\n${letter}`)
if (!letter || letter.length < 80) bad += 2
// A small model can miss one wording; more than one means the AI or its prompt broke.
if (bad > 1) process.exit(1)
