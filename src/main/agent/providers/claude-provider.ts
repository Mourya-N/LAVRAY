import type {
  ModelFunctionCall,
  ModelGenerateRequest,
  ModelGenerateResponse,
  ModelMessage,
  ModelProvider
} from './model-provider';

export interface ClaudeProviderOptions {
  apiKey: string;
  baseUrl?: string;
  defaultModel?: string;
  timeoutMs?: number;
}

const DEFAULT_ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2023-06-01';
export const DEFAULT_CLAUDE_MODEL = 'claude-sonnet-4-20250514';

function toAnthropicMessages(messages: ModelMessage[]): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  for (const msg of messages) {
    if (msg.role === 'tool') {
      const content = msg.parts
        .filter((p) => p.functionResponse)
        .map((p) => ({
          type: 'tool_result',
          tool_use_id: p.functionResponse!.name,
          content: JSON.stringify(p.functionResponse!.response)
        }));
      if (content.length > 0) out.push({ role: 'user', content });
      continue;
    }

    const role = msg.role === 'model' ? 'assistant' : 'user';
    const content: Array<Record<string, unknown>> = [];
    for (const part of msg.parts) {
      if (part.text) {
        content.push({ type: 'text', text: part.text });
      } else if (part.functionCall) {
        content.push({
          type: 'tool_use',
          id: part.functionCall.name,
          name: part.functionCall.name,
          input: part.functionCall.args ?? {}
        });
      } else if (part.inlineData) {
        content.push({
          type: 'image',
          source: {
            type: 'base64',
            media_type: part.inlineData.mimeType,
            data: part.inlineData.data
          }
        });
      }
    }
    if (content.length > 0) out.push({ role, content });
  }
  return out;
}

/**
 * Anthropic Claude provider implementing LAVRAY's ModelProvider interface.
 * API key is strictly transmitted in the `x-api-key` HTTP header (never query string or logs).
 */
export class ClaudeProvider implements ModelProvider {
  readonly id = 'claude';
  private readonly apiKey: string;
  private readonly endpointUrl: string;
  private readonly defaultModel: string;
  private readonly timeoutMs: number;

  constructor(options: ClaudeProviderOptions) {
    if (!options.apiKey || options.apiKey.trim().length === 0) {
      throw new Error('Claude API key is required.');
    }
    this.apiKey = options.apiKey.trim();
    this.endpointUrl = options.baseUrl?.trim() || DEFAULT_ANTHROPIC_URL;
    this.defaultModel = options.defaultModel?.trim() || DEFAULT_CLAUDE_MODEL;
    this.timeoutMs = options.timeoutMs ?? 60_000;
  }

  async generate(request: ModelGenerateRequest): Promise<ModelGenerateResponse> {
    const body: Record<string, unknown> = {
      model: request.model || this.defaultModel,
      max_tokens: request.maxOutputTokens ?? 2048,
      system: request.systemInstruction,
      messages: toAnthropicMessages(request.messages),
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {})
    };

    if (request.tools && request.tools.length > 0) {
      body.tools = request.tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters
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
          'x-api-key': this.apiKey,
          'anthropic-version': ANTHROPIC_VERSION
        },
        body: JSON.stringify(body),
        signal: timeoutController.signal
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Claude API error HTTP ${res.status}: ${errText.slice(0, 300)}`);
      }

      const data = (await res.json()) as {
        content?: Array<{ type: string; text?: string; name?: string; input?: Record<string, unknown> }>;
        usage?: { input_tokens?: number; output_tokens?: number };
        stop_reason?: string;
      };

      const textParts: string[] = [];
      const functionCalls: ModelFunctionCall[] = [];
      for (const block of data.content ?? []) {
        if (block.type === 'text' && block.text) {
          textParts.push(block.text);
        } else if (block.type === 'tool_use' && block.name) {
          functionCalls.push({ name: block.name, args: block.input ?? {} });
        }
      }

      const text = textParts.join('');
      if (text && request.onTextDelta) request.onTextDelta(text);

      return {
        text,
        functionCalls,
        usage: {
          inputTokens: data.usage?.input_tokens ?? 0,
          outputTokens: data.usage?.output_tokens ?? 0,
          fromProvider: Boolean(data.usage)
        },
        finishReason: data.stop_reason
      };
    } finally {
      clearTimeout(timer);
      request.signal?.removeEventListener('abort', onCallerAbort);
    }
  }
}
