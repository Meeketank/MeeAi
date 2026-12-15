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
