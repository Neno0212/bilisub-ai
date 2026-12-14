import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  Film,
  Languages,
  RefreshCw,
  Settings,
  Sparkles,
  Youtube,
} from 'lucide-react';
import { chunkArray, DEFAULT_LLM_SETTINGS, PROVIDER_PRESETS } from '../shared/providers';
import { sanitizeFilename } from '../shared/packager';
import type {
  BiliKitResult,
  BilingualMode,
  LLMSettings,
  SubtitleCue,
  VideoMetadata,
} from '../shared/types';
import { BiliKitTab } from './components/BiliKitTab';
import { ExportTab } from './components/ExportTab';
import { OverviewTab } from './components/OverviewTab';
import { SettingsDrawer } from './components/SettingsDrawer';
import { SubtitlesTab } from './components/SubtitlesTab';

type TabKey = 'overview' | 'subtitles' | 'bilikit' | 'export';

const STORAGE_KEY = 'bili_porter_llm_settings_v1';

async function sendToActiveTab<T>(message: unknown): Promise<T> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    throw new Error('未找到当前活动的浏览器标签页。');
  }
  const response = await chrome.tabs.sendMessage(tab.id, message).catch(() => {
    throw new Error('无法连接到当前页面，请确认当前标签页为 YouTube 视频页并刷新页面。');
  });
  if (!response?.ok) {
    throw new Error(response?.error ?? '页面通信失败');
  }
  return response.data as T;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [showSettings, setShowSettings] = useState(false);
  const [settings, setSettings] = useState<LLMSettings>(DEFAULT_LLM_SETTINGS);

  const [video, setVideo] = useState<VideoMetadata | null>(null);
  const [loadingVideo, setLoadingVideo] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedTrackUrl, setSelectedTrackUrl] = useState('');
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [loadingCaptions, setLoadingCaptions] = useState(false);
  const [bilingualMode, setBilingualMode] = useState<BilingualMode>('zh_en');

  const [translating, setTranslating] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const stopTranslateRef = useRef(false);

  const [kit, setKit] = useState<BiliKitResult | null>(null);
  const [generatingKit, setGeneratingKit] = useState(false);

  // Load saved LLM settings from chrome.storage.local
  useEffect(() => {
    chrome.storage.local.get(STORAGE_KEY).then((res) => {
      const saved = res[STORAGE_KEY] as Partial<LLMSettings> | undefined;
      if (saved) {
        setSettings({ ...DEFAULT_LLM_SETTINGS, ...saved });
      }
    });
  }, []);

  const saveSettings = (next: LLMSettings) => {
    setSettings(next);
    chrome.storage.local.set({ [STORAGE_KEY]: next });
  };

  const loadCurrentVideo = useCallback(async () => {
    setLoadingVideo(true);
    setErrorMsg(null);
    try {
      const data = await sendToActiveTab<VideoMetadata>({ type: 'GET_VIDEO_INFO' });
      setVideo(data);
      setCues([]);
      setKit(null);
      setSelectedTrackUrl(data.captionTracks[0]?.baseUrl ?? '');
    } catch (err) {
      setVideo(null);
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingVideo(false);
    }
  }, []);

  useEffect(() => {
    loadCurrentVideo();
  }, [loadCurrentVideo]);

  // Auto-refresh when YouTube SPA switches to another video
  useEffect(() => {
    const listener = (msg: { type?: string }) => {
      if (msg?.type === 'YOUTUBE_VIDEO_CHANGED') {
        loadCurrentVideo();
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, [loadCurrentVideo]);

  const handleSeek = async (seconds: number) => {
    try {
      await sendToActiveTab({ type: 'SEEK_TO_TIME', seconds });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDownloadCover = async () => {
    if (!video?.thumbnailUrl) return;
    setErrorMsg(null);
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'FETCH_IMAGE_BASE64',
        url: video.thumbnailUrl,
      });
      if (!res?.ok) throw new Error(res?.error ?? '下载封面失败');
      const a = document.createElement('a');
      a.href = res.data;
      a.download = `${sanitizeFilename(video.title)}_cover.jpg`;
      a.click();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleLoadCaptions = async () => {
    if (!selectedTrackUrl) return;
    setLoadingCaptions(true);
    setErrorMsg(null);
    try {
      const fetched = await sendToActiveTab<SubtitleCue[]>({
        type: 'FETCH_CAPTIONS',
        baseUrl: selectedTrackUrl,
      });
      setCues(fetched);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingCaptions(false);
    }
  };

  const handleStartTranslate = async () => {
    if (!video || cues.length === 0) return;
    if (!settings.apiKey.trim()) {
      setShowSettings(true);
      setErrorMsg('请先在设置中填入 AMD Radeon Cloud 或 NVIDIA NIM 的 API Key。');
      return;
    }

    setErrorMsg(null);
    setTranslating(true);
    stopTranslateRef.current = false;

    const batches = chunkArray(cues, settings.batchSize || 30);
    setProgress({ done: 0, total: batches.length });

    let workingCues = [...cues];
    let prevContext: Array<{ sourceText: string; targetText: string }> = [];

    try {
      for (let i = 0; i < batches.length; i++) {
        if (stopTranslateRef.current) break;

        const batch = batches[i];
        const res = await chrome.runtime.sendMessage({
          type: 'TRANSLATE_BATCH',
          settings,
          videoTitle: video.title,
          videoSummary: video.description.slice(0, 300),
          cues: batch.map((c) => ({ index: c.index, sourceText: c.sourceText })),
          previousContext: prevContext,
        });

        if (!res?.ok) {
          throw new Error(res?.error ?? `第 ${i + 1} 批翻译失败`);
        }

        const mapping = res.data as Record<string, string>;
        workingCues = workingCues.map((cue) => {
          const translated = mapping[String(cue.index)];
          return translated ? { ...cue, targetText: translated } : cue;
        });
        setCues(workingCues);

        const lastThree = batch.slice(-3).map((c) => ({
          sourceText: c.sourceText,
          targetText: mapping[String(c.index)] ?? c.targetText,
        }));
        prevContext = lastThree;
        setProgress({ done: i + 1, total: batches.length });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setTranslating(false);
    }
  };

  const handleUpdateCueTarget = (index: number, nextText: string) => {
    setCues((prev) => prev.map((c) => (c.index === index ? { ...c, targetText: nextText } : c)));
  };

  const handleGenerateKit = async () => {
    if (!video) return;
    if (!settings.apiKey.trim()) {
      setShowSettings(true);
      setErrorMsg('请先在设置中填入 AMD Radeon Cloud 或 NVIDIA NIM 的 API Key。');
      return;
    }

    setGeneratingKit(true);
    setErrorMsg(null);
    try {
      const sample = cues
        .slice(0, 120)
        .map((c) => c.targetText || c.sourceText)
        .join(' ');
      const res = await chrome.runtime.sendMessage({
        type: 'GENERATE_BILI_KIT',
        settings,
        video,
        subtitleSample: sample,
      });
      if (!res?.ok) throw new Error(res?.error ?? '生成投稿素材包失败');
      setKit(res.data as BiliKitResult);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setGeneratingKit(false);
    }
  };

  const providerLabel = PROVIDER_PRESETS[settings.providerId].shortName;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge">BP</div>
          <div style={{ minWidth: 0 }}>
            <div className="brand-title">BiliPorter</div>
            <div className="brand-sub">
              {settings.apiKey ? `${providerLabel} · 已就绪` : '点击右上角配置 API Key'}
            </div>
          </div>
        </div>

        <div className="topbar-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={loadCurrentVideo}
            disabled={loadingVideo}
            title="刷新当前 YouTube 视频信息"
          >
            <RefreshCw size={14} className={loadingVideo ? 'spin' : ''} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setShowSettings(true)}
            title="AI 模型与 API Key 设置"
          >
            <Settings size={14} />
          </button>
        </div>
      </header>

      <nav className="tabs">
        <button
          type="button"
          className={`tab-btn ${activeTab === 'overview' ? 'active' : ''}`}
          onClick={() => setActiveTab('overview')}
        >
          <Film size={13} />
          概览
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'subtitles' ? 'active' : ''}`}
          onClick={() => setActiveTab('subtitles')}
        >
          <Languages size={13} />
          字幕精翻
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'bilikit' ? 'active' : ''}`}
          onClick={() => setActiveTab('bilikit')}
        >
          <Sparkles size={13} />
          投稿包
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'export' ? 'active' : ''}`}
          onClick={() => setActiveTab('export')}
        >
          <Archive size={13} />
          打包
        </button>
      </nav>

      <main className="main-scroll">
        {errorMsg && <div className="alert alert-error">{errorMsg}</div>}

        {!video ? (
          <div className="empty-state">
            <Youtube size={36} color="var(--accent-pink)" />
            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
              {loadingVideo ? '正在解析当前 YouTube 视频...' : '请打开任意 YouTube 视频页面'}
            </div>
            <div style={{ fontSize: 12 }}>
              打开 <code>youtube.com/watch?v=...</code> 后，点击上方刷新按钮即可自动识别封面、章节与字幕轨道。
            </div>
            <button type="button" className="btn btn-primary" onClick={loadCurrentVideo}>
              <RefreshCw size={13} />
              重新检测当前标签页
            </button>
          </div>
        ) : (
          <>
            {activeTab === 'overview' && (
              <OverviewTab
                video={video}
                onSeek={handleSeek}
                onDownloadCover={handleDownloadCover}
              />
            )}
            {activeTab === 'subtitles' && (
              <SubtitlesTab
                video={video}
                selectedTrackUrl={selectedTrackUrl}
                onSelectTrack={setSelectedTrackUrl}
                cues={cues}
                loadingCaptions={loadingCaptions}
                translating={translating}
                progress={progress}
                bilingualMode={bilingualMode}
                onChangeMode={setBilingualMode}
                onLoadCaptions={handleLoadCaptions}
                onImportCues={(imported) => {
                  setErrorMsg(null);
                  setCues(imported);
                }}
                onStartTranslate={handleStartTranslate}
                onStopTranslate={() => {
                  stopTranslateRef.current = true;
                }}
                onUpdateCueTarget={handleUpdateCueTarget}
                onSeek={handleSeek}
              />
            )}
            {activeTab === 'bilikit' && (
              <BiliKitTab
                kit={kit}
                generating={generatingKit}
                onGenerate={handleGenerateKit}
              />
            )}
            {activeTab === 'export' && (
              <ExportTab
                video={video}
                cues={cues}
                kit={kit}
                bilingualMode={bilingualMode}
              />
            )}
          </>
        )}
      </main>

      {showSettings && (
        <SettingsDrawer
          settings={settings}
          onSave={saveSettings}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}
