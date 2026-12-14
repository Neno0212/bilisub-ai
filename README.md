# BiliSub AI · YouTube 字幕精翻与 B 站搬运助手（Chrome 侧边栏插件）

> 采用 **Google Material Design 3** 原生设计风格（自动适配 Chrome 浅色/深色主题），直接在 YouTube 播放页右侧展开 **Chrome Side Panel**，利用 **AMD Radeon Cloud (Token Factory)** 或 **NVIDIA NIM** 一键完成去翻译腔双语字幕精翻、视频同步微调、B 站投稿文案生成与 ZIP 打包。

---

## 核心特性

- **Google 原生 Material Design 3 体验**：自适应 Chrome 浅色/深色外观，与 Google Translate 等原生插件浑然一体。
- **零复制粘贴、天然免疫风控**：通过 Innertube 移动端客户端接口与页面联动，直接读取当前打开的 YouTube 视频信息、高清封面、章节时间轴与原生/自动字幕轨道。
- **原生接入 AMD Radeon Cloud & NVIDIA NIM**：
  - 内置 **AMD Radeon Cloud (Token Factory)** (`https://developer.amd.com.cn/radeon/api/v1`) 与 **NVIDIA NIM** (`https://integrate.api.nvidia.com/v1`) 预设，同时也支持任意自定义 OpenAI 兼容接口（DeepSeek / OpenRouter / Ollama 等）。
  - 支持一键拉取最新可用模型目录，并内置 `<think>` 推理标签与 Markdown 代码块容错解析。
- **边看视频边校对**：
  - 语境分块精翻（自动携带视频标题、背景摘要、前文衔接与自定义术语表），有效去除机翻腔。
  - **点击任意字幕条的时间戳，左侧 YouTube 视频自动跳转到对应秒数**，5 分钟完成“野生字幕君”级精修。
- **B 站投稿素材包 & 一键打包**：
  - 导出双语 `.srt`（上中下英 / 上英下中 / 仅中文）与 B 站精排样式 `.ass`。
  - AI 生成 5 组 B 站风格中文标题、含规范原作者出处的简介模板、中文时间轴章节、推荐 Tags 与英文授权申请邮件。
  - 一键将封面 + 字幕 + 投稿文案打包为 `.zip`，并附带一键复制 `yt-dlp` 最高画质下载命令。

---

## 安全与隐私说明

- **最小权限（Manifest V3）**：仅申请 `sidePanel`、`storage`、`activeTab`、`scripting`，仅访问 YouTube 及你所选的 AI 推理接口域名。
- **本地存储、零中转**：API Key 仅保存在本机 `chrome.storage.local` 隔离沙盒中，由插件后台直连官方 API，**不经过任何第三方服务器**。

---

## 安装指南（30 秒上手）

### 方式一：直接下载成品安装包（推荐，无需 Node.js）

1. 前往 **[Releases 最新版本页面](https://github.com/Neno0212/bili-porter/releases/latest)**，下载 `BiliSub-AI-v*.zip` 并解压到一个固定文件夹（不要删除该文件夹）。
2. 打开 Chrome 地址栏输入 `chrome://extensions`（Edge 为 `edge://extensions`）。
3. 开启右上角的 **开发者模式**。
4. 点击左上角 **加载已解压的扩展程序**，选中刚才解压出来的文件夹即可！
5. 打开任意 YouTube 视频页面，点击浏览器右上角的 **BiliSub AI** 图标展开侧边栏。

### 方式二：从源码本地构建（开发者）

```bash
git clone https://github.com/Neno0212/bili-porter.git
cd bili-porter
npm install
npm run build
```

构建完成后会在项目根目录下生成 `dist/` 文件夹，按上述步骤在 `chrome://extensions` 中加载 `dist/` 目录即可。

### 3. 配置 AMD Radeon Cloud / NVIDIA NIM Key

1. 点击侧边栏右上角齿轮图标打开设置。
2. 选择 **AMD Radeon Cloud** 或 **NVIDIA NIM** 预设，填入你的 API Key。
3. 点击 **拉取可用模型** 选择心仪的模型，点击 **保存配置** 即可开始使用！

---

## 开发与测试

```bash
npm run typecheck   # TypeScript 类型检查
npm test            # 运行 Vitest 单元测试
npm run build       # 构建 dist/ 生产包
```
