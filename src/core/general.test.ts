import { describe, expect, it } from 'vitest'
import { parse } from './parser'
import { screenFallback } from './general'
import type { ScreenInfo } from './types'

const scr = (process: string, names: string[]): ScreenInfo => ({ windowTitle: process, process, controls: names.map((name, i) => ({ name, role: 'button', x: i * 80, y: 10, w: 70, h: 24, password: false, enabled: true })) })

describe('commands nobody wrote a rule for', () => {
  it('clicks a visible control by its name, in any app', () => {
    expect(parse('reply all', screenFallback(scr('thunderbird', ['Reply', 'Reply All', 'Forward']))).actions).toEqual([{ kind: 'click', target: { name: 'Reply All' } }])
    expect(parse('turn on Shuffle', screenFallback(scr('spotify', ['Shuffle', 'Repeat']))).actions).toEqual([{ kind: 'click', target: { name: 'Shuffle' } }])
  })
  it("uses Office's own search for any Office command", () => {
    const a = parse('wrap text', screenFallback(scr('EXCEL', ['Home', 'Insert']))).actions
    expect(a[0]).toEqual({ kind: 'key', combo: 'Alt+Q' })
    expect(a).toContainEqual({ kind: 'type', text: 'wrap text' })
  })
  it('leaves the rest unknown instead of guessing', () => {
    expect(parse('make it pretty', screenFallback(scr('notepad', ['File', 'Edit']))).unknown).toEqual(['make it pretty'])
  })
  it('searches any site', () => {
    expect(parse('search usb hub on croma').actions).toEqual([{ kind: 'open', app: 'https://www.google.com/search?q=usb+hub+site%3Acroma.com' }])
  })
})

describe('typing into a named field', () => {
  it('clicks the field first', () => {
    expect(parse('type "lofi beats" in the search box').actions).toEqual([{ kind: 'click', target: { name: 'search', role: 'edit' } }, { kind: 'type', text: 'lofi beats' }])
    expect(parse('enter Ravi in the Name field').actions[0]).toEqual({ kind: 'click', target: { name: 'Name', role: 'edit' } })
  })
})

describe('what was said on a real PC', () => {
  it('open microsoft word, new blank document', () => {
    expect(parse('open microsoft word').actions).toEqual([{ kind: 'open', app: 'winword' }])
    expect(parse('open MS Excel').actions).toEqual([{ kind: 'open', app: 'excel' }])
    expect(parse('go to new blank document').actions).toEqual([{ kind: 'key', combo: 'Ctrl+N' }])
    expect(parse('new blank document').actions).toEqual([{ kind: 'key', combo: 'Ctrl+N' }])
  })
})
