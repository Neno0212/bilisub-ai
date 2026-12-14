import { useState } from 'react';
import { Archive, CheckCircle2, Loader2 } from 'lucide-react';
import { createExportZipBlob, sanitizeFilename } from '../../shared/packager';
import type { BiliKitResult, BilingualMode, SubtitleCue, VideoMetadata } from '../../shared/types';

interface ExportTabProps {
  video: VideoMetadata;
  cues: SubtitleCue[];
  kit: BiliKitResult | null;
  bilingualMode: BilingualMode;
}

export function ExportTab({ video, cues, kit, bilingualMode }: ExportTabProps) {
  const [includeCover, setIncludeCover] = useState(true);
  const [includeSrt, setIncludeSrt] = useState(true);
  const [includeAss, setIncludeAss] = useState(true);
  const [includeMarkdown, setIncludeMarkdown] = useState(true);
  const [packing, setPacking] = useState(false);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  const handleExportZip = async () => {
    setPacking(true);
    setDoneMsg(null);
    try {
      let coverBase64: string | null = null;
      if (includeCover && video.thumbnailUrl) {
        const imgRes = await chrome.runtime.sendMessage({
          type: 'FETCH_IMAGE_BASE64',
          url: video.thumbnailUrl,
        });
        if (imgRes?.ok) {
          coverBase64 = imgRes.data;
        }
      }

      const blob = await createExportZipBlob({
        video,
        cues,
        kit,
        mode: bilingualMode,
        includeSrt,
        includeAss,
        includeMarkdown,
        coverBase64,
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${sanitizeFilename(video.title)}_BiliPorter.zip`;
      a.click();
      URL.revokeObjectURL(url);
      setDoneMsg('ZIP 素材包已开始下载！');
    } finally {
      setPacking(false);
    }
  };

  const translatedCount = cues.filter((c) => c.targetText.trim().length > 0).length;

  return (
    <div className="card">
      <div className="card-title">
        <Archive size={14} />
        一键打包 B 站投稿素材 (.zip)
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <label className="row-between" style={{ cursor: 'pointer' }}>
          <span className="row-gap">
            <input
              type="checkbox"
              checked={includeCover}
              onChange={(e) => setIncludeCover(e.target.checked)}
            />
            高清封面图 (.jpg)
          </span>
          <span className="badge badge-green">就绪</span>
        </label>

        <label className="row-between" style={{ cursor: 'pointer' }}>
          <span className="row-gap">
            <input
              type="checkbox"
              checked={includeSrt}
              onChange={(e) => setIncludeSrt(e.target.checked)}
              disabled={cues.length === 0}
            />
            双语标准字幕 (.srt)
          </span>
          <span className={`badge ${cues.length > 0 ? 'badge-green' : ''}`}>
            {cues.length > 0 ? `${translatedCount}/${cues.length} 条` : '未拉取'}
          </span>
        </label>

        <label className="row-between" style={{ cursor: 'pointer' }}>
          <span className="row-gap">
            <input
              type="checkbox"
              checked={includeAss}
              onChange={(e) => setIncludeAss(e.target.checked)}
              disabled={cues.length === 0}
            />
            B 站精排双语字幕 (.ass)
          </span>
          <span className={`badge ${cues.length > 0 ? 'badge-green' : ''}`}>
            {cues.length > 0 ? '就绪' : '未拉取'}
          </span>
        </label>

        <label className="row-between" style={{ cursor: 'pointer' }}>
          <span className="row-gap">
            <input
              type="checkbox"
              checked={includeMarkdown}
              onChange={(e) => setIncludeMarkdown(e.target.checked)}
            />
            B 站投稿文案与授权邮件 (.md)
          </span>
          <span className={`badge ${kit ? 'badge-green' : 'badge-blue'}`}>
            {kit ? 'AI 已生成' : '基础模板'}
          </span>
        </label>
      </div>

      <button
        type="button"
        className="btn btn-primary"
        onClick={handleExportZip}
        disabled={packing}
      >
        {packing ? <Loader2 size={14} className="spin" /> : <Archive size={14} />}
        {packing ? '正在打包 ZIP...' : '下载完整素材包 (.zip)'}
      </button>

      {doneMsg && (
        <div className="alert alert-success">
          <CheckCircle2 size={15} />
          <span>{doneMsg}</span>
        </div>
      )}
    </div>
  );
}
