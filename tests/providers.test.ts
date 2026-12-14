import { describe, expect, it } from 'vitest';
import {
  chunkArray,
  extractJsonFromLlmOutput,
  normalizeBaseUrl,
  parseGlossary,
  PROVIDER_PRESETS,
} from '../src/shared/providers';

describe('LLM provider presets and helpers', () => {
  it('defines accurate base URLs for AMD Radeon Cloud and NVIDIA NIM', () => {
    expect(PROVIDER_PRESETS.amd_radeon_cloud.baseUrl).toBe(
      'https://developer.amd.com.cn/radeon/api/v1',
    );
    expect(PROVIDER_PRESETS.nvidia_nim.baseUrl).toBe('https://integrate.api.nvidia.com/v1');
  });

  it('normalizes trailing slashes in base URLs', () => {
    expect(normalizeBaseUrl(' https://integrate.api.nvidia.com/v1/// ')).toBe(
      'https://integrate.api.nvidia.com/v1',
    );
  });

  it('parses glossary lines and ignores comments/blanks', () => {
    const items = parseGlossary('# comment\nRadeon = 锐龙\n\nVRAM=显存\ninvalid line');
    expect(items).toEqual([
      { source: 'Radeon', target: '锐龙' },
      { source: 'VRAM', target: '显存' },
    ]);
  });

  it('extracts JSON even when wrapped in <think> tags and markdown fences', () => {
    const raw = `<think>Let me translate carefully...</think>
\`\`\`json
{"1": "欢迎来到本频道", "2": "今天我们来测评新显卡"}
\`\`\``;
    const parsed = extractJsonFromLlmOutput<Record<string, string>>(raw);
    expect(parsed).toEqual({
      '1': '欢迎来到本频道',
      '2': '今天我们来测评新显卡',
    });
  });

  it('chunks arrays cleanly', () => {
    expect(chunkArray([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});
