import { describe, expect, it } from 'vitest'
import { findApp } from './apps'
import { Session } from './session'
import { MockBridge } from './mock'
import { parseRules } from './rules'

const FAST = { quietMs: 10, timeoutMs: 300, pollMs: 5 }
const done = (s: Session) => new Promise<void>((r) => { const t = setInterval(() => { if (!['running', 'waiting', 'paused'].includes(s.state)) { clearInterval(t); r() } }, 5) })
const apps = new MockBridge().installed

describe('any installed app', () => {
  it('finds apps by spoken name, alias or a small typo', () => {
    expect(findApp('spotify', apps).best?.name).toBe('Spotify')
    expect(findApp('spotfy', apps).best?.name).toBe('Spotify')
    expect(findApp('winword', apps).best?.name).toBe('Word')
    expect(findApp('tally', apps).best?.name).toBe('Tally Prime')
    expect(findApp('photoshop', apps).best).toBeNull()
  })
  it('an exact name wins outright; an unclear one is a question', () => {
    expect(findApp('word', apps).ambiguous).toEqual([])
    expect(findApp('wor', apps).ambiguous.map((a) => a.name)).toEqual(['Word', 'WordPad'])
  })
  it('opens a desktop shortcut it was never told about', async () => {
    const b = new MockBridge()
    const s = new Session({ bridge: b, rules: () => parseRules(''), confirm: async () => true, pace: () => 0, settle: FAST })
    await s.say('open tally prime'); await done(s)
    expect(b.calls).toContain('launch:C:\\Users\\Public\\Desktop\\Tally Prime.lnk')
  })
  it('asks which one when two apps fit', async () => {
    const b = new MockBridge()
    const s = new Session({ bridge: b, rules: () => parseRules(''), confirm: async () => true, pace: () => 0, settle: FAST, choose: async () => 1 })
    await s.say('open wor'); await done(s)
    expect(b.calls).toContain('launch:shell:AppsFolder\\WordPad')
  })
  it('falls back to the name when nothing is installed under it', async () => {
    const b = new MockBridge()
    const s = new Session({ bridge: b, rules: () => parseRules(''), confirm: async () => true, pace: () => 0, settle: FAST })
    await s.say('open notepad'); await done(s)
    expect(b.calls).toContain('open:notepad')
  })
})

describe('open X that is not an app', () => {
  const mk = (choose?: () => Promise<number>) => {
    const b = new MockBridge()
    const s = new Session({ bridge: b, rules: () => parseRules(''), confirm: async () => true, pace: () => 0, settle: FAST, choose })
    return { b, s }
  }
  it('drops pointing words: "open blank document in it" is a new blank document', async () => {
    const { b, s } = mk()
    await s.say('open blank document in it'); await done(s)
    expect(b.calls).toContain('key:Ctrl+N')
    expect(b.calls.some((c) => c.startsWith('open:'))).toBe(false)
  })
  it('clicks a tile or button on screen with that name instead of starting a program', async () => {
    const { b, s } = mk()
    b.controls.push({ name: 'Single spaced (blank)', role: 'listitem', x: 300, y: 200, w: 90, h: 110, password: false })
    await s.say('open single spaced blank'); await done(s)
    expect(b.calls.some((c) => c.startsWith('click:'))).toBe(true)
    expect(b.calls.some((c) => c.startsWith('open:') || c.startsWith('launch:'))).toBe(false)
  })
  it('asks with the closest apps, and never passes a phrase to Windows', async () => {
    const { b, s } = mk(async () => 0)
    await s.say('open spotifi music player thing'); await done(s)
    expect(b.calls.some((c) => c.startsWith('open:'))).toBe(false)
  })
  it('says so when nothing fits', async () => {
    const { b, s } = mk()
    await s.say('open zzqx frobnicator'); await done(s)
    expect(b.calls.some((c) => c.startsWith('open:') || c.startsWith('launch:'))).toBe(false)
    expect(s.log.at(-1)?.text ?? '').toMatch(/could not find an app or a button/)
  })
})

describe('the built-in AI reads what the rules got wrong', () => {
  it('re-reads "open X" when X is no app and nothing on screen matches', async () => {
    const b = new MockBridge()
    const s = new Session({ bridge: b, rules: () => parseRules(''), confirm: async () => true, pace: () => 0, settle: FAST,
      plan: async () => [{ kind: 'key', combo: 'Ctrl+End' }] })
    await s.say('open the very bottom of this page'); await done(s)
    expect(b.calls).toContain('key:Ctrl+End')
    expect(b.calls.some((c) => c.startsWith('open:') || c.startsWith('launch:'))).toBe(false)
  })
})

describe('writing with the built-in AI', () => {
  it('types what the AI wrote', async () => {
    const b = new MockBridge()
    b.controls.push({ name: 'Text Editor', role: 'edit', x: 0, y: 200, w: 800, h: 400, password: false, focused: true, value: '' })
    const s = new Session({ bridge: b, rules: () => parseRules(''), confirm: async () => true, pace: () => 0, settle: FAST, compose: async () => 'Dear Sir, I request leave.' })
    await s.say('write a letter to my manager asking for leave'); await done(s)
    expect(b.calls).toContain('type:Dear Sir, I request leave.')
  })
  it('says so when the AI is not ready, and types nothing', async () => {
    const b = new MockBridge()
    const s = new Session({ bridge: b, rules: () => parseRules(''), confirm: async () => true, pace: () => 0, settle: FAST, compose: async () => null })
    await s.say('write a poem about rain'); await done(s)
    expect(b.calls.some((c) => c.startsWith('type:'))).toBe(false)
    expect(s.log.some((e) => /not ready/.test(e.text))).toBe(true)
  })
})
