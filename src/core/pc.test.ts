import { describe, expect, it } from 'vitest'
import { parse } from './parser'
import { calc } from './pc'
import { Session } from './session'
import { MockBridge } from './mock'
import { checkRules, parseRules } from './rules'

const one = (s: string) => parse(s).actions
const FAST = { quietMs: 10, timeoutMs: 300, pollMs: 5 }
const done = (s: Session) => new Promise<void>((r) => { const t = setInterval(() => { if (!['running', 'waiting', 'paused'].includes(s.state)) { clearInterval(t); r() } }, 5) })
const mk = (b: MockBridge, more = {}) => new Session({ bridge: b, rules: () => parseRules(''), confirm: async () => true, pace: () => 0, settle: FAST, ...more })

describe('everyday PC', () => {
  it('sound and media', () => {
    expect(one('volume up')).toEqual([{ kind: 'key', combo: 'VolumeUp', times: 5 }])
    expect(one('turn the volume down by 20')).toEqual([{ kind: 'key', combo: 'VolumeDown', times: 10 }])
    expect(one('mute')).toEqual([{ kind: 'key', combo: 'VolumeMute' }])
    expect(one('pause the music')).toEqual([{ kind: 'key', combo: 'PlayPause' }])
    expect(one('next song')).toEqual([{ kind: 'key', combo: 'NextTrack' }])
  })
  it('windows tools and settings', () => {
    expect(one('lock my pc')).toEqual([{ kind: 'key', combo: 'Win+L' }])
    expect(one('take a screenshot')).toEqual([{ kind: 'key', combo: 'Win+Shift+S' }])
    expect(one('open bluetooth settings')).toEqual([{ kind: 'open', app: 'ms-settings:bluetooth' }])
    expect(one('turn on wifi')).toEqual([{ kind: 'open', app: 'ms-settings:network-wifi' }])
    expect(one('find files named budget 2026')).toEqual([{ kind: 'open', app: 'search-ms:query=budget%202026' }])
  })
  it('drafts mail without sending', () => {
    expect(one('draft a mail to ravi@acme.com about Friday review saying the deck is ready')).toEqual([{ kind: 'open', app: 'mailto:ravi@acme.com?subject=Friday%20review&body=the%20deck%20is%20ready' }])
    const g = one('write an email to ravi@acme.com in gmail subject Hi saying see you')[0]
    expect(g.kind === 'open' && g.app.startsWith('https://mail.google.com/mail/?view=cm&fs=1&to=ravi%40acme.com&su=Hi&body=see%20you')).toBe(true)
  })
  it('sums, time and reading', () => {
    expect(calc('25 x 4 + 10')).toBe(110)
    expect(calc('10 percent of 250')).toBe(25)
    expect(calc('alert(1)')).toBeNull()
    expect(one('what is 12 times 12')).toEqual([{ kind: 'say', text: '12 times 12 = 144' }])
    expect(one('read this')).toEqual([{ kind: 'read' }])
    expect(one('scroll until you see Total')[0]).toMatchObject({ kind: 'annotate', seek: true, target: { name: 'Total' } })
  })
})

describe('reading and seeking on screen', () => {
  it('reads text aloud in reading order, skipping buttons and passwords', async () => {
    const b = new MockBridge()
    b.controls = [
      { name: 'Second line', role: 'text', x: 0, y: 40, w: 50, h: 10, password: false },
      { name: 'First line', role: 'text', x: 0, y: 10, w: 50, h: 10, password: false },
      { name: 'Save', role: 'button', x: 0, y: 0, w: 50, h: 10, password: false },
      { name: 'secret', role: 'edit', x: 0, y: 60, w: 50, h: 10, password: true },
    ]
    const said: string[] = []
    const s = mk(b, { speak: (t: string) => said.push(t) })
    await s.say('read this'); await done(s)
    expect(said).toEqual(['First line\nSecond line'])
  })
  it('scrolls until the thing appears', async () => {
    const b = new MockBridge()
    let n = 0
    b.scroll = async () => { n++; if (n === 3) b.controls.push({ name: 'Total', role: 'text', x: 5, y: 500, w: 40, h: 12, password: false }); b.title = `page ${n}` }
    const s = mk(b)
    await s.say('scroll until you see Total'); await done(s)
    expect(n).toBe(3)
    expect(b.calls.some((c) => c.startsWith('note:') && c.endsWith('Total'))).toBe(true)
  })
})

describe('Hindi for everyday PC', () => {
  it('awaaz, gaana, padho', () => {
    expect(one('awaaz badhao')[0]).toMatchObject({ combo: 'VolumeUp', times: 5 })
    expect(one('आवाज़ कम करो')[0]).toMatchObject({ kind: 'key', combo: 'VolumeDown' })
    expect(one('gaana roko')).toEqual([{ kind: 'key', combo: 'PlayPause' }])
    expect(one('ye padho')).toEqual([{ kind: 'read' }])
    expect(one('screenshot lo')).toEqual([{ kind: 'key', combo: 'Win+Shift+S' }])
  })
})

describe('rules need the whole meaning, not one shared word', () => {
  const rules = parseRules('Never send an email without my approval\nNever touch passwords or banking pages')
  const verdict = (s: string) => checkRules(rules, parse(s).actions[0])
  it('a mail draft is not a send', () => {
    expect(verdict('draft a mail to ravi@acme.com about Friday')).toBeNull()
    expect(verdict('click send email')?.risk).toBe('confirm')
  })
  it('"pages" alone is not "banking pages"', () => {
    expect(verdict('scroll until you see next page')).toBeNull()
    expect(verdict('click banking page')?.risk).toBe('blocked')
    expect(verdict('click password')?.risk).toBe('blocked')
  })
})

describe('settings named anywhere in the sentence', () => {
  it('opens the right Windows page', () => {
    expect(parse('open mic setting in windows settings app').actions).toEqual([{ kind: 'open', app: 'ms-settings:privacy-microphone' }])
    expect(parse('open bluetooth setting').actions).toEqual([{ kind: 'open', app: 'ms-settings:bluetooth' }])
    expect(parse('please open the settings app').actions).toEqual([{ kind: 'open', app: 'ms-settings:' }])
  })
})
