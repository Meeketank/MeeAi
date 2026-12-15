import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]))

it('has no em-dashes, en-dashes or arrows in UI text', () => {
  const files = [...walk('src'), 'index.html', 'bar.html', 'overlay.html', ...walk('site')].filter((f) => /\.(ts|html|css|md)$/.test(f) && !f.endsWith('text.test.ts'))
  const bad = files.filter((f) => /[–—→]/.test(readFileSync(f, 'utf8')))
  expect(bad).toEqual([])
})
