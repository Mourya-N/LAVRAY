import type {
  ModelFunctionCall,
  ModelGenerateRequest,
  ModelGenerateResponse,
  ModelMessage,
  ModelProvider
} from './model-provider';

export interface CodexProviderOptions {
  apiKey: string;
  baseUrl?: string;
  defaultModel?: string;
  timeoutMs?: number;
}

const DEFAULT_OPENAI_URL = 'https://api.openai.com/v1/chat/completions';
export const DEFAULT_CODEX_MODEL = 'codex-mini-latest';

function toOpenAiMessages(
  systemInstruction: string,
  messages: ModelMessage[]
): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  if (systemInstruction) {
    out.push({ role: 'system', content: systemInstruction });
  }
  for (const msg of messages) {
    if (msg.role === 'tool') {
      for (const p of msg.parts) {
        if (!p.functionResponse) continue;
        out.push({
          role: 'tool',
          tool_call_id: p.functionResponse.name,
          content: JSON.stringify(p.functionResponse.response)
        });
      }
      continue;
    }

    if (msg.role === 'model') {
      const text = msg.parts.map((p) => p.text ?? '').join('');
      const toolCalls = msg.parts
        .filter((p) => p.functionCall)
        .map((p) => ({
          id: p.functionCall!.name,
          type: 'function',
          function: {
            name: p.functionCall!.name,
            arguments: JSON.stringify(p.functionCall!.args ?? {})
          }
        }));
      out.push({
        role: 'assistant',
        content: text || null,
        ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {})
      });
      continue;
    }

    const content: Array<Record<string, unknown>> = [];
    for (const p of msg.parts) {
      if (p.text) content.push({ type: 'text', text: p.text });
      else if (p.inlineData) {
        content.push({
          type: 'image_url',
          image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` }
        });
      }
    }
    out.push({ role: 'user', content });
  }
  return out;
}

/**
 * OpenAI / Codex provider implementing LAVRAY's ModelProvider interface.
 * API key is strictly transmitted in the `Authorization: Bearer` header (never query string or logs).
 */
export class CodexProvider implements ModelProvider {
  readonly id = 'codex';
  private readonly apiKey: string;
  private readonly endpointUrl: string;
  private readonly defaultModel: string;
  private readonly timeoutMs: number;

  constructor(options: CodexProviderOptions) {
    if (!options.apiKey || options.apiKey.trim().length === 0) {
      throw new Error('OpenAI/Codex API key is required.');
    }
    this.apiKey = options.apiKey.trim();
    this.endpointUrl = options.baseUrl?.trim() || DEFAULT_OPENAI_URL;
    this.defaultModel = options.defaultModel?.trim() || DEFAULT_CODEX_MODEL;
    this.timeoutMs = options.timeoutMs ?? 60_000;
  }

  async generate(request: ModelGenerateRequest): Promise<ModelGenerateResponse> {
    const body: Record<string, unknown> = {
      model: request.model || this.defaultModel,
      messages: toOpenAiMessages(request.systemInstruction, request.messages),
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
      ...(request.maxOutputTokens !== undefined ? { max_completion_tokens: request.maxOutputTokens } : {})
    };

    if (request.tools && request.tools.length > 0) {
      body.tools = request.tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters
        }
      }));
    }

    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(), this.timeoutMs);
    const onCallerAbort = () => timeoutController.abort();
    request.signal?.addEventListener('abort', onCallerAbort, { once: true });

    try {
      const res = await fetch(this.endpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`
        },
        body: JSON.stringify(body),
        signal: timeoutController.signal
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Codex/OpenAI API error HTTP ${res.status}: ${errText.slice(0, 300)}`);
      }

      const data = (await res.json()) as {
        choices?: Array<{
          message?: {
            content?: string | null;
            tool_calls?: Array<{ function?: { name?: string; arguments?: string } }>;
          };
          finish_reason?: string;
        }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };

      const choice = data.choices?.[0];
      const text = choice?.message?.content ?? '';
      const functionCalls: ModelFunctionCall[] = [];
      for (const tc of choice?.message?.tool_calls ?? []) {
        const name = tc.function?.name;
        if (!name) continue;
        let args: Record<string, unknown> = {};
        if (tc.function?.arguments) {
          try {
            args = JSON.parse(tc.function.arguments) as Record<string, unknown>;
          } catch {
            args = {};
          }
        }
        functionCalls.push({ name, args });
      }

      if (text && request.onTextDelta) request.onTextDelta(text);

      return {
        text,
        functionCalls,
        usage: {
          inputTokens: data.usage?.prompt_tokens ?? 0,
          outputTokens: data.usage?.completion_tokens ?? 0,
          fromProvider: Boolean(data.usage)
        },
        finishReason: choice?.finish_reason
      };
    } finally {
      clearTimeout(timer);
      request.signal?.removeEventListener('abort', onCallerAbort);
    }
  }
}
