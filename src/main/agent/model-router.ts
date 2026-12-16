import type { AgentMode } from '@shared/types';

export interface ModelRouteDecision {
  model: string;
  supportsVision: boolean;
  reason: string;
  warning?: string;
}

const VISION_MODEL_PATTERNS = [
  /gemma4/i,
  /haya-v2/i,
  /nemotron/i,
  /llava/i,
  /qwen2\.?5-?vl/i,
  /qwen2-vl/i,
  /minicpm-v/i,
  /moondream/i,
  /llama3\.2-vision/i,
  /pixtral/i,
  /gemini/i
];

export function modelSupportsVision(modelName: string): boolean {
  return VISION_MODEL_PATTERNS.some((re) => re.test(modelName));
}

export function isTimeSensitiveQuery(query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return false;
  return /\b(latest|today|this week|this month|yesterday|current|currently|right now|recent|recently|news|breaking|headline|release|released|version|stock|price|weather|score|election|2025|2026|2027)\b/i.test(
    q
  );
}

export function routeHayaModel(params: {
  configuredModel: string;
  availableModels: string[];
  mode: AgentMode;
  needsVision: boolean;
  goal: string;
  freeMemoryBytes?: number;
  allowMemoryFallback?: boolean;
}): ModelRouteDecision {
  const configured = params.configuredModel.trim() || 'haya-v2:latest';
  const available = params.availableModels;

  // Deterministic low-memory safeguard on 16 GB Apple Silicon when explicitly enabled
  const LOW_MEM_THRESHOLD_BYTES = 3.5 * 1024 * 1024 * 1024;
  if (
    params.allowMemoryFallback &&
    typeof params.freeMemoryBytes === 'number' &&
    params.freeMemoryBytes < LOW_MEM_THRESHOLD_BYTES &&
    !params.needsVision &&
    available.includes('haya-agent:v1') &&
    !/^haya-agent/i.test(configured)
  ) {
    return {
      model: 'haya-agent:v1',
      supportsVision: false,
      reason: 'memory_constrained_lightweight_fallback',
      warning: `Switched to lightweight local model haya-agent:v1 (~2.32 GB) due to low free memory (${Math.round(params.freeMemoryBytes / (1024 * 1024))} MB free) while preserving runtime tool authorization.`
    };
  }

  const isHeavyModel = /haya-v2|gemma4|nemotron/i.test(configured);
  const lowMemWarning =
    typeof params.freeMemoryBytes === 'number' &&
    params.freeMemoryBytes < LOW_MEM_THRESHOLD_BYTES &&
    isHeavyModel
      ? `Low free unified memory (${Math.round(params.freeMemoryBytes / (1024 * 1024))} MB free) for ${configured}; swap pressure may increase.`
      : undefined;

  if (params.needsVision) {
    if (modelSupportsVision(configured)) {
      return { model: configured, supportsVision: true, reason: 'configured_vision_model' };
    }
    const visionCandidate = available.find((m) => modelSupportsVision(m));
    if (visionCandidate) {
      return {
        model: visionCandidate,
        supportsVision: true,
        reason: 'routed_to_available_vision_model'
      };
    }
    return {
      model: configured,
      supportsVision: false,
      reason: 'no_vision_model_available_text_fallback'
    };
  }

  // Prefer haya-v2:latest / gemma4:e4b if configured model is missing or generic fallback
  if (available.length > 0 && !available.includes(configured)) {
    const preferred =
      available.find((m) => /^haya-v2/i.test(m)) ??
      available.find((m) => /^gemma4/i.test(m)) ??
      available.find((m) => /^haya-agent/i.test(m)) ??
      available[0];
    return {
      model: preferred,
      supportsVision: modelSupportsVision(preferred),
      reason: 'fallback_to_installed_model'
    };
  }

  return {
    model: configured,
    supportsVision: modelSupportsVision(configured),
    reason: 'configured_model',
    ...(lowMemWarning ? { warning: lowMemWarning } : {})
  };
}
