import { describe, expect, it } from 'vitest'
import { SKILLS, suggestPlaybook } from './skills'
import { parse } from './parser'

describe('skills catalog', () => {
  for (const s of SKILLS) for (const ex of s.examples)
    if (!/dictation/.test(ex)) it(`${s.app}: ${ex}`, () => {
      const p = parse(ex)
      expect(p.unknown).toEqual([])
      expect(p.actions.length).toBeGreaterThan(0)
    })
})

describe('suggestPlaybook', () => {
  const h = (task: string) => ({ task })
  it('suggests a task repeated three times', () => {
    expect(suggestPlaybook([h('open excel, then go to B4'), h('Open excel, then go to  B4'), h('open excel, then go to B4')], [])).toBe('open excel, then go to B4')
  })
  it('ignores short, rare or saved tasks', () => {
    expect(suggestPlaybook([h('copy'), h('copy'), h('copy')], [])).toBeNull()
    expect(suggestPlaybook([h('open excel now'), h('open excel now')], [])).toBeNull()
    expect(suggestPlaybook([h('open excel now'), h('open excel now'), h('open excel now')], [{ id: '1', name: 'x', text: 'open excel now', uses: 0, created: 0 }])).toBeNull()
  })
})
