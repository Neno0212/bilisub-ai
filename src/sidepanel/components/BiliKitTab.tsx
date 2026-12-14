import { useState } from 'react';
import { Check, Copy, Loader2, Mail, Sparkles, Tag, TextQuote } from 'lucide-react';
import type { BiliKitResult } from '../../shared/types';

interface BiliKitTabProps {
  kit: BiliKitResult | null;
  generating: boolean;
  onGenerate: () => void;
}

export function BiliKitTab({ kit, generating, onGenerate }: BiliKitTabProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  return (
    <>
      <div className="card">
        <div className="row-between">
          <div className="card-title">
            <Sparkles size={14} />
            AI 生成 B 站投稿素材包
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={onGenerate}
            disabled={generating}
          >
            {generating ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
            {generating ? '生成中...' : kit ? '重新生成' : '一键生成'}
          </button>
        </div>
        <div style={{ fontSize: 12, color: 'var(--md-on-surface-variant)' }}>
          基于视频原信息与字幕内容，自动产出 B 站风格中文标题、规范出处简介、中文时间轴、推荐标签与英文授权申请邮件。
        </div>
      </div>

      {kit && (
        <>
          <div className="card">
            <div className="card-title">备选中文标题（点击即可复制）</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {kit.titles.map((title, idx) => {
                const key = `title-${idx}`;
                return (
                  <button
                    key={key}
                    type="button"
                    className="btn"
                    style={{ justifyContent: 'space-between', textAlign: 'left', fontWeight: 400 }}
                    onClick={() => copyText(key, title)}
                  >
                    <span>
                      {idx + 1}. {title}
                    </span>
                    {copiedKey === key ? <Check size={13} color="var(--md-success-fg)" /> : <Copy size={13} />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <TextQuote size={14} />
                B 站规范简介（含出处声明）
              </div>
              <button
                type="button"
                className="btn btn-sm btn-blue"
                onClick={() => copyText('desc', kit.description)}
              >
                {copiedKey === 'desc' ? <Check size={12} /> : <Copy size={12} />}
                {copiedKey === 'desc' ? '已复制' : '复制'}
              </button>
            </div>
            <div className="code-box">{kit.description}</div>
          </div>

          {kit.chapters && (
            <div className="card">
              <div className="card-header">
                <div className="card-title">中文时间轴章节</div>
                <button
                  type="button"
                  className="btn btn-sm btn-blue"
                  onClick={() => copyText('chapters', kit.chapters)}
                >
                  {copiedKey === 'chapters' ? <Check size={12} /> : <Copy size={12} />}
                  {copiedKey === 'chapters' ? '已复制' : '复制'}
                </button>
              </div>
              <div className="code-box">{kit.chapters}</div>
            </div>
          )}

          {kit.tags.length > 0 && (
            <div className="card">
              <div className="card-header">
                <div className="card-title">
                  <Tag size={14} />
                  推荐标签（Tags）
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-blue"
                  onClick={() => copyText('tags', kit.tags.join(', '))}
                >
                  {copiedKey === 'tags' ? <Check size={12} /> : <Copy size={12} />}
                  复制全部
                </button>
              </div>
              <div className="tag-list">
                {kit.tags.map((tag, idx) => (
                  <button
                    key={`${tag}-${idx}`}
                    type="button"
                    className="badge badge-pink"
                    style={{ cursor: 'pointer' }}
                    onClick={() => copyText(`tag-${idx}`, tag)}
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            </div>
          )}

          {kit.authEmail && (
            <div className="card">
              <div className="card-header">
                <div className="card-title">
                  <Mail size={14} />
                  原作者搬运授权申请邮件
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-blue"
                  onClick={() => copyText('email', kit.authEmail)}
                >
                  {copiedKey === 'email' ? <Check size={12} /> : <Copy size={12} />}
                  {copiedKey === 'email' ? '已复制' : '复制'}
                </button>
              </div>
              <div className="code-box">{kit.authEmail}</div>
            </div>
          )}
        </>
      )}
    </>
  );
}
