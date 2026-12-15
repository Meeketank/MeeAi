import { describe, expect, it } from 'vitest'
import { parse, isStopWord } from './parser'
import { fromHindi } from './hindi'
import { assess } from './safety'
import { parseRules, checkRules } from './rules'

describe('Hindi and Hinglish', () => {
  it('reads Roman Hinglish, verb last', () => {
    expect(parse('notepad kholo phir "namaste" likho phir ctrl s dabao').actions).toEqual([
      { kind: 'open', app: 'notepad' }, { kind: 'type', text: 'namaste' }, { kind: 'key', combo: 'Ctrl+S' },
    ])
    expect(parse('save pe click karo').actions[0]).toMatchObject({ kind: 'click', target: { name: 'save' } })
    expect(parse('report par double click karo').actions[0]).toMatchObject({ kind: 'click', double: true })
    expect(parse('neeche scroll karo').actions[0]).toEqual({ kind: 'scroll', dy: 3 })
    expect(parse('2 second ruko').actions[0]).toEqual({ kind: 'wait', ms: 2000 })
    expect(parse('excel pe wapas jao').actions[0]).toEqual({ kind: 'switch', app: 'excel' })
    expect(parse('numbers dikhao').actions[0]).toEqual({ kind: 'marks', show: true })
    expect(parse('7 dabao').actions[0]).toMatchObject({ kind: 'click', target: { mark: 7 } })
  })
  it('reads Devanagari', () => {
    expect(parse('नोटपैड खोलो फिर "नमस्ते" लिखो').actions).toEqual([{ kind: 'open', app: 'notepad' }, { kind: 'type', text: 'नमस्ते' }])
    expect(parse('सेव पर क्लिक करो').actions[0]).toMatchObject({ kind: 'click', target: { name: 'save' } })
    expect(parse('नंबर दिखाओ').actions[0]).toEqual({ kind: 'marks', show: true })
    expect(parse('५ सेकंड रुको').actions[0]).toEqual({ kind: 'wait', ms: 5000 })
  })
  it('stops in Hindi but closes an app when one is named', () => {
    expect(isStopWord('ruko')).toBe(true)
    expect(isStopWord('रुको')).toBe(true)
    expect(isStopWord('bas')).toBe(true)
    expect(parse('notepad band karo').actions).toEqual([{ kind: 'switch', app: 'notepad' }, { kind: 'key', combo: 'Alt+F4' }])
  })
  it('leaves English alone', () => {
    expect(fromHindi('open notepad then type "par excellence"')).toBe('open notepad then type "par excellence"')
  })
  it('guards Hindi buttons and screens', () => {
    const s = { windowTitle: 'x', process: 'x', controls: [] }
    expect(assess({ kind: 'click', target: { name: 'हटाएं' } }, s).risk).toBe('confirm')
    expect(assess({ kind: 'click', target: { name: 'भेजें' } }, s).risk).toBe('confirm')
    expect(assess({ kind: 'click', target: { name: 'OK' } }, { ...s, windowTitle: 'नेट बैंकिंग लॉगिन' }).risk).toBe('blocked')
  })
})

describe('everyday English', () => {
  it('maps common phrases to shortcuts and drags', () => {
    expect(parse('copy then paste').actions).toEqual([{ kind: 'key', combo: 'Ctrl+C' }, { kind: 'key', combo: 'Ctrl+V' }])
    expect(parse('select all').actions[0]).toEqual({ kind: 'key', combo: 'Ctrl+A' })
    expect(parse('save the file').actions[0]).toEqual({ kind: 'key', combo: 'Ctrl+S' })
    expect(parse('close excel').actions).toEqual([{ kind: 'switch', app: 'excel' }, { kind: 'key', combo: 'Alt+F4' }])
    expect(parse('drag report.pdf to the Archive folder').actions[0]).toEqual({ kind: 'drag', from: { name: 'report.pdf' }, to: { name: 'Archive' } })
    expect(isStopWord('undo')).toBe(false)
  })
  it('asks before dropping onto the bin', () => {
    expect(assess({ kind: 'drag', from: { name: 'a' }, to: { name: 'Recycle Bin' } }, { windowTitle: 'x', process: 'x', controls: [] }).risk).toBe('confirm')
  })
  it('Hindi rules', () => {
    const r = parseRules('Delete karne se pehle pucho\nKabhi email mat bhejo')
    expect(r.map((x) => x.kind)).toEqual(['confirm', 'block'])
    expect(checkRules(r, { kind: 'click', target: { name: 'Send email' } })?.risk).toBe('blocked')
  })
})
