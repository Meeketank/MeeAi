import { describe, expect, it } from 'vitest'
import { Session, actionable } from './session'
import { MockBridge } from './mock'
import { parseRules } from './rules'
import { diff, fingerprint, looksBusy, settle } from './perception'
import { locate, nameScore } from './locate'
import { bonus, remember, type AppMemory } from './memory'
import { ClauseCommitter } from './stream'
import { redact } from './redact'
import { extractJson } from './llm'
import { parse } from './parser'
import type { Control, ScreenInfo } from './types'

const FAST = { quietMs: 10, timeoutMs: 300, pollMs: 5 }
const ctl = (name: string, role = 'button', x = 0, y = 0, extra: Partial<Control> = {}): Control => ({ name, role, x, y, w: 60, h: 24, password: false, enabled: true, ...extra })
const done = (s: Session) => new Promise<void>((r) => { const t = setInterval(() => { if (!['running', 'waiting', 'paused'].includes(s.state)) { clearInterval(t); r() } }, 5) })
function session(b: MockBridge, more: Partial<ConstructorParameters<typeof Session>[0]> = {}) {
  return new Session({ bridge: b, rules: () => parseRules(''), confirm: async () => true, pace: () => 0, settle: FAST, ...more })
}

describe('1. verified execution', () => {
  it('confirms a click by what changed on screen', async () => {
    const b = new MockBridge()
    b.controls = [ctl('Export', 'button', 10, 10)]
    b.effects.Export = (m) => { m.controls.push(ctl('Export complete', 'text', 10, 60)) }
    const s = session(b); await s.say('click Export'); await done(s)
    expect(s.log.some((l) => l.level === 'verified' && /new control appeared/.test(l.text))).toBe(true)
    expect(s.metrics[0].outcome).toBe('verified')
  })
  it('does not claim success when nothing visible happened', async () => {
    const b = new MockBridge(); b.controls = [ctl('Refresh', 'button', 10, 10)]
    const s = session(b); await s.say('click Refresh'); await done(s)
    expect(s.metrics[0].outcome).toBe('unverified')
    expect(s.log.some((l) => l.level === 'verified')).toBe(false)
  })
  it('checks typed text in the focused field and stops when it did not land', async () => {
    const b = new MockBridge(); b.controls = [ctl('Name', 'edit', 0, 0, { focused: true, value: '' })]
    const s = session(b); await s.say('type "Ravi"'); await done(s)
    expect(s.metrics[0].outcome).toBe('verified')
    const b2 = new MockBridge(); b2.echoTyping = false; b2.controls = [ctl('Name', 'edit', 0, 0, { focused: true, value: '' })]
    const s2 = session(b2); await s2.say('type "Ravi" then press enter'); await done(s2)
    expect(s2.metrics[0].outcome).toBe('failed')
    expect(b2.calls.some((c) => c.startsWith('key:'))).toBe(false)
  })
  it('verifies that an app opened', async () => {
    const b = new MockBridge(); const s = session(b); await s.say('open calculator'); await done(s)
    expect(s.metrics[0].outcome).toBe('verified')
  })
  it('pauses on an error message that appears after an action', async () => {
    const b = new MockBridge(); b.controls = [ctl('Save', 'button', 10, 10)]
    b.effects.Save = (m) => { m.controls.push(ctl('Error: access is denied', 'text', 10, 80)) }
    const s = session(b); await s.say('click Save then type "x"')
    await new Promise((r) => setTimeout(r, 120))
    expect(s.state).toBe('paused')
    expect(s.log.some((l) => /access is denied/.test(l.text))).toBe(true)
    expect(b.calls.some((c) => c.startsWith('type'))).toBe(false)
    s.stop()
  })
  it('waits for loading to finish instead of a fixed sleep', async () => {
    const b = new MockBridge(); b.controls = [ctl('Loading', 'progressbar')]
    setTimeout(() => { b.controls = [ctl('Ready', 'text')] }, 60)
    const r = await settle(b, { quietMs: 10, timeoutMs: 1000, pollMs: 5 })
    expect(r.timedOut).toBe(false)
    expect(r.ms).toBeGreaterThanOrEqual(50)
    expect(looksBusy(r.screen)).toBe(false)
  })
  it('diffs by stable identity', () => {
    const a: ScreenInfo = { windowTitle: 'A', process: 'x', controls: [ctl('OK', 'button', 0, 0, { id: 'ok' })] }
    const moved: ScreenInfo = { ...a, controls: [ctl('OK', 'button', 300, 0, { id: 'ok' })] }
    expect(diff(a, moved).appeared.length).toBe(0)
    expect(fingerprint(a)).not.toBe(fingerprint(moved))
  })
})

describe('2. confident locator', () => {
  it('forgives typos and prefers the right role', () => {
    expect(nameScore('Export', 'exprot')).toBeGreaterThan(0.6)
    const r = locate([ctl('Save', 'text', 0, 0), ctl('Save', 'button', 0, 40)], 'save', 'click')
    expect(r.best?.role).toBe('button')
  })
  it('steers away from disabled controls', () => {
    const r = locate([ctl('Submit', 'button', 0, 0, { enabled: false }), ctl('Submit form', 'button', 0, 50)], 'submit', 'click')
    expect(r.best?.name).toBe('Submit form')
  })
  it('asks when two look-alike controls tie, then remembers the answer', async () => {
    const b = new MockBridge(); b.controls = [ctl('Edit', 'button', 10, 10), ctl('Edit', 'button', 400, 400)]
    let memory: AppMemory = {}
    const asked: string[][] = []
    const s = session(b, { choose: async (_q, o) => (asked.push(o), 1), memory: { get: () => memory, set: (m) => { memory = m } } })
    await s.say('click Edit'); await done(s)
    expect(asked.length).toBe(1)
    expect(b.calls).toContain('click:430,412,left,false')
    const s2 = session(b, { choose: async (_q, o) => (asked.push(o), 0), memory: { get: () => memory, set: (m) => { memory = m } } })
    await s2.say('click Edit'); await done(s2)
    expect(asked.length).toBe(1)
  })
})

describe('3. operational memory', () => {
  it('raises trust with success and lowers it with failure', () => {
    const c = ctl('Export PDF')
    let m = remember({}, 'excel', 'export', c, true)
    m = remember(m, 'excel', 'export', c, true)
    const good = bonus(m, 'excel', 'export')(c)
    m = remember(m, 'excel', 'export', c, false); m = remember(m, 'excel', 'export', c, false); m = remember(m, 'excel', 'export', c, false)
    expect(bonus(m, 'excel', 'export')(c)).toBeLessThan(good)
    expect(bonus(m, 'word', 'export')(c)).toBe(0)
  })
})

describe('4. acting while you speak', () => {
  it('commits finished clauses only once they are stable', () => {
    const c = new ClauseCommitter()
    expect(c.push('open notepad')).toEqual([])
    expect(c.push('open notepad then type')).toEqual(['open notepad'])
    expect(c.push('open notepad then type "hello" then press')).toEqual([])
    expect(c.push('open notepad then type "hello" then press ctrl+s')).toEqual(['type "hello"'])
    expect(c.final('open notepad then type "hello" then press ctrl+s')).toBe('press ctrl+s')
  })
  it('does not act when the recogniser revises earlier words', () => {
    const c = new ClauseCommitter()
    c.push('open note pad then')
    expect(c.push('open notepad then type')).toEqual([])
  })
  it('treats "wait, only X" as a correction, not a stop', async () => {
    const b = new MockBridge(); b.controls = [ctl('Steel', 'button', 0, 0), ctl('BPSL', 'button', 0, 50)]
    const s = session(b, { pace: () => 30 })
    await s.say('wait 1 second then click BPSL')
    await s.say('wait, only click Steel instead')
    await done(s)
    expect(b.calls.some((c) => c.startsWith('click:30,12'))).toBe(true)
    expect(b.calls.some((c) => c.startsWith('click:30,62'))).toBe(false)
  })
})

describe('5. numbered marks', () => {
  it('numbers controls and clicks by number', async () => {
    const b = new MockBridge(); b.controls = [ctl('A', 'button', 0, 0), ctl('B', 'button', 100, 0), ctl('label', 'text', 0, 50)]
    const s = session(b)
    await s.say('show numbers'); await done(s)
    expect(b.calls).toContain('marks:2')
    await s.say('click 2'); await done(s)
    expect(b.calls).toContain('click:130,12,left,false')
  })
  it('judges the real control behind a number, so "click 2" cannot skip the delete check', async () => {
    const b = new MockBridge(); b.controls = [ctl('Open', 'button', 0, 0), ctl('Delete all', 'button', 100, 0)]
    const asked: string[] = []
    const s = session(b, { confirm: async (q) => (asked.push(q), false) })
    await s.say('show numbers'); await done(s)
    await s.say('click 2'); await done(s)
    expect(asked.length).toBe(1)
    expect(b.calls.some((c) => c.startsWith('click:'))).toBe(false)
  })
  it('parses number commands', () => {
    expect(parse('double click 12').actions[0]).toMatchObject({ kind: 'click', double: true, target: { mark: 12 } })
    expect(parse('7').actions[0]).toMatchObject({ kind: 'click', target: { mark: 7 } })
    expect(actionable([ctl('x', 'button', 0, 0), ctl('y', 'button', 2, 2)]).length).toBe(1)
  })
})

describe('supporting pieces', () => {
  it('switches windows by name', async () => {
    const b = new MockBridge(); const s = session(b)
    await s.say('go back to the spreadsheet'); await done(s)
    expect(b.calls).toContain('focus:excel')
    expect(s.metrics[0].outcome).toBe('verified')
  })
  it('removes secrets before planning', () => {
    expect(redact('card 4111 1111 1111 1111 and key sk-abcdefghijklmnop1234')).toBe('card [card number] and key [key]')
    expect(redact('invoice 1234 5678')).toBe('invoice 1234 5678')
  })
  it('reads schema-shaped model output', () => {
    expect(extractJson('{"steps":[{"kind":"say","text":"x"}]}')).toEqual([{ kind: 'say', text: 'x' }])
  })
})

describe('event-driven settle', () => {
  it('reads the screen once when the app is quiet, not every poll', async () => {
    const b = new MockBridge()
    let reads = 0
    const screen = b.screen.bind(b)
    b.screen = async () => { reads++; return screen() }
    let last = performance.now()
    b.quietMs = async () => performance.now() - last
    const r = await settle(b, { quietMs: 40, timeoutMs: 1000, pollMs: 5 })
    expect(r.timedOut).toBe(false)
    expect(reads).toBe(1)
    expect(r.ms).toBeGreaterThanOrEqual(39)
    // An app that keeps changing is waited out until the timeout.
    reads = 0
    const busy = setInterval(() => { last = performance.now() }, 5)
    const r2 = await settle(b, { quietMs: 40, timeoutMs: 150, pollMs: 5 })
    clearInterval(busy)
    expect(r2.timedOut).toBe(true)
    expect(reads).toBe(1)
  })
})
