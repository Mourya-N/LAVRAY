import type { ProviderTestResult, SelfHostedRuntimeStatus } from '@shared/types';
import { GeminiApiError } from './gemini-provider';
import type {
  ModelFunctionCall,
  ModelGenerateRequest,
  ModelGenerateResponse,
  ModelMessage,
  ModelProvider
} from './model-provider';

export interface SelfHostedProviderOptions {
  getEndpointUrl: () => string;
  getApiKey?: () => string | undefined;
  timeoutMs?: number;
  maxRetries?: number;
  baseDelayMs?: number;
}

function normalizeV1BaseUrl(rawUrl: string): string {
  const clean = rawUrl.trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (clean.endsWith('/v1')) return clean;
  return `${clean}/v1`;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function toOpenAiMessages(
  systemInstruction: string,
  messages: ModelMessage[]
): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  if (systemInstruction.trim()) {
    out.push({ role: 'system', content: systemInstruction });
  }

  const pendingToolIds = new Map<string, string[]>();

  for (const m of messages) {
    if (m.role === 'tool') {
      const fnResp = m.parts.find((p) => p.functionResponse)?.functionResponse;
      if (fnResp) {
        const queue = pendingToolIds.get(fnResp.name);
        const toolCallId = queue?.shift() || `call_${fnResp.name}_0`;
        out.push({
          role: 'tool',
          name: fnResp.name,
          tool_call_id: toolCallId,
          content: JSON.stringify(fnResp.response)
        });
        continue;
      }
    }

    const fnCalls = m.parts.filter((p) => p.functionCall).map((p) => p.functionCall!);
    if (m.role === 'model' && fnCalls.length > 0) {
      const toolCalls = fnCalls.map((fc, idx) => {
        const id = `call_${fc.name}_${idx}`;
        const list = pendingToolIds.get(fc.name) ?? [];
        list.push(id);
        pendingToolIds.set(fc.name, list);
        return {
          id,
          type: 'function',
          function: {
            name: fc.name,
            arguments: JSON.stringify(fc.args ?? {})
          }
        };
      });
      out.push({
        role: 'assistant',
        content: m.parts.map((p) => p.text || '').join('') || null,
        tool_calls: toolCalls
      });
      continue;
    }

    const hasImages = m.parts.some((p) => Boolean(p.inlineData));
    if (hasImages) {
      out.push({
        role: m.role === 'model' ? 'assistant' : 'user',
        content: m.parts.map((p) =>
          p.inlineData
            ? {
                type: 'image_url',
                image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` }
              }
            : { type: 'text', text: p.text ?? '' }
        )
      });
    } else {
      out.push({
        role: m.role === 'model' ? 'assistant' : 'user',
        content: m.parts.map((p) => p.text ?? '').join('\n')
      });
    }
  }

  return out;
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```(?:json)?\s*\n([\s\S]*?)\n```$/i.exec(trimmed);
  const candidate = match ? match[1].trim() : trimmed;
  try {
    JSON.parse(candidate);
    return candidate;
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      const slice = candidate.slice(start, end + 1);
      try {
        JSON.parse(slice);
        return slice;
      } catch {
        // fall through
      }
    }
    return candidate;
  }
}

function normalizeTrailingCommas(jsonStr: string): string {
  return jsonStr.replace(/,\s*([}\]])/g, '$1');
}

function tryParseJsonLoose<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    try {
      return JSON.parse(normalizeTrailingCommas(raw)) as T;
    } catch {
      return null;
    }
  }
}

export function extractFallbackToolCalls(
  rawText: string,
  allowedToolNames?: Set<string>
): { functionCalls: ModelFunctionCall[]; cleanedText: string } {
  const trimmed = rawText.trim();
  if (!trimmed) return { functionCalls: [], cleanedText: rawText };

  const calls: ModelFunctionCall[] = [];
  let cleaned = trimmed;

  const tryExtractFromObj = (obj: Record<string, unknown> | null): ModelFunctionCall | 'finish' | null => {
    if (!obj || typeof obj !== 'object') return null;
    const rawName = String(obj.name || obj.tool || obj.tool_name || obj.action || obj.function || '').trim();
    const rawArgs = obj.arguments ?? obj.args ?? obj.parameters ?? {};
    const argsObj =
      typeof rawArgs === 'string'
        ? tryParseJsonLoose<Record<string, unknown>>(rawArgs) ?? {}
        : ((rawArgs as Record<string, unknown>) ?? {});
    if (rawName === 'finish' || rawName === 'done') return 'finish';
    if (rawName && (!allowedToolNames || allowedToolNames.has(rawName))) {
      return { name: rawName, args: argsObj };
    }
    return null;
  };

  // 1. Qwen/Hermes <tool_call>{...}</tool_call> tags
  const tagRegex = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(trimmed)) !== null) {
    const obj = tryParseJsonLoose<Record<string, unknown>>(stripJsonCodeFences(match[1]));
    const extracted = tryExtractFromObj(obj);
    if (extracted && extracted !== 'finish') {
      calls.push(extracted);
    }
  }
  if (calls.length > 0) {
    cleaned = trimmed.replace(tagRegex, '').trim();
    return { functionCalls: calls, cleanedText: cleaned };
  }

  // 2. Embedded fenced ```json { ... } ``` blocks inside prose
  const fenceRegex = /```(?:json)?\s*\n([\s\S]*?)\n```/gi;
  let fenceMatch: RegExpExecArray | null;
  while ((fenceMatch = fenceRegex.exec(trimmed)) !== null) {
    const obj = tryParseJsonLoose<Record<string, unknown>>(fenceMatch[1].trim());
    const extracted = tryExtractFromObj(obj);
    if (extracted === 'finish' && obj) {
      const answer =
        (typeof (obj.args as Record<string, unknown> | undefined)?.answer === 'string' &&
          String((obj.args as Record<string, unknown>).answer)) ||
        (typeof obj.thought === 'string' && obj.thought) ||
        'Task completed.';
      return { functionCalls: [], cleanedText: answer };
    }
    if (extracted && extracted !== 'finish') {
      calls.push(extracted);
    }
  }
  if (calls.length > 0) {
    cleaned = trimmed.replace(fenceRegex, '').trim();
    return { functionCalls: calls, cleanedText: cleaned };
  }

  // 3. Direct JSON object fallback: {"tool":"navigate","args":{...}} or {"name":"navigate","arguments":{...}}
  if (allowedToolNames && allowedToolNames.size > 0 && trimmed.includes('{')) {
    const obj = tryParseJsonLoose<Record<string, unknown>>(stripJsonCodeFences(trimmed));
    const extracted = tryExtractFromObj(obj);
    if (extracted === 'finish' && obj) {
      const argsObj = (obj.arguments ?? obj.args ?? {}) as Record<string, unknown>;
      const answer =
        (typeof argsObj.answer === 'string' && argsObj.answer) ||
        (typeof argsObj.summary === 'string' && argsObj.summary) ||
        (typeof obj.thought === 'string' && obj.thought) ||
        'Task completed.';
      return { functionCalls: [], cleanedText: answer };
    }
    if (extracted && extracted !== 'finish') {
      calls.push(extracted);
      return { functionCalls: calls, cleanedText: typeof obj?.thought === 'string' ? obj.thought : '' };
    }
  }

  return { functionCalls: [], cleanedText: rawText };
}

export class SelfHostedOpenAiProvider implements ModelProvider {
  public readonly id = 'self_hosted';
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly baseDelayMs: number;

  constructor(private readonly opts: SelfHostedProviderOptions) {
    this.timeoutMs = opts.timeoutMs ?? 120_000;
    this.maxRetries = opts.maxRetries ?? 1;
    this.baseDelayMs = opts.baseDelayMs ?? 300;
  }

  private getHeaders(): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const apiKey = this.opts.getApiKey?.()?.trim();
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    return headers;
  }

  public async listModels(): Promise<{ ok: boolean; models: string[]; latencyMs: number; error?: string }> {
    const rawEndpoint = this.opts.getEndpointUrl();
    const baseUrl = normalizeV1BaseUrl(rawEndpoint);
    if (!baseUrl) {
      return {
        ok: false,
        models: [],
        latencyMs: 0,
        error: 'No self-hosted inference endpoint configured (e.g. http://127.0.0.1:11434/v1).'
      };
    }

    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const res = await fetch(`${baseUrl}/models`, {
        method: 'GET',
        headers: this.getHeaders(),
        signal: controller.signal
      });
      if (!res.ok) {
        return {
          ok: false,
          models: [],
          latencyMs: Date.now() - started,
          error: `Runtime /v1/models returned HTTP ${res.status}`
        };
      }
      const data = (await res.json()) as { data?: Array<{ id?: string }>; models?: Array<{ name?: string }> };
      const models = (data.data ?? [])
        .map((m) => m.id || '')
        .concat((data.models ?? []).map((m) => m.name || ''))
        .filter(Boolean);
      return { ok: true, models: Array.from(new Set(models)), latencyMs: Date.now() - started };
    } catch (err) {
      return {
        ok: false,
        models: [],
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : 'Unable to reach inference server'
      };
    } finally {
      clearTimeout(timer);
    }
  }

  public async getRuntimeStatus(configuredModel: string): Promise<SelfHostedRuntimeStatus> {
    const endpointUrl = this.opts.getEndpointUrl().trim();
    if (!endpointUrl) {
      return {
        backendKind: 'self_hosted',
        endpointUrl: '',
        configuredModel,
        reachable: false,
        modelAvailable: false,
        availableModels: [],
        latencyMs: 0,
        supportsStreaming: true,
        supportsTools: true,
        supportsStructuredOutput: true,
        statusMessage: 'Self-hosted endpoint URL is not configured.'
      };
    }

    const discovery = await this.listModels();
    if (!discovery.ok) {
      return {
        backendKind: 'self_hosted',
        endpointUrl,
        configuredModel,
        reachable: false,
        modelAvailable: false,
        availableModels: [],
        latencyMs: discovery.latencyMs,
        supportsStreaming: true,
        supportsTools: true,
        supportsStructuredOutput: true,
        statusMessage: `Inference endpoint unreachable (${discovery.error}). Ensure Ollama / vLLM / llama.cpp is running.`
      };
    }

    const modelAvailable =
      Boolean(configuredModel) &&
      discovery.models.length > 0 &&
      discovery.models.some(
        (m) =>
          m === configuredModel ||
          (!configuredModel.includes(':') && m.startsWith(`${configuredModel}:`))
      );

    return {
      backendKind: 'self_hosted',
      endpointUrl,
      configuredModel,
      reachable: true,
      modelAvailable,
      availableModels: discovery.models,
      latencyMs: discovery.latencyMs,
      supportsStreaming: true,
      supportsTools: true,
      supportsStructuredOutput: true,
      statusMessage: modelAvailable
        ? `Connected to self-hosted runtime (${discovery.models.length} model(s) ready)`
        : `Endpoint reachable, but model "${configuredModel}" was not found. Available: ${discovery.models.join(', ') || 'none'}`
    };
  }

  public async testConnection(model: string): Promise<ProviderTestResult> {
    const status = await this.getRuntimeStatus(model);
    return {
      ok: status.reachable && status.modelAvailable,
      provider: this.id,
      model,
      latencyMs: status.latencyMs,
      capabilities: {
        tools: status.supportsTools,
        structuredOutput: status.supportsStructuredOutput,
        vision: false
      },
      error: status.reachable && status.modelAvailable ? undefined : status.statusMessage
    };
  }

  public async generate(request: ModelGenerateRequest): Promise<ModelGenerateResponse> {
    const baseUrl = normalizeV1BaseUrl(this.opts.getEndpointUrl());
    if (!baseUrl) {
      throw new GeminiApiError(
        'Self-hosted model endpoint is not configured (set selfHostedEndpointUrl or LAVRAY_SELF_HOSTED_URL).',
        'missing_key'
      );
    }

    const streaming = Boolean(request.onTextDelta) && !request.responseSchema;
    const bodyPayload: Record<string, unknown> = {
      model: request.model,
      messages: toOpenAiMessages(request.systemInstruction, request.messages),
      temperature: request.temperature ?? 0.2,
      max_tokens: request.maxOutputTokens ?? 2048,
      stream: streaming
    };

    if (/gemma4|haya-v2|deepseek-r1|qwq/i.test(request.model)) {
      bodyPayload.reasoning_effort = 'none';
    }

    if (streaming) {
      bodyPayload.stream_options = { include_usage: true };
    }

    if (request.tools && request.tools.length > 0) {
      bodyPayload.tools = request.tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters
        }
      }));
    }

    if (request.responseSchema) {
      bodyPayload.response_format = {
        type: 'json_schema',
        json_schema: {
          name: 'lavray_structured_output',
          strict: true,
          schema: request.responseSchema
        }
      };
    }

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(new Error('Self-hosted inference timeout')), this.timeoutMs);
      const onCallerAbort = () => controller.abort(request.signal?.reason);
      if (request.signal) {
        if (request.signal.aborted) onCallerAbort();
        else request.signal.addEventListener('abort', onCallerAbort, { once: true });
      }

      try {
        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: this.getHeaders(),
          body: JSON.stringify(bodyPayload),
          signal: controller.signal
        });

        // Fallback gracefully if an OpenAI-compatible server rejects response_format (e.g. HTTP 400 or Ollama MLX HTTP 501 "structured output is unavailable")
        if ((res.status === 400 || res.status === 501) && bodyPayload.response_format) {
          const fmt = bodyPayload.response_format as { type?: string };
          if (res.status === 400 && fmt.type === 'json_schema') {
            bodyPayload.response_format = { type: 'json_object' };
          } else {
            delete bodyPayload.response_format;
          }
          attempt--;
          continue;
        }

        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          if (res.status === 404) {
            throw new GeminiApiError(
              `Configured self-hosted model "${request.model}" not found on server: ${errText.slice(0, 200)}`,
              'model_unavailable',
              res.status,
              false
            );
          }
          const retryable = res.status === 429 || res.status >= 500;
          if (retryable && attempt < this.maxRetries) {
            await new Promise((r) => setTimeout(r, this.baseDelayMs * Math.pow(2, attempt)));
            continue;
          }
          throw new GeminiApiError(
            `Self-hosted runtime HTTP ${res.status}: ${errText.slice(0, 250)}`,
            res.status === 401 || res.status === 403 ? 'invalid_key' : 'api_error',
            res.status,
            retryable
          );
        }

        if (streaming && res.body) {
          return await this.consumeOpenAiSse(res.body, request);
        }

        const json = (await res.json()) as {
          choices?: Array<{
            message?: {
              content?: string | null;
              tool_calls?: Array<{
                function?: { name?: string; arguments?: string | Record<string, unknown> };
              }>;
            };
            finish_reason?: string;
          }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };

        const choice = json.choices?.[0];
        const rawText = choice?.message?.content || '';
        let text = request.responseSchema ? stripJsonCodeFences(rawText) : rawText;

        let functionCalls: ModelFunctionCall[] = (choice?.message?.tool_calls ?? [])
          .filter((tc) => Boolean(tc.function?.name))
          .map((tc) => {
            let parsedArgs: Record<string, unknown> = {};
            const rawArgs = tc.function?.arguments;
            if (typeof rawArgs === 'string') {
              try {
                parsedArgs = JSON.parse(stripJsonCodeFences(rawArgs)) as Record<string, unknown>;
              } catch {
                parsedArgs = {};
              }
            } else if (rawArgs && typeof rawArgs === 'object') {
              parsedArgs = rawArgs;
            }
            return { name: tc.function!.name!, args: parsedArgs };
          });

        if (functionCalls.length === 0 && request.tools && request.tools.length > 0) {
          const allowed = new Set(request.tools.map((t) => t.name));
          const fallback = extractFallbackToolCalls(text, allowed);
          if (fallback.functionCalls.length > 0) {
            functionCalls = fallback.functionCalls;
            text = fallback.cleanedText;
          }
        }

        return {
          text,
          functionCalls,
          usage: {
            inputTokens:
              json.usage?.prompt_tokens ??
              estimateTokens(request.systemInstruction + JSON.stringify(request.messages)),
            outputTokens: json.usage?.completion_tokens ?? estimateTokens(text),
            fromProvider: Boolean(json.usage?.prompt_tokens)
          },
          finishReason: choice?.finish_reason
        };
      } catch (err) {
        if (err instanceof GeminiApiError) throw err;
        if (request.signal?.aborted) {
          throw new GeminiApiError('Self-hosted inference cancelled by caller', 'aborted', undefined, false);
        }
        if (attempt < this.maxRetries) {
          await new Promise((r) => setTimeout(r, this.baseDelayMs * Math.pow(2, attempt)));
          continue;
        }
        throw new GeminiApiError(
          `Network/timeout error reaching self-hosted model runtime: ${err instanceof Error ? err.message : String(err)}`,
          'network_error',
          undefined,
          true
        );
      } finally {
        clearTimeout(timer);
        if (request.signal) request.signal.removeEventListener('abort', onCallerAbort);
      }
    }

    throw new GeminiApiError('Self-hosted inference exhausted retries', 'api_error');
  }

  private async consumeOpenAiSse(
    stream: ReadableStream<Uint8Array>,
    request: ModelGenerateRequest
  ): Promise<ModelGenerateResponse> {
    const decoder = new TextDecoder();
    const reader = stream.getReader();
    let buffer = '';
    let fullText = '';
    const toolBuffers = new Map<number, { name: string; argumentsStr: string }>();
    let inputTokens = 0;
    let outputTokens = 0;
    let fromProvider = false;
    let finishReason: string | undefined;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const raw = line.slice(5).trim();
        if (!raw || raw === '[DONE]') continue;
        try {
          const chunk = JSON.parse(raw) as {
            choices?: Array<{
              delta?: {
                content?: string;
                tool_calls?: Array<{
                  index?: number;
                  function?: { name?: string; arguments?: string };
                }>;
              };
              finish_reason?: string;
            }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number };
          };
          const c = chunk.choices?.[0];
          if (c?.finish_reason) finishReason = c.finish_reason;
          if (c?.delta?.content) {
            fullText += c.delta.content;
            request.onTextDelta?.(c.delta.content);
          }
          for (const tc of c?.delta?.tool_calls ?? []) {
            const idx = tc.index ?? 0;
            const prev = toolBuffers.get(idx) ?? { name: '', argumentsStr: '' };
            if (tc.function?.name) prev.name += tc.function.name;
            if (tc.function?.arguments) prev.argumentsStr += tc.function.arguments;
            toolBuffers.set(idx, prev);
          }
          if (chunk.usage?.prompt_tokens) {
            inputTokens = chunk.usage.prompt_tokens;
            outputTokens = chunk.usage.completion_tokens ?? outputTokens;
            fromProvider = true;
          }
        } catch {
          // ignore partial SSE chunks
        }
      }
    }

    let functionCalls: ModelFunctionCall[] = [];
    for (const buf of toolBuffers.values()) {
      if (!buf.name) continue;
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(stripJsonCodeFences(buf.argumentsStr || '{}')) as Record<string, unknown>;
      } catch {
        args = {};
      }
      functionCalls.push({ name: buf.name, args });
    }

    let finalText = fullText;
    if (functionCalls.length === 0 && request.tools && request.tools.length > 0) {
      const allowed = new Set(request.tools.map((t) => t.name));
      const fallback = extractFallbackToolCalls(fullText, allowed);
      if (fallback.functionCalls.length > 0) {
        functionCalls = fallback.functionCalls;
        finalText = fallback.cleanedText;
      }
    }

    if (!fromProvider) {
      inputTokens = estimateTokens(request.systemInstruction + JSON.stringify(request.messages));
      outputTokens = estimateTokens(finalText);
    }

    return {
      text: finalText,
      functionCalls,
      usage: { inputTokens, outputTokens, fromProvider },
      finishReason
    };
  }
}
