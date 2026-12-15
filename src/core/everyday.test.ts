import { describe, expect, it } from 'vitest'
import { parse } from './parser'

const kinds = (s: string) => parse(s).actions.map((a) => (a.kind === 'key' ? a.combo : a.kind === 'switch' || a.kind === 'open' ? `${a.kind}:${a.app}` : a.kind))

describe('everyday windows, chats, mail and folders', () => {
  it('puts two apps side by side', () => {
    expect(kinds('split screen word and chrome')).toEqual(['switch:word', 'Win+Left', 'wait', 'Escape', 'switch:chrome', 'Win+Right', 'wait', 'Escape'])
    expect(kinds('put chrome on the right and word on the left')[0]).toBe('switch:word')
  })
  it('handles one window', () => {
    expect(kinds('maximize this window')).toEqual(['Win+Up'])
    expect(kinds('minimize word')).toEqual(['switch:word', 'Win+Down'])
    expect(kinds('close this window')).toEqual(['Alt+F4'])
    expect(kinds('snap excel to the left')).toEqual(['switch:excel', 'Win+Left', 'wait', 'Escape'])
  })
  it('opens a chat in any chat app and never sends', () => {
    const a = kinds('message rahul on whatsapp saying hi')
    expect(a.slice(0, 2)).toEqual(['switch:whatsapp', 'wait'])
    expect(a).toContain('click')
    expect(a.filter((x) => x === 'Enter')).toHaveLength(1) // opens the chat; the message itself is not sent
    expect(kinds('open teams chat with amit')[0]).toBe('switch:teams')
  })
  it('mail, folders, tabs and time', () => {
    expect(kinds('open my inbox')).toEqual(['open:outlook'])
    expect(kinds('open the downloads folder')).toEqual(['open:shell:Downloads'])
    expect(kinds('go to the next tab')).toEqual(['Ctrl+Tab'])
    expect(kinds('open new chrome tab')).toEqual(['switch:chrome', 'Ctrl+T'])
    expect(kinds('what time is it')).toEqual(['say'])
  })
  it('splits "and" only before a new command', () => {
    expect(kinds('open notepad and type hello')).toEqual(['open:notepad', 'type'])
    expect(parse('search for tom and jerry').actions).toContainEqual({ kind: 'type', text: 'tom and jerry' })
  })
})

describe('more everyday jobs', () => {
  it('writes with the built-in AI and keeps mail drafts as drafts', () => {
    expect(parse('open word, write a letter to my manager asking for leave').actions).toEqual([{ kind: 'open', app: 'winword' }, { kind: 'write', prompt: 'write a letter to my manager asking for leave' }])
    expect(kinds('compose a new email')).toEqual(['open:mailto:'])
  })
  it('PC, files and documents', () => {
    expect(kinds('shut down the pc')).toContain('click')
    expect(kinds('set volume to 50')).toEqual(['VolumeDown', 'VolumeUp'])
    expect(kinds('create a new folder called projects')).toEqual(['Ctrl+Shift+N', 'wait', 'type', 'Enter'])
    expect(kinds('change font size to 14')[0]).toBe('Ctrl+Shift+P')
    expect(kinds('copy this text')).toEqual(['Ctrl+C'])
    expect(kinds('play despacito on youtube')[0]).toMatch(/^open:https:\/\/www\.youtube\.com\/results/)
    expect(kinds('send hi to rahul on whatsapp')[0]).toBe('switch:whatsapp')
  })
})
