export type Provider = 'openai' | 'anthropic' | 'gemini' | 'openrouter'

/** Lets the local planner, writer and seer talk to a cloud model: same request, adjusted, sent by the native side. */
export function cloudFetch(provider: Provider, model: string, send: (provider: Provider, body: string) => Promise<string>): typeof fetch {
  return (async (_url: unknown, init?: { body?: unknown }) => {
    const body = JSON.parse(String(init?.body))
    body.model = model
    // Providers differ on these; the answers are validated here anyway.
    delete body.response_format
    delete body.temperature
    if (provider === 'openai') { body.max_completion_tokens = Math.max(body.max_tokens, 2000); delete body.max_tokens }
    return new Response(await send(provider, JSON.stringify(body)))
  }) as typeof fetch
}
