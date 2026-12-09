import { AiProviderError, type AiProvider, type AiRequest, type AiResponse } from './provider.ts';

export class OpenAiProvider implements AiProvider {
  readonly name = 'openai';
  constructor(private apiKey: string, readonly model: string, private fetchImpl: typeof fetch = fetch) {}

  async complete(req: AiRequest): Promise<AiResponse> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), req.timeoutMs);
    try {
      const res = await this.fetchImpl('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        signal: ctrl.signal,
        headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: req.model ?? this.model,
          max_completion_tokens: req.maxOutputTokens,
          response_format: {
            type: 'json_schema',
            json_schema: { name: req.schemaName, strict: true, schema: req.jsonSchema },
          },
          messages: req.messages.map((m) =>
            m.images?.length
              ? {
                  role: m.role,
                  content: [
                    { type: 'text', text: m.text },
                    ...m.images.map((url) => ({ type: 'image_url', image_url: { url, detail: req.imageDetail ?? 'auto' } })),
                  ],
                }
              : { role: m.role, content: m.text },
          ),
        }),
      });
      if (!res.ok) {
        // Do not forward upstream body (may echo the prompt); status is enough for logs.
        throw new AiProviderError('upstream', `openai_status_${res.status}`);
      }
      const data = await res.json();
      const content: string | undefined = data?.choices?.[0]?.message?.content;
      let json: unknown;
      try {
        json = JSON.parse(content ?? '');
      } catch {
        throw new AiProviderError('bad_json', 'model_returned_non_json');
      }
      return {
        json,
        model: String(data?.model ?? req.model ?? this.model),
        inputTokens: Number(data?.usage?.prompt_tokens ?? 0),
        outputTokens: Number(data?.usage?.completion_tokens ?? 0),
      };
    } catch (e) {
      if (e instanceof AiProviderError) throw e;
      if ((e as Error)?.name === 'AbortError') throw new AiProviderError('timeout', 'ai_timeout');
      throw new AiProviderError('upstream', 'network_error');
    } finally {
      clearTimeout(timer);
    }
  }
}
