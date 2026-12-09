// Provider abstraction: swapping model or vendor = new implementation + env var, no client changes.
export type AiMessage = { role: 'system' | 'user'; text: string; images?: string[] };

export type AiRequest = {
  /** Model chosen by the router for this request; providers fall back to their default. */
  model?: string;
  messages: AiMessage[];
  jsonSchema: Record<string, unknown>;
  schemaName: string;
  maxOutputTokens: number;
  timeoutMs: number;
  /** 'high' for small print such as receipts; default 'auto'. */
  imageDetail?: 'auto' | 'low' | 'high';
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
