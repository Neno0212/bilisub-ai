import { useState } from 'react';
import { Check, Eye, EyeOff, KeyRound, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { PROVIDER_PRESETS } from '../../shared/providers';
import type { LLMSettings, ProviderId } from '../../shared/types';

interface SettingsDrawerProps {
  settings: LLMSettings;
  onSave: (next: LLMSettings) => void;
  onClose: () => void;
}

export function SettingsDrawer({ settings, onSave, onClose }: SettingsDrawerProps) {
  const [draft, setDraft] = useState<LLMSettings>(settings);
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  const preset = PROVIDER_PRESETS[draft.providerId];

  const handleSelectProvider = (providerId: ProviderId) => {
    const target = PROVIDER_PRESETS[providerId];
    setDraft((prev) => ({
      ...prev,
      providerId,
      baseUrl: target.baseUrl,
      model: target.defaultModel,
    }));
    setModels([]);
    setStatusMsg(null);
  };

  const ensureHostPermission = async (baseUrl: string): Promise<boolean> => {
    try {
      const origin = new URL(baseUrl).origin + '/*';
      const has = await chrome.permissions.contains({ origins: [origin] });
      if (has) return true;
      return await chrome.permissions.request({ origins: [origin] });
    } catch {
      return false;
    }
  };

  const handleFetchModels = async () => {
    setStatusMsg(null);
    if (!draft.apiKey.trim()) {
      setStatusMsg({ type: 'error', text: '请先填写 API Key 再拉取模型列表。' });
      return;
    }

    if (draft.providerId === 'custom') {
      const granted = await ensureHostPermission(draft.baseUrl);
      if (!granted) {
        setStatusMsg({ type: 'error', text: '未授予自定义接口域名的访问权限。' });
        return;
      }
    }

    setLoadingModels(true);
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'FETCH_MODELS',
        settings: { baseUrl: draft.baseUrl, apiKey: draft.apiKey },
      });
      if (!res?.ok) {
        throw new Error(res?.error ?? '拉取失败');
      }
      const fetched: string[] = res.data;
      setModels(fetched);
      if (fetched.length > 0 && !fetched.includes(draft.model)) {
        setDraft((prev) => ({ ...prev, model: fetched[0] }));
      }
      setStatusMsg({ type: 'success', text: `已拉取 ${fetched.length} 个可用模型` });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoadingModels(false);
    }
  };

  const handleSave = async () => {
    if (draft.providerId === 'custom' && draft.baseUrl.trim()) {
      await ensureHostPermission(draft.baseUrl);
    }
    onSave(draft);
    onClose();
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div className="topbar">
          <div className="card-title">
            <KeyRound size={15} />
            AI 模型与术语表设置
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭设置">
            <X size={15} />
          </button>
        </div>

        <div className="drawer-body">
          <div>
            <span className="field-label">选择 AI 推理厂商预设</span>
            <div className="preset-grid">
              {(['amd_radeon_cloud', 'nvidia_nim', 'custom'] as ProviderId[]).map((pid) => (
                <button
                  key={pid}
                  type="button"
                  className={`preset-btn ${draft.providerId === pid ? 'active' : ''}`}
                  onClick={() => handleSelectProvider(pid)}
                >
                  {PROVIDER_PRESETS[pid].shortName}
                </button>
              ))}
            </div>
            <p style={{ fontSize: 11.5, color: 'var(--md-on-surface-muted)', margin: '6px 0 0' }}>
              {preset.hint}
            </p>
          </div>

          <div>
            <label className="field-label">API Base URL</label>
            <input
              className="input"
              value={draft.baseUrl}
              onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
              placeholder="https://.../v1"
            />
          </div>

          <div>
            <label className="field-label">API Key（仅保存在本机浏览器沙盒）</label>
            <div className="row-gap">
              <input
                className="input"
                type={showKey ? 'text' : 'password'}
                value={draft.apiKey}
                onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                placeholder={preset.keyPlaceholder}
              />
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowKey((s) => !s)}
                title={showKey ? '隐藏 Key' : '显示 Key'}
              >
                {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </div>

          <div>
            <div className="row-between" style={{ marginBottom: 4 }}>
              <label className="field-label" style={{ marginBottom: 0 }}>
                模型 ID
              </label>
              <button
                type="button"
                className="btn btn-sm btn-blue"
                onClick={handleFetchModels}
                disabled={loadingModels}
              >
                <RefreshCw size={12} className={loadingModels ? 'spin' : ''} />
                拉取可用模型
              </button>
            </div>

            {models.length > 0 && (
              <select
                className="select"
                style={{ marginBottom: 6 }}
                value={models.includes(draft.model) ? draft.model : ''}
                onChange={(e) => setDraft({ ...draft, model: e.target.value })}
              >
                {models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            )}

            <input
              className="input"
              value={draft.model}
              onChange={(e) => setDraft({ ...draft, model: e.target.value })}
              placeholder="输入或选择模型 ID"
            />
          </div>

          {statusMsg && (
            <div className={`alert ${statusMsg.type === 'error' ? 'alert-error' : 'alert-success'}`}>
              {statusMsg.text}
            </div>
          )}

          <div>
            <label className="field-label">
              单批翻译字幕条数（当前：{draft.batchSize} 条/批）
            </label>
            <input
              type="range"
              min={10}
              max={60}
              step={5}
              value={draft.batchSize}
              onChange={(e) => setDraft({ ...draft, batchSize: Number(e.target.value) })}
              style={{ width: '100%' }}
            />
          </div>

          <div>
            <label className="field-label">自定义专有名词术语表（每行一条：原文=译文）</label>
            <textarea
              className="textarea"
              value={draft.glossary}
              onChange={(e) => setDraft({ ...draft, glossary: e.target.value })}
              placeholder={'Radeon=锐龙/Radeon\nVRAM=显存\nBilibili=B站'}
            />
          </div>

          <div className="alert alert-info">
            <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              安全说明：API Key 仅存于本地 <code>chrome.storage.local</code>，由后台直连官方接口，不经过任何第三方服务器。
            </span>
          </div>
        </div>

        <div className="topbar" style={{ borderTop: '1px solid var(--md-outline-variant)', borderBottom: 'none' }}>
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSave}>
            <Check size={14} />
            保存配置
          </button>
        </div>
      </div>
    </div>
  );
}
