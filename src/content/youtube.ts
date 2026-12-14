import { parseVttOrSrt, parseYouTubeJson3 } from '../shared/subtitles';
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

async function fetchCaptionCues(baseUrl: string): Promise<SubtitleCue[]> {
  const separator = baseUrl.includes('?') ? '&' : '?';
  const json3Url = `${baseUrl}${separator}fmt=json3`;

  const jsonRes = await fetch(json3Url, { credentials: 'include' });
  if (jsonRes.ok) {
    const text = await jsonRes.text();
    if (text.trim().startsWith('{')) {
      const parsed = JSON.parse(text);
      const cues = parseYouTubeJson3(parsed);
      if (cues.length > 0) return cues;
    }
  }

  // Fallback to WebVTT
  const vttUrl = `${baseUrl}${separator}fmt=vtt`;
  const vttRes = await fetch(vttUrl, { credentials: 'include' });
  if (!vttRes.ok) {
    throw new Error(`拉取字幕轨道失败 (HTTP ${vttRes.status})`);
  }
  const vttText = await vttRes.text();
  const cues = parseVttOrSrt(vttText);
  if (cues.length === 0) {
    throw new Error('该字幕轨道内容为空，请尝试切换其他语言轨道。');
  }
  return cues;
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
    fetchCaptionCues(message.baseUrl)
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
