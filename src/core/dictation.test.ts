import { describe, expect, it } from 'vitest'
import { dictationCommand } from './dictation'
import { parse } from './parser'

const keys = (s: string | null) => (s ? parse(s).actions.map((a) => (a.kind === 'key' ? a.combo : a.kind)) : null)

describe('dictation edits', () => {
  it('formats the words just spoken', () => {
    expect(keys(dictationCommand('bold the last 3 words', 0))).toEqual(['Ctrl+Shift+Left', 'Ctrl+Shift+Left', 'Ctrl+Shift+Left', 'Ctrl+B', 'Right'])
    expect(keys(dictationCommand('Bold these words.', 2))).toEqual(['Ctrl+Shift+Left', 'Ctrl+Shift+Left', 'Ctrl+B', 'Right'])
    expect(keys(dictationCommand('underline the last two words', 0))?.filter((k) => k === 'Ctrl+Shift+Left')).toHaveLength(2)
  })
  it('lines, deletes and plain text', () => {
    expect(keys(dictationCommand('new paragraph', 0))).toEqual(['Enter'])
    expect(keys(dictationCommand('delete that', 4))).toHaveLength(4)
    expect(dictationCommand('the bold plan for next quarter', 3)).toBeNull()
  })
})
