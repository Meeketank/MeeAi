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

import { audioCtx } from './voice'
describe('sites in a browser and mail drafts in one breath', () => {
  it('drafts in Gmail in the named browser, without "and"', () => {
    expect(parse('open gmail in chrome draft a mail to test@gmail.com writing hi in it').actions).toEqual([
      { kind: 'open', app: 'https://mail.google.com/mail/?view=cm&fs=1&to=test%40gmail.com&su=&body=hi', in: 'chrome' },
    ])
    expect(parse('open gmail draft a mail to a@b.com about lunch saying see you at 1').actions[0]).toEqual(
      { kind: 'open', app: 'https://mail.google.com/mail/?view=cm&fs=1&to=a%40b.com&su=lunch&body=see%20you%20at%201' })
  })
  it('opens a site in a named browser', () => {
    expect(parse('open youtube in edge').actions).toEqual([{ kind: 'open', app: 'https://www.youtube.com', in: 'edge' }])
    expect(parse('open chrome and go to youtube').actions).toEqual([{ kind: 'open', app: 'https://www.youtube.com', in: 'chrome' }])
    expect(parse('open chrome and open gmail').actions).toEqual([{ kind: 'open', app: 'https://mail.google.com', in: 'chrome' }])
    expect(parse('open chrome and open word').actions).toEqual([{ kind: 'open', app: 'chrome' }, { kind: 'open', app: 'winword' }])
    expect(parse('open amazon.in on firefox').actions).toEqual([{ kind: 'open', app: 'https://amazon.in', in: 'firefox' }])
  })
  it('keeps the plain cases', () => {
    expect(parse('draft a mail to test@gmail.com writing hi').actions).toEqual([{ kind: 'open', app: 'mailto:test@gmail.com?subject=&body=hi' }])
    expect(parse('open blank document in word').actions[0]).not.toHaveProperty('in')
  })
  it('sizes whisper to the clip', () => {
    expect(audioCtx(1)).toBe(200)
    expect(audioCtx(10)).toBe(564)
    expect(audioCtx(60)).toBe(1500)
  })
})

import { ClauseCommitter } from './stream'
it('while speaking, an inbox waits for the draft that follows', () => {
  const c = new ClauseCommitter()
  c.push('open gmail in chrome and draft a mail to')
  expect(c.push('open gmail in chrome and draft a mail to a@b.com')).toEqual([])
  expect(c.final('open gmail in chrome and draft a mail to a@b.com saying hi')).toContain('open gmail in chrome')
  const d = new ClauseCommitter()
  d.push('open notepad and type')
  expect(d.push('open notepad and type hi')).toEqual(['open notepad'])
})

it('questions and searches go to the web', () => {
  const g = (q: string) => `https://www.google.com/search?q=${q}`
  expect(parse('who is meeket tank').actions).toEqual([{ kind: 'open', app: g('who+is+meeket+tank') }])
  expect(parse('what is the capital of france?').actions).toEqual([{ kind: 'open', app: g('what+is+the+capital+of+france') }])
  expect(parse('search best phones under 20000 on chrome').actions).toEqual([{ kind: 'open', app: g('best+phones+under+20000'), in: 'chrome' }])
  expect(parse('google weather in pune').actions[0]).toEqual({ kind: 'open', app: g('weather+in+pune') })
  expect(parse('tell me about black holes').actions[0]).toEqual({ kind: 'open', app: g('black+holes') })
  expect(parse('open chrome and google cricket score').actions).toEqual([{ kind: 'open', app: g('cricket+score'), in: 'chrome' }])
  // Not taken from other rules.
  expect(parse('what can you do').actions[0].kind).toBe('say')
  expect(parse('search for budget in this page').actions[0]).toEqual({ kind: 'key', combo: 'Ctrl+F' })
  expect(parse('search usb hubs on croma').actions[0]).toMatchObject({ kind: 'open' })
})

it('a pause starts the whole command said so far, never a half one', () => {
  const c = new ClauseCommitter()
  c.push('open notepad')
  expect(c.settle()).toEqual(['open notepad'])
  expect(c.push('open notepad and type hello')).toEqual([])
  expect(c.final('open notepad and type hello')).toBe('type hello')
  const d = new ClauseCommitter()
  d.push('draft a mail to')
  expect(d.settle()).toEqual([])
  d.push('open chrome')
  expect(d.settle()).toEqual([])
})

it('sentences from the first real-PC test', () => {
  const search = (q: string) => [{ kind: 'wait', ms: 1500 }, { kind: 'click', target: { name: 'Search', role: 'edit' } }, { kind: 'type', text: q }, { kind: 'wait', ms: 800 }, { kind: 'key', combo: 'Enter' }]
  expect(parse('open whatsapp and find neel shah').actions).toEqual([{ kind: 'open', app: 'whatsapp' }, ...search('neel shah')])
  expect(parse('open whatsapp and search for neel shah in it').actions).toEqual([{ kind: 'open', app: 'whatsapp' }, ...search('neel shah')])
  const xl = parse('open excel a blank sheet and write the table of 2 starting from cell a1').actions
  expect(xl.slice(0, 3)).toEqual([{ kind: 'open', app: 'excel' }, { kind: 'wait', ms: 3000 }, { kind: 'key', combo: 'Ctrl+N' }])
  expect(xl.filter((a) => a.kind === 'type').map((a) => (a as { text: string }).text)).toEqual(['A1', ...Array.from({ length: 10 }, (_, i) => `2 x ${i + 1} = ${2 * (i + 1)}`)])
  expect(parse('open chrome broswer and then go to gmail and draft a new mail to neelshah@gmail.com saying asking about the weather at his place').actions).toEqual([
    { kind: 'open', app: 'https://mail.google.com/mail/?view=cm&fs=1&to=neelshah%40gmail.com&su=&body=asking%20about%20the%20weather%20at%20his%20place', in: 'chrome' },
  ])
})

import { comboFrom } from '../ui/settings'
it('reads a key press as a listen key', () => {
  const k = { ctrlKey: true, altKey: false, shiftKey: true, metaKey: false }
  expect(comboFrom({ ...k, code: 'KeyK' })).toBe('Ctrl+Shift+K')
  expect(comboFrom({ ...k, code: 'Digit5' })).toBe('Ctrl+Shift+5')
  expect(comboFrom({ ...k, code: 'ShiftLeft' })).toBeNull()
})
