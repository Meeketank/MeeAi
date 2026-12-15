import { describe, expect, it } from 'vitest'
import { spellFix } from './spell'
import { parse } from './parser'

describe('spelling', () => {
  it('fixes command words and says which', () => {
    const r = spellFix('open settings mic opetion')
    expect(r.text).toBe('open settings mic option')
    expect(r.fixes).toEqual([['opetion', 'option']])
    expect(parse(r.text).actions).toEqual([{ kind: 'open', app: 'ms-settings:privacy-microphone' }])
    expect(spellFix('opne notpad').text).toBe('open notepad')
    expect(spellFix('maximise the windw').text).toBe('maximise the window')
    expect(spellFix('open spotfy', ['Spotify']).text).toBe('open spotify')
  })
  it('never touches what is to be typed, names or numbers', () => {
    expect(spellFix('type helo wrld').text).toBe('type helo wrld')
    expect(spellFix('message rahul on whatsapp saying helo').text).toBe('message rahul on whatsapp saying helo')
    expect(spellFix('set volume to 50').text).toBe('set volume to 50')
  })
})

import { Session } from './session'
import { MockBridge } from './mock'
import { parseRules } from './rules'

describe('spelling in a real request', () => {
  it('fixes, says what it understood, and does it', async () => {
    const b = new MockBridge()
    const s = new Session({ bridge: b, rules: () => parseRules(''), confirm: async () => true, pace: () => 0, settle: { quietMs: 10, timeoutMs: 300, pollMs: 5 } })
    await s.say('opne spotfy')
    await new Promise((r) => { const t = setInterval(() => { if (!['running', 'waiting', 'paused'].includes(s.state)) { clearInterval(t); r(0) } }, 5) })
    expect(s.log.some((e) => e.text === 'I read that as: open spotify')).toBe(true)
    expect(b.calls.some((c) => c.startsWith('launch:') && c.includes('Spotify'))).toBe(true)
  })
})
