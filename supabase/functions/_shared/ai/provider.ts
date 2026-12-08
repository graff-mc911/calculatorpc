// Provider abstraction: swapping model or vendor = new implementation + env var, no client changes.
export type AiMessage = { role: 'system' | 'user'; text: string; images?: string[] };

export type AiRequest = {
  messages: AiMessage[];
  jsonSchema: Record<string, unknown>;
  schemaName: string;
  maxOutputTokens: number;
  timeoutMs: number;
};

export type AiResponse = { json: unknown; model: string; inputTokens: number; outputTokens: number };

export class AiProviderError extends Error {
  constructor(public code: 'timeout' | 'upstream' | 'bad_json' | 'config', message: string) {
    super(message);
  }
}

export interface AiProvider {
  readonly name: string;
  readonly model: string;
  complete(req: AiRequest): Promise<AiResponse>;
}
