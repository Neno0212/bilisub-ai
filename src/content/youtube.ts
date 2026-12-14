import { parseAnySubtitleText } from '../shared/subtitles';
import type { CaptionTrack, ContentMessage, SubtitleCue, VideoChapter, VideoMetadata } from '../shared/types';

interface RawPlayerResponse {
  videoDetails?: {
    videoId?: string;
    title?: string;
    author?: string;
    channelId?: string;
    lengthSeconds?: string;
    viewCount?: string;
    shortDescription?: string;
    keywords?: string[];
    thumbnail?: {
      thumbnails?: Array<{ url: string; width?: number; height?: number }>;
    };
  };
  microformat?: {
    playerMicroformatRenderer?: {
      publishDate?: string;
      ownerProfileUrl?: string;
    };
  };
  captions?: {
    playerCaptionsTracklistRenderer?: {
      captionTracks?: Array<{
        baseUrl?: string;
        languageCode?: string;
        kind?: string;
        isTranslatable?: boolean;
        name?: { simpleText?: string; runs?: Array<{ text?: string }> };
      }>;
    };
  };
}

function getVideoIdFromUrl(urlStr: string): string | null {
  try {
    const url = new URL(urlStr);
    if (url.pathname === '/watch') {
      return url.searchParams.get('v');
    }
    const shortsMatch = url.pathname.match(/^\/shorts\/([a-zA-Z0-9_-]{11})/);
    if (shortsMatch) return shortsMatch[1];
    return null;
  } catch {
    return null;
  }
}

/**
 * Extracts a balanced JSON object assigned to `ytInitialPlayerResponse = {...}` from HTML or script text.
 */
function extractJsonObjectAfterMarker(source: string, marker: string): RawPlayerResponse | null {
  const markerIdx = source.indexOf(marker);
  if (markerIdx === -1) return null;

  const startBrace = source.indexOf('{', markerIdx + marker.length);
  if (startBrace === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = startBrace; i < source.length; i++) {
    const ch = source[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(source.slice(startBrace, i + 1)) as RawPlayerResponse;
          } catch {
            return null;
          }
        }
      }
    }
  }
  return null;
}

function parsePlayerResponseFromSource(source: string): RawPlayerResponse | null {
  return (
    extractJsonObjectAfterMarker(source, 'var ytInitialPlayerResponse =') ??
    extractJsonObjectAfterMarker(source, 'ytInitialPlayerResponse =')
  );
}

function parseChaptersFromDescription(description: string): VideoChapter[] {
  const chapters: VideoChapter[] = [];
  const lineRegex = /^\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\s+[-–—|]?\s*(.+?)\s*$/;

  for (const line of description.split(/\r?\n/)) {
    const match = line.match(lineRegex);
    if (!match) continue;
    const hours = match[1] ? Number(match[1]) : 0;
    const minutes = Number(match[2]);
    const seconds = Number(match[3]);
    const title = match[4].trim();
    if (!title) continue;
    chapters.push({
      title,
      startSeconds: hours * 3600 + minutes * 60 + seconds,
    });
  }

  return chapters.length >= 2 ? chapters : [];
}

async function getPlayerResponse(videoId: string): Promise<RawPlayerResponse | null> {
  // Fast path: check inline <script> tags if they already match the current videoId
  const scripts = Array.from(document.scripts);
  for (const script of scripts) {
    const text = script.textContent ?? '';
    if (!text.includes('ytInitialPlayerResponse')) continue;
    const parsed = parsePlayerResponseFromSource(text);
    if (parsed?.videoDetails?.videoId === videoId) {
      return parsed;
    }
  }

  // SPA navigation path: fetch the current watch page with session cookies
  const res = await fetch(window.location.href, { credentials: 'include' });
  if (!res.ok) return null;
  const html = await res.text();
  return parsePlayerResponseFromSource(html);
}

async function extractVideoMetadata(): Promise<VideoMetadata> {
  const videoId = getVideoIdFromUrl(window.location.href);
  if (!videoId) {
    throw new Error('当前页面不是 YouTube 视频播放页，请打开一个 YouTube 视频后再刷新。');
  }

  const player = await getPlayerResponse(videoId);
  const details = player?.videoDetails;
  if (!details) {
    throw new Error('未能解析当前视频数据，请刷新 YouTube 页面后重试。');
  }

  const micro = player?.microformat?.playerMicroformatRenderer;
  const rawTracks = player?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  const captionTracks: CaptionTrack[] = rawTracks
    .filter((t): t is Required<Pick<typeof t, 'baseUrl' | 'languageCode'>> & typeof t =>
      Boolean(t.baseUrl && t.languageCode),
    )
    .map((t) => ({
      languageCode: t.languageCode,
      name:
        t.name?.simpleText ??
        t.name?.runs?.map((r) => r.text ?? '').join('') ??
        t.languageCode,
      baseUrl: t.baseUrl,
      isAutoGenerated: t.kind === 'asr',
      isTranslatable: Boolean(t.isTranslatable),
    }))
    // Put manual captions before auto-generated captions
    .sort((a, b) => Number(a.isAutoGenerated) - Number(b.isAutoGenerated));

  const thumbnails = details.thumbnail?.thumbnails ?? [];
  const bestThumb =
    thumbnails.length > 0
      ? thumbnails[thumbnails.length - 1].url
      : `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`;

  const description = details.shortDescription ?? '';

  return {
    videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    title: details.title ?? document.title.replace(/\s*-\s*YouTube$/, ''),
    author: details.author ?? 'Unknown',
    channelUrl:
      micro?.ownerProfileUrl ??
      (details.channelId ? `https://www.youtube.com/channel/${details.channelId}` : ''),
    durationSeconds: Number(details.lengthSeconds ?? 0),
    publishDate: micro?.publishDate ?? '',
    viewCount: details.viewCount ?? '',
    description,
    keywords: details.keywords ?? [],
    thumbnailUrl: bestThumb,
    chapters: parseChaptersFromDescription(description),
    captionTracks,
  };
}

function requestCaptionsFromMainBridge(params: {
  videoId: string;
  languageCode: string;
  isAutoGenerated: boolean;
  baseUrl: string;
}): Promise<string | null> {
  return new Promise((resolve) => {
    const requestId = `bp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const handleMessage = (event: MessageEvent) => {
      if (event.source !== window) return;
      const data = event.data as {
        source?: string;
        requestId?: string;
        ok?: boolean;
        body?: string;
      } | null;
      if (!data || data.source !== 'BILI_PORTER_MAIN' || data.requestId !== requestId) return;
      window.removeEventListener('message', handleMessage);
      clearTimeout(timer);
      resolve(data.ok && data.body ? data.body : null);
    };

    const timer = window.setTimeout(() => {
      window.removeEventListener('message', handleMessage);
      resolve(null);
    }, 6000);

    window.addEventListener('message', handleMessage);
    window.postMessage(
      {
        source: 'BILI_PORTER_CS',
        requestId,
        type: 'FETCH_CAPTIONS_MAIN',
        ...params,
      },
      '*',
    );
  });
}

function parseTranscriptPanelFromDom(): SubtitleCue[] {
  const segments = Array.from(document.querySelectorAll('ytd-transcript-segment-renderer'));
  if (segments.length === 0) return [];

  const parsed: Array<{ startMs: number; text: string }> = [];
  for (const seg of segments) {
    const timeText = seg.querySelector('.segment-timestamp')?.textContent?.trim() ?? '';
    const text = seg.querySelector('.segment-text')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    if (!timeText || !text) continue;

    const parts = timeText.split(':').map(Number);
    if (parts.some((n) => Number.isNaN(n))) continue;
    let seconds = 0;
    if (parts.length === 3) seconds = parts[0] * 3600 + parts[1] * 60 + parts[2];
    else if (parts.length === 2) seconds = parts[0] * 60 + parts[1];
    else continue;

    parsed.push({ startMs: seconds * 1000, text });
  }

  return parsed.map((item, idx) => {
    const next = parsed[idx + 1];
    const endMs = next ? Math.max(item.startMs + 500, next.startMs) : item.startMs + 3000;
    return {
      index: idx + 1,
      startMs: item.startMs,
      endMs,
      sourceText: item.text,
      targetText: '',
    };
  });
}

async function fetchCaptionCues(params: {
  baseUrl: string;
  videoId: string;
  languageCode: string;
  isAutoGenerated: boolean;
}): Promise<SubtitleCue[]> {
  const { baseUrl, videoId, languageCode, isAutoGenerated } = params;

  // Layer 1: MAIN-world bridge (captures or triggers YouTube player's own PO-token timedtext request)
  const mainBody = await requestCaptionsFromMainBridge({
    videoId,
    languageCode,
    isAutoGenerated,
    baseUrl,
  });
  if (mainBody) {
    const mainCues = parseAnySubtitleText(mainBody);
    if (mainCues.length > 0) return mainCues;
  }

  // Layer 2: Direct fetch fallback (works for videos without `&exp=xpe`)
  const separator = baseUrl.includes('?') ? '&' : '?';
  for (const fmt of ['json3', 'srv3', 'vtt']) {
    try {
      const res = await fetch(`${baseUrl}${separator}fmt=${fmt}`, { credentials: 'include' });
      if (res.ok) {
        const text = await res.text();
        const cues = parseAnySubtitleText(text);
        if (cues.length > 0) return cues;
      }
    } catch {
      // try next format
    }
  }

  // Layer 3: Read YouTube's built-in Transcript panel DOM if user has opened it
  const domCues = parseTranscriptPanelFromDom();
  if (domCues.length > 0) return domCues;

  throw new Error(
    '未能获取该字幕内容（YouTube 已启用 PO Token 校验）。请先刷新当前 YouTube 页面，点击播放器右下角 CC 字幕按钮让字幕显示 1 秒后再点「拉取字幕」，或直接导入本地 SRT/VTT 文件。',
  );
}

chrome.runtime.onMessage.addListener((message: ContentMessage, _sender, sendResponse) => {
  if (message.type === 'GET_VIDEO_INFO') {
    extractVideoMetadata()
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err: unknown) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }),
      );
    return true;
  }

  if (message.type === 'FETCH_CAPTIONS') {
    fetchCaptionCues({
      baseUrl: message.baseUrl,
      videoId: message.videoId,
      languageCode: message.languageCode,
      isAutoGenerated: message.isAutoGenerated,
    })
      .then((cues) => sendResponse({ ok: true, data: cues }))
      .catch((err: unknown) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }),
      );
    return true;
  }

  if (message.type === 'SEEK_TO_TIME') {
    const video = document.querySelector('video');
    if (video) {
      video.currentTime = Math.max(0, message.seconds);
      video.play().catch(() => {});
      sendResponse({ ok: true });
    } else {
      sendResponse({ ok: false, error: '未找到页面播放器元素' });
    }
    return false;
  }

  return false;
});

// Notify Side Panel when YouTube SPA navigates to a new video
window.addEventListener('yt-navigate-finish', () => {
  const videoId = getVideoIdFromUrl(window.location.href);
  if (videoId) {
    chrome.runtime.sendMessage({ type: 'YOUTUBE_VIDEO_CHANGED', videoId }).catch(() => {});
  }
});
