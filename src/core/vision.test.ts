import { describe, expect, it } from 'vitest'
import { localSeer } from './llm'
import { MockBridge } from './mock'
import { Session } from './session'

const reply = (content: string) => (async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }))) as unknown as typeof fetch

describe('looking at the screen', () => {
  it('reads a spot and rejects anything else', async () => {
    const see = (c: string, url = 'http://127.0.0.1:1') => localSeer(url, reply(c))('aaaa', 'gear')
    expect(await see('{"found":true,"x":500,"y":250}')).toEqual({ x: 0.5, y: 0.25 })
    expect(await see('{"found":false,"x":0,"y":0}')).toBeNull()
    expect(await see('{"found":true,"x":5000,"y":1}')).toBeNull()
    expect(await see('{"found":true,"x":1,"y":1}', 'http://example.com')).toBeNull()
  })

  it('never clicks a seen spot without the OK', async () => {
    for (const ok of [false, true]) {
      const bridge = new MockBridge()
      let clicks = 0
      let asked = 0
      bridge.click = async () => { clicks++ }
      let done = () => {}
      const finished = new Promise<void>((r) => { done = r })
      await new Session({
        onState: (st) => { if (st === 'done' || st === 'stopped' || st === 'failed') done() },
        bridge, rules: () => [], see: async () => ({ x: 10, y: 10 }),
        confirm: async () => { asked++; return ok },
        settle: { pollMs: 1, quietMs: 1, timeoutMs: 20 }, pace: () => 0,
      }).say('click the zebra icon')
      await finished
      expect(asked).toBe(1)
      expect(clicks).toBe(ok ? 1 : 0)
    }
  })
})
