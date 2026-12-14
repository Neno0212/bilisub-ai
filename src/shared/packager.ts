import JSZip from 'jszip';
import { exportBilingualAss, exportBilingualSrt } from './subtitles';
import type { BiliKitResult, BilingualMode, SubtitleCue, VideoMetadata } from './types';

export function sanitizeFilename(name: string): string {
  return name
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'bili-porter';
}

export function buildSubmissionMarkdown(video: VideoMetadata, kit: BiliKitResult | null): string {
  const lines: string[] = [
    `# B 站投稿素材包 · ${video.title}`,
    '',
    '## 原视频信息',
    `- **原标题**：${video.title}`,
    `- **原作者**：${video.author}`,
    `- **原视频链接**：${video.url}`,
    video.channelUrl ? `- **作者频道**：${video.channelUrl}` : '',
    video.publishDate ? `- **发布日期**：${video.publishDate}` : '',
    '',
  ].filter(Boolean);

  if (kit) {
    lines.push('## 备选中文标题');
    kit.titles.forEach((t, idx) => lines.push(`${idx + 1}. ${t}`));
    lines.push('');

    if (kit.summary) {
      lines.push('## 核心看点摘要', kit.summary, '');
    }

    lines.push('## B 站规范简介（含出处标注）', '```text', kit.description, '```', '');

    if (kit.chapters) {
      lines.push('## 中文时间轴章节', '```text', kit.chapters, '```', '');
    }

    if (kit.tags.length > 0) {
      lines.push('## 推荐标签（Tags）', kit.tags.join(' / '), '');
    }

    if (kit.authEmail) {
      lines.push('## 原作者搬运授权申请邮件模板', '```text', kit.authEmail, '```', '');
    }
  } else {
    lines.push(
      '## 简介模板（尚未运行 AI 投稿包生成）',
      `原标题：${video.title}`,
      `原作者：${video.author}`,
      `原链接：${video.url}`,
      '',
    );
  }

  return lines.join('\n');
}

export interface ExportBundleOptions {
  video: VideoMetadata;
  cues: SubtitleCue[];
  kit: BiliKitResult | null;
  mode: BilingualMode;
  includeSrt: boolean;
  includeAss: boolean;
  includeMarkdown: boolean;
  coverBase64?: string | null;
}

export async function createExportZipBlob(options: ExportBundleOptions): Promise<Blob> {
  const { video, cues, kit, mode, includeSrt, includeAss, includeMarkdown, coverBase64 } = options;
  const zip = new JSZip();
  const baseName = sanitizeFilename(video.title);

  if (includeSrt && cues.length > 0) {
    zip.file(`${baseName}.srt`, exportBilingualSrt(cues, mode));
  }

  if (includeAss && cues.length > 0) {
    zip.file(`${baseName}.ass`, exportBilingualAss(cues, video.title, mode));
  }

  if (includeMarkdown) {
    zip.file('bilibili_submission.md', buildSubmissionMarkdown(video, kit));
  }

  if (coverBase64) {
    const cleanBase64 = coverBase64.replace(/^data:image\/[a-z+]+;base64,/, '');
    zip.file(`${baseName}_cover.jpg`, cleanBase64, { base64: true });
  }

  return zip.generateAsync({ type: 'blob' });
}
