import { describe, expect, it } from 'vitest'
import { EchoGuard } from './echo'

describe('echo guard', () => {
  const g = () => { const e = new EchoGuard(); e.started('Opening Word', 0); return e }
  it('ignores its own voice while talking and just after', () => {
    expect(g().isMine('opening word', false, 500)).toBe(true)
    expect(g().isMine('open the world', false, 500)).toBe(true) // misheard, still its own
    expect(g().isMine('Opening Word.', false, 5000)).toBe(true) // late transcript
    expect(g().isMine('anything at all', true, 9000)).toBe(true)
  })
  it('lets the person stop it mid-sentence, but not by its own "stop"', () => {
    expect(g().isMine('stop', false, 500)).toBe(false)
    const e = new EchoGuard(); e.started('You asked me to stop.', 0)
    expect(e.isMine('stop', false, 500)).toBe(true)
  })
  it('obeys the person once it is quiet, including an answer to its question', () => {
    const e = g(); e.cut(1000)
    expect(e.isMine('type hello', false, 2500)).toBe(false)
    const q = new EchoGuard(); q.started('Which app did you mean: Google Chrome or Microsoft Edge?', 0); q.cut(3000)
    expect(q.isMine('google chrome', false, 5000)).toBe(false)
  })
})
