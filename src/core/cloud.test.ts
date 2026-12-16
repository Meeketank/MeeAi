import { expect, it } from 'vitest'
import { cloudFetch } from './cloud'
import { localPlanner } from './llm'

it('sends the chosen model and reads a fenced answer', async () => {
  let sent: Record<string, unknown> = {}
  const f = cloudFetch('openai', 'my-model', async (_, body) => {
    sent = JSON.parse(body)
    return JSON.stringify({ choices: [{ message: { content: '```json\n{"steps":[{"kind":"open","app":"word"}]}\n```' } }] })
  })
  expect(await localPlanner('http://127.0.0.1', () => [], f)('word please')).toEqual([{ kind: 'open', app: 'word' }])
  expect(sent.model).toBe('my-model')
  expect(sent.response_format).toBeUndefined()
  expect(sent.max_tokens).toBeUndefined()
})
