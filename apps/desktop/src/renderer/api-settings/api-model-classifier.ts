/**
 * Model-based automatic classification and platform presets for the Unified API Modal.
 */
import type { AssistantApiProvider } from '../../shared/agent';

export type ApiTargetKind = 'assistant' | 'prompt' | 'image' | 'video';

export type ApiPlatformPresetId =
  | 'openai'
  | 'gemini'
  | 'deepseek'
  | 'anthropic'
  | 'ollama'
  | 'custom';

export interface ApiPlatformPreset {
  readonly label: string;
  readonly baseUrl: string;
  readonly modelHint: string;
  readonly isLocal?: boolean;
}

export const API_PLATFORM_PRESETS: Readonly<Record<ApiPlatformPresetId, ApiPlatformPreset>> = {
  openai: {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    modelHint: 'gpt-4.1 / gpt-image-1.5',
  },
  gemini: {
    label: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    modelHint: 'gemini-2.5-pro / imagen-3.0',
  },
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    modelHint: 'deepseek-chat / deepseek-reasoner',
  },
  anthropic: {
    label: 'Anthropic Claude',
    baseUrl: 'https://api.anthropic.com/v1',
    modelHint: 'claude-sonnet-4-5',
  },
  ollama: {
    label: 'Ollama（本机）',
    baseUrl: 'http://127.0.0.1:11434/v1',
    modelHint: 'qwen2.5:14b / llama3.1:8b',
    isLocal: true,
  },
  custom: {
    label: '自定义兼容接口',
    baseUrl: 'https://',
    modelHint: '填写网关或兼容模型名',
  },
};

export interface ModelClassificationResult {
  readonly kind: ApiTargetKind;
  readonly confidence: 'high' | 'default';
  readonly reason: string;
}

const IMAGE_MODEL_RE =
  /(gpt-image|dall-?e|imagen|flux|sdxl|stable-diffusion|ideogram|midjourney|recraft|kolors|seedream|jimeng[-_]?image|wanx[-_]?.*image|qwen[-_]?image|nano[-_]?banana|cogview|hunyuan[-_]?image)/i;

const VIDEO_MODEL_RE =
  /(veo|sora|kling|runway|gen-?[34]|luma|ray-?2|vidu|hailuo|minimax[-_]?video|wan[-_]?2|seedance|pika|cogvideo|google_omni|jimeng[-_]?video|hunyuan[-_]?video)/i;

const LLM_MODEL_RE =
  /(gpt-|o[134](?:-|$)|claude|gemini|deepseek|qwen|llama|mistral|gemma|glm|kimi|moonshot|doubao|phi-|yi-)/i;

/** Automatically classifies an API configuration by model name and endpoint URL. */
export function classifyApiModel(model: string, baseUrl = ''): ModelClassificationResult {
  const m = model.trim();
  const u = baseUrl.trim().toLowerCase();

  if (m && IMAGE_MODEL_RE.test(m)) {
    return {
      kind: 'image',
      confidence: 'high',
      reason: '识别为生图模型，保存后将同步至「能力渠道 → 图片生成」',
    };
  }
  if (m && VIDEO_MODEL_RE.test(m)) {
    return {
      kind: 'video',
      confidence: 'high',
      reason: '识别为视频模型，保存后将同步至「能力渠道 → 视频生成」',
    };
  }
  if ((m && LLM_MODEL_RE.test(m)) || u.includes('11434')) {
    return {
      kind: 'assistant',
      confidence: 'high',
      reason: u.includes('11434')
        ? '识别为本机 Ollama 对话模型，保存后同步至 AI 助手与提示词'
        : '识别为语言对话模型，保存后同步至 AI 助手与提示词',
    };
  }
  return {
    kind: 'assistant',
    confidence: 'default',
    reason: '默认归类为助手 API（可点击上方分类切换）',
  };
}

/** Infers the AssistantApiProvider enum from an API endpoint URL. */
export function inferAssistantProvider(baseUrl: string): AssistantApiProvider {
  try {
    const host = new URL(baseUrl.trim()).hostname.toLowerCase();
    if (host.includes('openai.com')) return 'openai';
    if (host.includes('deepseek.com')) return 'deepseek';
    if (host.includes('generativelanguage.googleapis.com')) return 'gemini';
    if (host.includes('anthropic.com')) return 'anthropic';
  } catch {
    // Fallback to custom for partial/local URLs
  }
  return 'custom';
}

export function inferPresetFromUrl(baseUrl: string): ApiPlatformPresetId {
  const lower = baseUrl.trim().toLowerCase();
  if (lower.includes('11434')) return 'ollama';
  if (lower.includes('openai.com')) return 'openai';
  if (lower.includes('generativelanguage.googleapis.com')) return 'gemini';
  if (lower.includes('deepseek.com')) return 'deepseek';
  if (lower.includes('anthropic.com')) return 'anthropic';
  return 'custom';
}
