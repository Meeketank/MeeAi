import { describe, expect, it } from 'vitest'
import { parse } from './parser'

const keys = (t: string) => parse(t).actions.map((a) => (a.kind === 'key' ? a.combo : a.kind === 'type' ? `"${a.text}"` : a.kind === 'open' ? `open ${a.app}` : a.kind === 'click' ? `click ${a.target.name}` : a.kind)).filter((k) => k !== 'wait')

describe('browser', () => {
  it('finds a tab and searches inside a page', () => {
    expect(keys('find the YouTube tab')).toEqual(['Ctrl+Shift+A', '"YouTube"', 'Enter'])
    expect(keys('search for invoice on this page')).toEqual(['Ctrl+F', '"invoice"', 'Enter'])
    expect(keys('search lofi music on youtube')).toEqual(['open https://www.youtube.com/results?search_query=lofi+music'])
    expect(keys('go to github.com/meeketank')).toEqual(['open https://github.com/meeketank'])
  })
  it('never puts shell characters in a URL', () => {
    expect(keys('search a & b on google')[0]).toBe('open https://www.google.com/search?q=a+b')
  })
})

describe('excel', () => {
  it('goes to cells, types values and writes real formulas', () => {
    expect(keys('go to B4')).toEqual(['Ctrl+G', '"B4"', 'Enter'])
    expect(keys('select A1 to C5')).toEqual(['Ctrl+G', '"A1:C5"', 'Enter'])
    expect(keys('put 1200 in C2')).toEqual(['Ctrl+G', '"C2"', 'Enter', '"1200"', 'Enter'])
    expect(keys('put the sum of B2 to B10 in B11')).toEqual(['Ctrl+G', '"B11"', 'Enter', '"=SUM(B2:B10)"', 'Enter'])
    expect(keys('average of C2:C20 in C21')).toContain('"=AVERAGE(C2:C20)"')
  })
  it('enters a table exactly as given, inside a longer request', () => {
    expect(keys('open excel then new workbook then enter table: Month, Amount; Jan, 1200; Feb, 900')).toEqual([
      'open excel', 'Ctrl+N', '"Month"', 'Tab', '"Amount"', 'Enter', '"Jan"', 'Tab', '"1200"', 'Enter', '"Feb"', 'Tab', '"900"', 'Enter',
    ])
  })
  it('uses ribbon key tips for autofit and sort', () => {
    expect(keys('autofit columns')).toEqual(['Ctrl+A', 'Alt', 'H', 'O', 'I'])
    expect(keys('sort descending')).toEqual(['Alt', 'A', 'S', 'D'])
    expect(keys('make a chart')).toEqual(['Alt+F1'])
  })
})

describe('word and powerpoint', () => {
  it('writes headings, replaces text, formats', () => {
    expect(keys('add heading Quarterly review')).toEqual(['"Quarterly review"', 'Home', 'Shift+End', 'Ctrl+Alt+1', 'End', 'Enter'])
    expect(keys('replace 2025 with 2026')).toEqual(['Ctrl+H', '"2025"', 'Alt+I', '"2026"', 'Alt+A', 'Esc'])
    expect(keys('bold')).toEqual(['Ctrl+B'])
    expect(keys('save as Report Q3')).toEqual(['F12', '"Report Q3"', 'Enter'])
  })
  it('fills slides through their placeholders', () => {
    expect(keys('new slide then title Results then add points Revenue up; Costs down')).toEqual([
      'Ctrl+M', 'click Click to add title', '"Results"', 'Esc', 'click Click to add text', '"Revenue up"', 'Enter', '"Costs down"', 'Esc',
    ])
    expect(keys('start slideshow')).toEqual(['F5'])
  })
  it('Hinglish works for office too', () => {
    expect(keys('excel kholo phir B4 pe jao')).toEqual(['open excel', 'Ctrl+G', '"B4"', 'Enter'])
  })
})

describe('natural search phrasings', () => {
  it('site first, then the query', () => {
    expect(parse('search youtube for lofi music').actions).toEqual([{ kind: 'open', app: 'https://www.youtube.com/results?search_query=lofi+music' }])
  })
  it('in-page search without "this"', () => {
    expect(parse('search in page price').actions[0]).toEqual({ kind: 'key', combo: 'Ctrl+F' })
  })
})
