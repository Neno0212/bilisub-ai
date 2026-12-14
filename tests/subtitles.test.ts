import { describe, expect, it } from 'vitest';
import {
  exportBilingualAss,
  exportBilingualSrt,
  formatAssTime,
  formatDisplayTime,
  formatSrtTime,
  parseAnySubtitleText,
  parseVttOrSrt,
  parseYouTubeJson3,
} from '../src/shared/subtitles';

describe('subtitles parser and exporter', () => {
  it('parses YouTube json3 captions and deduplicates repeated lines', () => {
    const cues = parseYouTubeJson3({
      events: [
        { tStartMs: 1000, dDurationMs: 2000, segs: [{ utf8: 'Hello ' }, { utf8: 'world!' }] },
        { tStartMs: 3100, dDurationMs: 1000, segs: [{ utf8: 'Hello world!' }] },
        { tStartMs: 5000, dDurationMs: 2500, segs: [{ utf8: '<b>Second</b> line\n' }] },
      ],
    });

    expect(cues).toHaveLength(2);
    expect(cues[0]).toMatchObject({
      index: 1,
      startMs: 1000,
      endMs: 4100,
      sourceText: 'Hello world!',
    });
    expect(cues[1]).toMatchObject({
      index: 2,
      startMs: 5000,
      endMs: 7500,
      sourceText: 'Second line',
    });
  });

  it('parses WebVTT captions cleanly', () => {
    const vtt = `WEBVTT

00:00:01.200 --> 00:00:03.500
First line

00:00:04.000 --> 00:00:06.250
Second &amp; final`;

    const cues = parseVttOrSrt(vtt);
    expect(cues).toHaveLength(2);
    expect(cues[0].startMs).toBe(1200);
    expect(cues[1].sourceText).toBe('Second & final');
  });

  it('formats SRT, ASS, and display timestamps accurately', () => {
    expect(formatSrtTime(3_723_456)).toBe('01:02:03,456');
    expect(formatAssTime(3_723_456)).toBe('1:02:03.45');
    expect(formatDisplayTime(65)).toBe('01:05');
    expect(formatDisplayTime(3665)).toBe('1:01:05');
  });

  it('exports bilingual SRT and styled ASS', () => {
    const cues = [
      {
        index: 1,
        startMs: 1000,
        endMs: 3500,
        sourceText: 'Welcome back!',
        targetText: '欢迎回来！',
      },
    ];

    const srt = exportBilingualSrt(cues, 'zh_en');
    expect(srt).toContain('00:00:01,000 --> 00:00:03,500');
    expect(srt).toContain('欢迎回来！\nWelcome back!');

    const ass = exportBilingualAss(cues, 'Test Video', 'zh_en');
    expect(ass).toContain('[V4+ Styles]');
    expect(ass).toContain('Dialogue: 0,0:00:01.00,0:00:03.50,ZhMain,,0,0,0,,欢迎回来！');
    expect(ass).toContain('Dialogue: 0,0:00:01.00,0:00:03.50,EnSub,,0,0,0,,Welcome back!');
  });

  it('auto-detects and parses YouTube srv3 and legacy XML timedtext', () => {
    const srv3 = `<timedtext><body><p t="1500" d="2000"><s>Hello </s><s>YouTube</s></p></body></timedtext>`;
    const srv3Cues = parseAnySubtitleText(srv3);
    expect(srv3Cues).toHaveLength(1);
    expect(srv3Cues[0]).toMatchObject({ startMs: 1500, endMs: 3500, sourceText: 'Hello YouTube' });

    const legacy = `<transcript><text start="2.5" dur="1.5">Auto caption &amp; test</text></transcript>`;
    const legacyCues = parseAnySubtitleText(legacy);
    expect(legacyCues).toHaveLength(1);
    expect(legacyCues[0]).toMatchObject({ startMs: 2500, endMs: 4000, sourceText: 'Auto caption & test' });
  });
});
