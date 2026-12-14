import type { BilingualMode, SubtitleCue } from './types';

interface Json3Segment {
  utf8?: string;
}

interface Json3Event {
  tStartMs?: number;
  dDurationMs?: number;
  segs?: Json3Segment[];
}

interface Json3Payload {
  events?: Json3Event[];
}

export function cleanCaptionText(text: string): string {
  return text
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parses YouTube's `fmt=json3` caption response into clean, non-empty subtitle cues,
 * merging consecutive duplicate lines commonly emitted by auto-generated captions.
 */
export function parseYouTubeJson3(payload: Json3Payload): SubtitleCue[] {
  const events = payload.events ?? [];
  const rawCues: Array<{ startMs: number; endMs: number; text: string }> = [];

  for (const ev of events) {
    if (!ev.segs || typeof ev.tStartMs !== 'number') continue;
    const joined = ev.segs.map((seg) => seg.utf8 ?? '').join('');
    const text = cleanCaptionText(joined);
    if (!text) continue;

    const startMs = Math.max(0, Math.round(ev.tStartMs));
    const duration = typeof ev.dDurationMs === 'number' && ev.dDurationMs > 0 ? ev.dDurationMs : 2500;
    const endMs = startMs + Math.round(duration);

    const prev = rawCues[rawCues.length - 1];
    if (prev && prev.text === text && startMs - prev.endMs < 600) {
      prev.endMs = Math.max(prev.endMs, endMs);
      continue;
    }

    // Prevent slight overlaps with previous cue
    if (prev && prev.endMs > startMs) {
      prev.endMs = Math.max(prev.startMs + 200, startMs);
    }

    rawCues.push({ startMs, endMs, text });
  }

  return rawCues.map((cue, idx) => ({
    index: idx + 1,
    startMs: cue.startMs,
    endMs: cue.endMs,
    sourceText: cue.text,
    targetText: '',
  }));
}

function parseTimestampToMs(raw: string): number {
  const normalized = raw.trim().replace(',', '.');
  const parts = normalized.split(':');
  if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const s = Number(parts[2]);
    return Math.round((h * 3600 + m * 60 + s) * 1000);
  }
  if (parts.length === 2) {
    const m = Number(parts[0]);
    const s = Number(parts[1]);
    return Math.round((m * 60 + s) * 1000);
  }
  return 0;
}

/**
 * Fallback parser for WebVTT or SRT caption text.
 */
export function parseVttOrSrt(raw: string): SubtitleCue[] {
  const blocks = raw
    .replace(/^\uFEFF/, '')
    .replace(/^WEBVTT[^\n]*\n+/i, '')
    .split(/\r?\n\r?\n+/);

  const cues: SubtitleCue[] = [];
  for (const block of blocks) {
    const lines = block
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) continue;

    const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx === -1) continue;

    const [rawStart, rawEndPart] = lines[timeLineIdx].split('-->');
    const rawEnd = rawEndPart.trim().split(/\s+/)[0];
    const startMs = parseTimestampToMs(rawStart);
    const endMs = Math.max(startMs + 200, parseTimestampToMs(rawEnd));
    const text = cleanCaptionText(lines.slice(timeLineIdx + 1).join(' '));
    if (!text) continue;

    const prev = cues[cues.length - 1];
    if (prev && prev.sourceText === text) {
      prev.endMs = Math.max(prev.endMs, endMs);
      continue;
    }

    cues.push({
      index: cues.length + 1,
      startMs,
      endMs,
      sourceText: text,
      targetText: '',
    });
  }

  return cues;
}

/**
 * Parses YouTube timedtext XML responses (both srv3 `<p t="" d="">` and legacy `<text start="" dur="">`).
 */
export function parseTimedTextXml(raw: string): SubtitleCue[] {
  const cues: SubtitleCue[] = [];

  // Format A: srv3 `<p t="1230" d="2400">...</p>`
  const pRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  let match: RegExpExecArray | null;
  while ((match = pRegex.exec(raw)) !== null) {
    const attrs = match[1];
    const body = match[2];
    const tMatch = attrs.match(/\bt="(\d+)"/);
    if (!tMatch) continue;
    const dMatch = attrs.match(/\bd="(\d+)"/);
    const startMs = Number(tMatch[1]);
    const durMs = dMatch ? Number(dMatch[1]) : 2500;
    const text = cleanCaptionText(body);
    if (!text) continue;

    const prev = cues[cues.length - 1];
    if (prev && prev.sourceText === text && startMs - prev.endMs < 600) {
      prev.endMs = Math.max(prev.endMs, startMs + durMs);
      continue;
    }
    if (prev && prev.endMs > startMs) {
      prev.endMs = Math.max(prev.startMs + 200, startMs);
    }
    cues.push({
      index: cues.length + 1,
      startMs,
      endMs: startMs + Math.max(200, durMs),
      sourceText: text,
      targetText: '',
    });
  }

  if (cues.length > 0) return cues;

  // Format B: legacy `<text start="1.23" dur="2.4">...</text>`
  const textRegex = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
  while ((match = textRegex.exec(raw)) !== null) {
    const attrs = match[1];
    const body = match[2];
    const sMatch = attrs.match(/\bstart="([\d.]+)"/);
    if (!sMatch) continue;
    const dMatch = attrs.match(/\bdur="([\d.]+)"/);
    const startMs = Math.round(Number(sMatch[1]) * 1000);
    const durMs = dMatch ? Math.round(Number(dMatch[1]) * 1000) : 2500;
    const text = cleanCaptionText(body);
    if (!text) continue;

    cues.push({
      index: cues.length + 1,
      startMs,
      endMs: startMs + Math.max(200, durMs),
      sourceText: text,
      targetText: '',
    });
  }

  return cues;
}

/**
 * Automatically detects and parses JSON3, XML (srv3/legacy), VTT, or SRT subtitle text.
 */
export function parseAnySubtitleText(raw: string): SubtitleCue[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const cues = parseYouTubeJson3(parsed);
      if (cues.length > 0) return cues;
    } catch {
      // fall through
    }
  }

  if (trimmed.startsWith('<')) {
    const xmlCues = parseTimedTextXml(trimmed);
    if (xmlCues.length > 0) return xmlCues;
  }

  return parseVttOrSrt(trimmed);
}

export function formatSrtTime(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const millis = safe % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

export function formatAssTime(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const centis = Math.floor((safe % 1000) / 10);
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export function formatDisplayTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function exportBilingualSrt(cues: SubtitleCue[], mode: BilingualMode = 'zh_en'): string {
  return cues
    .map((cue, idx) => {
      const zh = cue.targetText.trim();
      const src = cue.sourceText.trim();
      let body = src;

      if (mode === 'zh_only') {
        body = zh || src;
      } else if (mode === 'zh_en') {
        body = zh ? `${zh}\n${src}` : src;
      } else {
        body = zh ? `${src}\n${zh}` : src;
      }

      return `${idx + 1}\n${formatSrtTime(cue.startMs)} --> ${formatSrtTime(cue.endMs)}\n${body}`;
    })
    .join('\n\n')
    .concat('\n');
}

function escapeAssText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}').replace(/\r?\n/g, '\\N');
}

/**
 * Exports a Bilibili-friendly styled ASS bilingual subtitle file (1920x1080 PlayRes).
 * Primary line: clean bold Chinese; Secondary line: subtle smaller source language.
 */
export function exportBilingualAss(
  cues: SubtitleCue[],
  title: string,
  mode: BilingualMode = 'zh_en',
): string {
  const header = `[Script Info]
Title: ${title.replace(/\r?\n/g, ' ')}
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: ZhMain,Microsoft YaHei,62,&H00FFFFFF,&H000000FF,&H00181818,&H80000000,-1,0,0,0,100,100,1,0,1,3,1.5,2,60,60,52,1
Style: EnSub,Arial,38,&H00D8E2EC,&H000000FF,&H00181818,&H80000000,0,0,0,0,100,100,0.5,0,1,2,1,2,60,60,14,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  const events: string[] = [];
  for (const cue of cues) {
    const start = formatAssTime(cue.startMs);
    const end = formatAssTime(cue.endMs);
    const zh = escapeAssText(cue.targetText.trim());
    const src = escapeAssText(cue.sourceText.trim());

    if (mode === 'zh_only') {
      events.push(`Dialogue: 0,${start},${end},ZhMain,,0,0,0,,${zh || src}`);
    } else if (mode === 'zh_en') {
      if (zh) {
        events.push(`Dialogue: 0,${start},${end},ZhMain,,0,0,0,,${zh}`);
      }
      if (src) {
        events.push(`Dialogue: 0,${start},${end},EnSub,,0,0,0,,${src}`);
      }
    } else {
      if (src) {
        events.push(`Dialogue: 0,${start},${end},ZhMain,,0,0,0,,${src}`);
      }
      if (zh) {
        events.push(`Dialogue: 0,${start},${end},EnSub,,0,0,0,,${zh}`);
      }
    }
  }

  return `${header}${events.join('\n')}\n`;
}
