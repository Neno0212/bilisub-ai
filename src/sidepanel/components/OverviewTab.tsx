import { useState } from 'react';
import { Check, Copy, Download, Film, ListVideo, Terminal } from 'lucide-react';
import { formatDisplayTime } from '../../shared/subtitles';
import { buildYtDlpCommand, type YtDlpPreset } from '../../shared/ytdlp';
import type { VideoMetadata } from '../../shared/types';

interface OverviewTabProps {
  video: VideoMetadata;
  onSeek: (seconds: number) => void;
  onDownloadCover: () => void;
}

export function OverviewTab({ video, onSeek, onDownloadCover }: OverviewTabProps) {
  const [preset, setPreset] = useState<YtDlpPreset>('best_mp4');
  const [useCookies, setUseCookies] = useState(false);
  const [copied, setCopied] = useState(false);

  const cmd = buildYtDlpCommand(video.url, preset, useCookies);

  const handleCopyCmd = async () => {
    await navigator.clipboard.writeText(cmd);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <>
      <div className="card">
        <div className="thumb-wrap">
          <img src={video.thumbnailUrl} alt={video.title} />
        </div>

        <div style={{ fontWeight: 600, fontSize: 13.5, lineHeight: 1.4 }}>{video.title}</div>

        <div className="meta-row">
          <span className="badge badge-pink">{video.author}</span>
          <span className="badge">{formatDisplayTime(video.durationSeconds)}</span>
          {video.publishDate && <span className="badge">{video.publishDate}</span>}
          <span className="badge badge-blue">
            {video.captionTracks.length} 条字幕轨
          </span>
        </div>

        <button type="button" className="btn btn-blue" onClick={onDownloadCover}>
          <Download size={14} />
          下载高清封面图
        </button>
      </div>

      <div className="card">
        <div className="card-header">
          <div className="card-title">
            <Terminal size={14} />
            原片下载命令 (yt-dlp)
          </div>
          <button type="button" className="btn btn-sm btn-primary" onClick={handleCopyCmd}>
            {copied ? <Check size={12} /> : <Copy size={12} />}
            {copied ? '已复制' : '复制命令'}
          </button>
        </div>

        <div className="preset-grid">
          {(
            [
              ['best_mp4', '最高画质 MP4'],
              ['1080p_mp4', '1080p MP4'],
              ['audio_mp3', '纯音频 MP3'],
            ] as Array<[YtDlpPreset, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`preset-btn ${preset === id ? 'active' : ''}`}
              onClick={() => setPreset(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <label className="row-gap" style={{ fontSize: 12, color: 'var(--md-on-surface-variant)', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={useCookies}
            onChange={(e) => setUseCookies(e.target.checked)}
          />
          附带 Chrome Cookie 参数（绕过机器人验证）
        </label>

        <div className="code-box">{cmd}</div>
      </div>

      <div className="card">
        <div className="card-header">
          <div className="card-title">
            <ListVideo size={14} />
            章节时间轴（点击跳转播放）
          </div>
          <span className="badge">{video.chapters.length} 节</span>
        </div>

        {video.chapters.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--md-on-surface-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Film size={13} />
            原视频简介未包含标准章节时间戳，可在「投稿包」页由 AI 自动提炼。
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {video.chapters.map((ch, idx) => (
              <div
                key={`${ch.startSeconds}-${idx}`}
                className="chapter-item"
                onClick={() => onSeek(ch.startSeconds)}
                title="点击跳转到此处播放"
              >
                <span className="time-pill">{formatDisplayTime(ch.startSeconds)}</span>
                <span style={{ fontSize: 12.5 }}>{ch.title}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
