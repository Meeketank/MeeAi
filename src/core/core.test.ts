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

const make = (b: MockBridge, ok = true, rulesText = '') =>
  new Session({ bridge: b, rules: () => parseRules(rulesText), confirm: async () => ok, pace: () => 0 })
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
    const s = new Session({ bridge: b, rules: () => [], pace: () => 0, confirm: () => new Promise<boolean>((r) => { release = r }) })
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
    const s = new Session({ bridge: b, rules: () => [], confirm: async () => true, pace: () => 0, plan: async () => [{ kind: 'type', text: 'planned' } as Action] })
    await s.say('make it nice'); await done(s)
    expect(b.calls).toContain('type:planned')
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
