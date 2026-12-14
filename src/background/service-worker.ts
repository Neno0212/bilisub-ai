import {
  extractJsonFromLlmOutput,
  normalizeBaseUrl,
  parseGlossary,
} from '../shared/providers';
import { formatDisplayTime, parseAnySubtitleText } from '../shared/subtitles';
import type {
  BiliKitResult,
  LLMSettings,
  RuntimeMessage,
  SubtitleCue,
  VideoMetadata,
} from '../shared/types';

chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((err) => console.error('[BiliPorter] Failed to set sidePanel behavior:', err));

async function callChatCompletion(
  settings: LLMSettings,
  messages: Array<{ role: 'system' | 'user'; content: string }>,
  temperature = 0.3,
): Promise<string> {
  const baseUrl = normalizeBaseUrl(settings.baseUrl);
  if (!baseUrl) throw new Error('请先在设置中填写 API Base URL。');
  if (!settings.apiKey.trim()) throw new Error('请先在设置中填写 API Key。');
  if (!settings.model.trim()) throw new Error('请先选择或填写模型名称。');

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${settings.apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: settings.model.trim(),
      messages,
      temperature,
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    if (response.status === 401) {
      throw new Error('API Key 无效或已过期 (401)，请检查设置中的 Key。');
    }
    if (response.status === 404) {
      throw new Error(`模型 "${settings.model}" 或接口地址不存在 (404)，请点击「拉取模型」确认可用模型 ID。`);
    }
    if (response.status === 429) {
      throw new Error('触发接口限流 (429)，请稍等几秒后重试，或在设置中调小单批条数。');
    }
    throw new Error(`LLM 接口请求失败 (HTTP ${response.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('模型返回内容为空，请重试或切换其他模型。');
  }
  return content;
}

async function fetchModels(baseUrlRaw: string, apiKey: string): Promise<string[]> {
  const baseUrl = normalizeBaseUrl(baseUrlRaw);
  if (!baseUrl || !apiKey.trim()) {
    throw new Error('请先填写 Base URL 和 API Key 再拉取模型列表。');
  }

  const res = await fetch(`${baseUrl}/models`, {
    headers: {
      Authorization: `Bearer ${apiKey.trim()}`,
    },
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`拉取模型列表失败 (HTTP ${res.status}): ${text.slice(0, 160)}`);
  }

  const payload = (await res.json()) as { data?: Array<{ id?: string }> };
  const ids = (payload.data ?? [])
    .map((m) => m.id)
    .filter((id): id is string => Boolean(id))
    .sort((a, b) => a.localeCompare(b));

  if (ids.length === 0) {
    throw new Error('接口未返回模型列表，请手动输入模型 ID。');
  }
  return ids;
}

async function translateBatch(
  settings: LLMSettings,
  videoTitle: string,
  videoSummary: string,
  cues: Array<{ index: number; sourceText: string }>,
  previousContext: Array<{ sourceText: string; targetText: string }>,
): Promise<Record<string, string>> {
  const glossaryItems = parseGlossary(settings.glossary);
  const glossaryPrompt =
    glossaryItems.length > 0
      ? `\n用户术语表（必须严格遵守）：\n${glossaryItems.map((g) => `- ${g.source} => ${g.target}`).join('\n')}`
      : '';

  const contextPrompt =
    previousContext.length > 0
      ? `\n前文衔接参考（仅作语境参考，不要输出到结果中）：\n${previousContext
          .map((c) => `原文: ${c.sourceText} | 译文: ${c.targetText}`)
          .join('\n')}`
      : '';

  const systemPrompt = `你是资深 B 站（Bilibili）野生字幕组精翻导演，擅长把 YouTube 视频字幕翻译成自然、地道、去翻译腔的简体中文字幕。
要求：
1. 结合视频主题与上下文意译，拒绝生硬机翻，贴合中文口语与 B 站观众阅读习惯。
2. 保留必要的专有名词、梗和幽默感；单条译文尽量精炼，适合屏幕展示。
3. 严格只输出一个 JSON 对象，key 为输入字幕的 index 字符串（如 "1"），value 为对应的简体中文译文。不要输出任何多余解释或 Markdown 代码块。${glossaryPrompt}`;

  const userPrompt = `视频标题：${videoTitle}
视频背景：${videoSummary.slice(0, 300)}${contextPrompt}

请翻译以下字幕条目，严格返回 JSON 对象 {"<index>": "<中文译文>"}：
${JSON.stringify(cues)}`;

  const raw = await callChatCompletion(
    settings,
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    0.25,
  );

  const parsed = extractJsonFromLlmOutput<Record<string, string>>(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('模型返回的字幕 JSON 结构不符合预期，请重试。');
  }
  return parsed;
}

async function generateBiliKit(
  settings: LLMSettings,
  video: VideoMetadata,
  subtitleSample: string,
): Promise<BiliKitResult> {
  const chaptersText =
    video.chapters.length > 0
      ? video.chapters.map((c) => `${formatDisplayTime(c.startSeconds)} ${c.title}`).join('\n')
      : '（原视频未提供章节时间轴）';

  const systemPrompt = `你是资深 B 站搬运/汉化 UP 主策划助手。请根据给定的 YouTube 原视频信息与字幕节选，生成一套可直接用于 B 站投稿的完整中文素材包。
严格只输出一个合法 JSON 对象，字段如下：
{
  "titles": ["标题1", "标题2", "标题3", "标题4", "标题5"],
  "summary": "100字以内的核心看点总结",
  "description": "规范的B站简介正文（包含看点介绍、原标题、原作者、原视频链接、友好搬运声明）",
  "chapters": "翻译并整理好的时间轴章节（如 00:00 开场介绍，若原视频无章节则根据字幕提炼3-5个看点节点）",
  "tags": ["标签1", "标签2", "...共8到10个B站高相关性标签"],
  "authEmail": "一封礼貌、专业、简洁的英文授权申请邮件（含 Subject 与正文），用于联系原 YouTuber 申请中文字幕搬运授权并承诺标注出处"
}`;

  const userPrompt = `原标题：${video.title}
原作者：${video.author}
原链接：${video.url}
作者频道：${video.channelUrl}
原简介：${video.description.slice(0, 800)}
原章节：
${chaptersText}
字幕节选：
${subtitleSample.slice(0, 3500)}`;

  const raw = await callChatCompletion(
    settings,
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    0.5,
  );

  const parsed = extractJsonFromLlmOutput<Partial<BiliKitResult>>(raw);
  return {
    titles: Array.isArray(parsed.titles) ? parsed.titles.map(String) : [],
    summary: String(parsed.summary ?? ''),
    description: String(parsed.description ?? ''),
    chapters: String(parsed.chapters ?? ''),
    tags: Array.isArray(parsed.tags) ? parsed.tags.map(String) : [],
    authEmail: String(parsed.authEmail ?? ''),
  };
}

async function fetchImageBase64(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`下载封面失败 (HTTP ${res.status})`);
  const buffer = await res.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const mime = res.headers.get('content-type') || 'image/jpeg';
  return `data:${mime};base64,${btoa(binary)}`;
}

const INNERTUBE_CLIENTS = [
  {
    name: 'ANDROID',
    context: {
      client: {
        clientName: 'ANDROID',
        clientVersion: '20.10.38',
        androidSdkVersion: 30,
        hl: 'en',
        gl: 'US',
      },
    },
  },
  {
    name: 'IOS',
    context: {
      client: {
        clientName: 'IOS',
        clientVersion: '20.10.4',
        deviceModel: 'iPhone16,2',
        hl: 'en',
        gl: 'US',
      },
    },
  },
  {
    name: 'MWEB',
    context: {
      client: {
        clientName: 'MWEB',
        clientVersion: '2.20250301.01.00',
        hl: 'en',
        gl: 'US',
      },
    },
  },
];

interface InnertubeTrack {
  baseUrl?: string;
  languageCode?: string;
  kind?: string;
}

async function fetchCaptionsViaInnertube(
  videoId: string,
  languageCode: string,
  isAutoGenerated: boolean,
): Promise<SubtitleCue[]> {
  for (const clientDef of INNERTUBE_CLIENTS) {
    try {
      const playerRes = await fetch(
        'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            videoId,
            context: clientDef.context,
          }),
        },
      );

      if (!playerRes.ok) continue;
      const playerData = (await playerRes.json()) as {
        captions?: {
          playerCaptionsTracklistRenderer?: {
            captionTracks?: InnertubeTrack[];
          };
        };
      };

      const tracks =
        playerData.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
      if (tracks.length === 0) continue;

      // Prefer exact language + kind match, then language match, then first track
      const matched =
        tracks.find(
          (t) =>
            t.languageCode === languageCode &&
            (t.kind === 'asr') === isAutoGenerated,
        ) ??
        tracks.find((t) => t.languageCode === languageCode) ??
        tracks.find((t) =>
          languageCode ? t.languageCode?.startsWith(languageCode.split('-')[0]) : false,
        ) ??
        tracks[0];

      if (!matched?.baseUrl) continue;

      const sep = matched.baseUrl.includes('?') ? '&' : '?';
      for (const suffix of [`${sep}fmt=json3`, `${sep}fmt=srv3`, '']) {
        const capRes = await fetch(`${matched.baseUrl}${suffix}`);
        if (!capRes.ok) continue;
        const text = await capRes.text();
        const cues = parseAnySubtitleText(text);
        if (cues.length > 0) {
          return cues;
        }
      }
    } catch {
      // try next Innertube client
    }
  }

  throw new Error('Innertube 移动端接口未返回可用字幕，正在尝试页面兜底方案...');
}

chrome.runtime.onMessage.addListener((message: RuntimeMessage, _sender, sendResponse) => {
  if (message.type === 'FETCH_MODELS') {
    fetchModels(message.settings.baseUrl, message.settings.apiKey)
      .then((models) => sendResponse({ ok: true, data: models }))
      .catch((err: unknown) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }),
      );
    return true;
  }

  if (message.type === 'TRANSLATE_BATCH') {
    translateBatch(
      message.settings,
      message.videoTitle,
      message.videoSummary,
      message.cues,
      message.previousContext,
    )
      .then((result) => sendResponse({ ok: true, data: result }))
      .catch((err: unknown) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }),
      );
    return true;
  }

  if (message.type === 'GENERATE_BILI_KIT') {
    generateBiliKit(message.settings, message.video, message.subtitleSample)
      .then((result) => sendResponse({ ok: true, data: result }))
      .catch((err: unknown) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }),
      );
    return true;
  }

  if (message.type === 'FETCH_IMAGE_BASE64') {
    fetchImageBase64(message.url)
      .then((dataUrl) => sendResponse({ ok: true, data: dataUrl }))
      .catch((err: unknown) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }),
      );
    return true;
  }

  if (message.type === 'FETCH_YOUTUBE_CAPTIONS_INNERTUBE') {
    fetchCaptionsViaInnertube(message.videoId, message.languageCode, message.isAutoGenerated)
      .then((cues) => sendResponse({ ok: true, data: cues }))
      .catch((err: unknown) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }),
      );
    return true;
  }

  return false;
});
