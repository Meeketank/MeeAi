import { describe, expect, it } from 'vitest'
import { parse, isStopWord } from './parser'
import { assess } from './safety'
import { parseRules, checkRules } from './rules'
import { Session } from './session'
import { MockBridge } from './mock'
import { extractJson, isLoopback, validate, localPlanner } from './llm'
import type { Action, ScreenInfo } from './types'

const screen = (title = 'Notepad', controls: ScreenInfo['controls'] = []): ScreenInfo => ({ windowTitle: title, process: 'x', controls })

describe('parser', () => {
  it('reads chained steps and quoted text', () => {
    const r = parse('Open notepad, then type "hello, then bye" and then press ctrl+s')
    expect(r.unknown).toEqual([])
    expect(r.actions).toEqual([
      { kind: 'open', app: 'notepad' },
      { kind: 'type', text: 'hello, then bye' },
      { kind: 'key', combo: 'Ctrl+S' },
    ])
  })
  it('reads clicks, scrolls, waits', () => {
    const r = parse('double click the Report icon; right click Save button; scroll down 5; wait 2 seconds')
    expect(r.actions[0]).toMatchObject({ kind: 'click', double: true, target: { name: 'Report' } })
    expect(r.actions[1]).toMatchObject({ kind: 'click', button: 'right', target: { name: 'Save' } })
    expect(r.actions[2]).toEqual({ kind: 'scroll', dy: 5 })
    expect(r.actions[3]).toEqual({ kind: 'wait', ms: 2000 })
  })
  it('keeps what it cannot read', () => {
    expect(parse('juggle the pixels').unknown).toEqual(['juggle the pixels'])
  })
  it('knows stop words', () => {
    expect(isStopWord('Stop')).toBe(true)
    expect(isStopWord('wait, only Steel')).toBe(true)
    expect(isStopWord('open excel')).toBe(false)
  })
})

describe('safety', () => {
  it('asks before irreversible, outward and money clicks', () => {
    for (const n of ['Delete', 'Send', 'Place order']) {
      expect(assess({ kind: 'click', target: { name: n } }, screen()).risk).toBe('confirm')
    }
    expect(assess({ kind: 'click', target: { name: 'Save' } }, screen()).risk).toBe('safe')
  })
  it('blocks login and banking screens and password fields', () => {
    expect(assess({ kind: 'click', target: { name: 'OK' } }, screen('HDFC NetBanking - Chrome')).risk).toBe('blocked')
    const pw = screen('Form', [{ name: 'Pass', role: 'edit', x: 0, y: 0, w: 1, h: 1, password: true }])
    expect(assess({ kind: 'type', text: 'abc' }, pw).risk).toBe('blocked')
  })
  it('confirms dangerous keys and shell text', () => {
    expect(assess({ kind: 'key', combo: 'Shift+Delete' }, screen()).risk).toBe('confirm')
    expect(assess({ kind: 'type', text: 'rm -rf /' }, screen()).risk).toBe('confirm')
  })
})

describe('rules', () => {
  const rules = parseRules('Ask before deleting anything\nNever send an email without my approval\nNever touch the payroll file\nUse Indian number formatting')
  it('parses kinds', () => {
    expect(rules.map((r) => r.kind)).toEqual(['confirm', 'confirm', 'block', 'note'])
  })
  it('matches actions', () => {
    expect(checkRules(rules, { kind: 'click', target: { name: 'Remove file' } })?.risk).toBe('confirm')
    expect(checkRules(rules, { kind: 'click', target: { name: 'Open payroll' } })?.risk).toBe('blocked')
    expect(checkRules(rules, { kind: 'click', target: { name: 'Save' } })).toBeNull()
  })
})

const FAST = { quietMs: 10, timeoutMs: 200, pollMs: 5 }
const make = (b: MockBridge, ok = true, rulesText = '') =>
  new Session({ bridge: b, rules: () => parseRules(rulesText), confirm: async () => ok, pace: () => 0, settle: FAST })
const done = (s: Session) => new Promise<void>((r) => { const t = setInterval(() => { if (!['running', 'waiting', 'paused'].includes(s.state)) { clearInterval(t); r() } }, 5) })

describe('session', () => {
  it('runs a plan', async () => {
    const b = new MockBridge(); const s = make(b)
    await s.say('click Save then type "hi"'); await done(s)
    expect(b.calls).toContain('click:130,112,left,false')
    expect(b.calls).toContain('type:hi')
    expect(s.state).toBe('done')
  })
  it('skips a risky step when declined and does it when allowed', async () => {
    const b = new MockBridge(); const s = make(b, false)
    await s.say('click Delete'); await done(s)
    expect(b.calls.some((c) => c.startsWith('click'))).toBe(false)
    const b2 = new MockBridge(); const s2 = make(b2, true)
    await s2.say('click Delete'); await done(s2)
    expect(b2.calls.some((c) => c.startsWith('click'))).toBe(true)
  })
  it('never acts on a blocked screen', async () => {
    const b = new MockBridge(); b.title = 'Sign in - Bank'; const s = make(b)
    await s.say('type "1234"'); await done(s)
    expect(b.calls.some((c) => c.startsWith('type'))).toBe(false)
    expect(s.log.some((l) => l.level === 'blocked')).toBe(true)
  })
  it('custom block rules win', async () => {
    const b = new MockBridge(); const s = make(b, true, 'Never click Save')
    await s.say('click Save'); await done(s)
    expect(b.calls.some((c) => c.startsWith('click'))).toBe(false)
  })
  it('pauses when the user takes over', async () => {
    const b = new MockBridge(); b.takeOver = true; const s = make(b)
    await s.say('type "x"')
    await new Promise((r) => setTimeout(r, 60))
    expect(s.state).toBe('paused')
    expect(b.calls.some((c) => c.startsWith('type'))).toBe(false)
    s.resume(); await done(s)
    expect(b.calls).toContain('type:x')
  })
  it('stop wins and rejects open questions', async () => {
    const b = new MockBridge()
    let release: (v: boolean) => void = () => {}
    const s = new Session({ bridge: b, rules: () => [], pace: () => 0, settle: FAST, confirm: () => new Promise<boolean>((r) => { release = r }) })
    await s.say('click Delete then type "x"')
    await new Promise((r) => setTimeout(r, 30))
    expect(s.state).toBe('waiting')
    s.stop(); await done(s)
    release(true)
    expect(b.calls.some((c) => c.startsWith('click') || c.startsWith('type'))).toBe(false)
    expect(s.state).toBe('stopped')
  })
  it('uses the local planner for unknown sentences', async () => {
    const b = new MockBridge()
    const s = new Session({ bridge: b, rules: () => [], confirm: async () => true, pace: () => 0, settle: FAST, plan: async () => [{ kind: 'type', text: 'planned' } as Action] })
    await s.say('make it nice'); await done(s)
    expect(b.calls).toContain('type:planned')
  })
})

describe('redirect', () => {
  const slow = () => { const b = new MockBridge(); const s = new Session({ bridge: b, rules: () => [], confirm: async () => true, pace: () => 40, settle: FAST }); return { b, s } }
  it('"no, ..." drops the old plan and follows the new one', async () => {
    const { b, s } = slow()
    await s.say('type "a" then type "b" then type "c"')
    await s.say('no, type "z"'); await done(s)
    expect(b.calls).toContain('type:z')
    expect(b.calls).not.toContain('type:c')
  })
  it('"no, stop" still stops', async () => {
    const { b, s } = slow()
    await s.say('type "a" then type "b"')
    await s.say('no, stop'); await done(s)
    expect(s.state).toBe('stopped')
    expect(b.calls).not.toContain('type:b')
  })
})

describe('llm', () => {
  it('only talks to this PC', () => {
    expect(isLoopback('http://127.0.0.1:8080')).toBe(true)
    expect(isLoopback('https://api.example.com')).toBe(false)
  })
  it('drops malformed steps', () => {
    expect(validate([{ kind: 'type', text: 'a' }, { kind: 'format_disk' }, { kind: 'wait', ms: 1e9 }, 5])).toEqual([{ kind: 'type', text: 'a' }, { kind: 'wait', ms: 30000 }])
    expect(extractJson('Sure: [{"kind":"say","text":"x"}] ok')).toEqual([{ kind: 'say', text: 'x' }])
  })
  it('refuses non-local planners without calling fetch', async () => {
    let called = false
    const p = localPlanner('https://evil.example', () => [], (async () => { called = true; return new Response('') }) as typeof fetch)
    expect(await p('x')).toBeNull(); expect(called).toBe(false)
  })
})

import { variables, fill, addPlaybook, findByName } from './playbooks'
import { receipt } from './audit'
import { encodeWav, Vad, clean } from './voice'
import { trustFor } from './trust'

describe('extras', () => {
  it('previews without acting', async () => {
    const b = new MockBridge(); const s = make(b)
    await s.preview('click Delete then type "x"')
    expect(b.calls.some((c) => c.startsWith('click') || c.startsWith('type'))).toBe(false)
    expect(b.calls.some((c) => c.startsWith('note:'))).toBe(true)
    expect(s.log.some((l) => l.level === 'confirm' && l.text.startsWith('Would click Delete'))).toBe(true)
  })
  it('teaches step by step and can end early', async () => {
    const b = new MockBridge(); const s = make(b); const seen: string[] = []
    await s.teach('click Save then click Send then click Delete', async (step, n) => { seen.push(step); return n < 2 })
    expect(seen).toEqual(['click Save', 'click Send'])
    expect(b.calls.some((c) => c.startsWith('click:'))).toBe(false)
  })
  it('hands-off and ask trust levels', async () => {
    const b = new MockBridge()
    const s = new Session({ bridge: b, rules: () => [], confirm: async () => true, pace: () => 0, settle: FAST, trust: () => ({ notepad: 'hands-off' }) })
    await s.say('type "x"'); await done(s)
    expect(b.calls.some((c) => c.startsWith('type'))).toBe(false)
    expect(trustFor('KeePassXC.exe', {})).toBe('hands-off')
    expect(trustFor('calc', {})).toBe('normal')
    const asked: string[] = []
    const b2 = new MockBridge()
    const s2 = new Session({ bridge: b2, rules: () => [], confirm: async (q) => (asked.push(q), true), pace: () => 0, settle: FAST, trust: () => ({ notepad: 'ask' }) })
    await s2.say('type "x"'); await done(s2)
    expect(asked.length).toBe(1)
    expect(b2.calls).toContain('type:x')
  })
  it('falls back to OCR to find a control', async () => {
    const b = new MockBridge(); b.controls = []
    b.ocrLines = [{ name: 'Export report', role: 'ocr', x: 10, y: 20, w: 100, h: 20, password: false }]
    const s = make(b)
    await s.say('click export'); await done(s)
    expect(b.calls).toContain('click:60,30,left,false')
  })
  it('playbooks fill variables and match by name', () => {
    expect(variables('open excel then type {month} report {month}')).toEqual(['month'])
    expect(fill('type {month}', { month: 'June' })).toBe('type June')
    const l = addPlaybook(addPlaybook([], 'Monthly report', 'open excel'), 'monthly report', 'open word')
    expect(l.length).toBe(1)
    expect(findByName(l, 'run the monthly report playbook')?.text).toBe('open word')
  })
  it('receipts count what happened', () => {
    const r = receipt('x', [{ at: 0, level: 'action', text: 'click Save' }, { at: 1, level: 'blocked', text: 'no' }])
    expect(r).toContain('Actions: 1, checked on screen: 0, questions asked: 0, refused: 1')
  })
  it('wav and speech detector', () => {
    const w = encodeWav(new Float32Array(160))
    expect(w.length).toBe(44 + 320)
    expect(String.fromCharCode(...w.slice(0, 4))).toBe('RIFF')
    const v = new Vad(0.01, 2, 3)
    const loud = new Float32Array(320).fill(0.2), quiet = new Float32Array(320)
    expect([v.push(loud), v.push(loud)]).toEqual([null, 'start'])
    expect([v.push(quiet), v.push(quiet), v.push(quiet)]).toEqual([null, null, 'end'])
  })
  it('a steady fan never counts as speech, a voice over it does', () => {
    const v = new Vad()
    const fan = new Float32Array(320).fill(0.03), voice = new Float32Array(320).fill(0.25)
    for (let i = 0; i < 3000; i++) expect(v.push(fan)).toBeNull()
    const ev = Array.from({ length: 6 }, () => v.push(voice))
    expect(ev.at(-1)).toBe('start')
    // Noise that started the detector cannot keep it open for ever.
    const w = new Vad()
    w.push(new Float32Array(320).fill(0.001))
    const ends = Array.from({ length: 4000 }, () => w.push(fan))
    expect(ends).toContain('start')
    expect(ends.lastIndexOf('end')).toBeGreaterThan(ends.indexOf('start'))
  })
  it('drops what whisper makes up from noise', () => {
    expect(clean(' Thank you.')).toBe('')
    expect(clean('[BLANK_AUDIO]')).toBe('')
    expect(clean('(fan whirring)')).toBe('')
    expect(clean('♪ ♪')).toBe('')
    expect(clean('open notepad')).toBe('open notepad')
    expect(clean('thank you for the mail, reply to Ravi')).toBe('thank you for the mail, reply to Ravi')
  })
})

import { splitArgs } from './llm'
it('splits engine arguments with quotes', () => {
  expect(splitArgs('-m "C:\\my models\\a.gguf" -c 4096')).toEqual(['-m', 'C:\\my models\\a.gguf', '-c', '4096'])
})
