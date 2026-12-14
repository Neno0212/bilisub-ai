import type { LLMSettings, ProviderId } from './types';

export interface ProviderPreset {
  id: ProviderId;
  name: string;
  shortName: string;
  baseUrl: string;
  defaultModel: string;
  docsUrl: string;
  keyPlaceholder: string;
  hint: string;
}

export const PROVIDER_PRESETS: Record<ProviderId, ProviderPreset> = {
  amd_radeon_cloud: {
    id: 'amd_radeon_cloud',
    name: 'AMD Radeon Cloud (Token Factory)',
    shortName: 'AMD Radeon Cloud',
    baseUrl: 'https://developer.amd.com.cn/radeon/api/v1',
    defaultModel: 'DeepSeek-V4-Flash',
    docsUrl: 'https://developer.amd.com.cn/radeon/tokenfactory',
    keyPlaceholder: '填入 AMD Radeon Cloud Token Factory Key',
    hint: 'AMD 官方 Token Factory 免费开发者接口，支持点击「拉取模型」获取最新可用目录。',
  },
  nvidia_nim: {
    id: 'nvidia_nim',
    name: 'NVIDIA NIM (build.nvidia.com)',
    shortName: 'NVIDIA NIM',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    defaultModel: 'deepseek-ai/deepseek-v3.2',
    docsUrl: 'https://build.nvidia.com/',
    keyPlaceholder: 'nvapi-xxxxxxxxxxxxxxxx',
    hint: 'NVIDIA 官方 NIM OpenAI 兼容接口，支持 DeepSeek、Qwen、Llama、Gemma 等模型。',
  },
  custom: {
    id: 'custom',
    name: '自定义 OpenAI 兼容接口',
    shortName: '自定义接口',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    docsUrl: '',
    keyPlaceholder: 'sk-xxxxxxxxxxxxxxxx',
    hint: '支持 DeepSeek、OpenAI、OpenRouter、SiliconFlow 或本地 Ollama (http://localhost:11434/v1)。',
  },
};

export const DEFAULT_LLM_SETTINGS: LLMSettings = {
  providerId: 'amd_radeon_cloud',
  baseUrl: PROVIDER_PRESETS.amd_radeon_cloud.baseUrl,
  apiKey: '',
  model: PROVIDER_PRESETS.amd_radeon_cloud.defaultModel,
  glossary: '',
  batchSize: 30,
};

export function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

export function parseGlossary(raw: string): Array<{ source: string; target: string }> {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
    .map((line) => {
      const sepIndex = line.indexOf('=');
      if (sepIndex === -1) return null;
      const source = line.slice(0, sepIndex).trim();
      const target = line.slice(sepIndex + 1).trim();
      if (!source || !target) return null;
      return { source, target };
    })
    .filter((item): item is { source: string; target: string } => item !== null);
}

/**
 * Strips `<think>...</think>` blocks (common in DeepSeek/Qwen reasoning models)
 * and markdown code fences, then extracts the outermost JSON object or array.
 */
export function extractJsonFromLlmOutput<T = unknown>(raw: string): T {
  const cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    // Attempt to slice from first '{' or '[' to matching closing brace.
    const firstObj = cleaned.indexOf('{');
    const firstArr = cleaned.indexOf('[');
    let start = -1;
    let end = -1;

    if (firstObj !== -1 && (firstArr === -1 || firstObj < firstArr)) {
      start = firstObj;
      end = cleaned.lastIndexOf('}');
    } else if (firstArr !== -1) {
      start = firstArr;
      end = cleaned.lastIndexOf(']');
    }

    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    }
    throw new Error('无法从模型响应中解析合法 JSON，请重试或更换模型。');
  }
}

export function chunkArray<T>(items: T[], size: number): T[][] {
  const safeSize = Math.max(1, Math.floor(size));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}
