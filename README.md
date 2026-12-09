# 甜音工坊 · Voice Studio

> 让文字有温度 —— 一个跨平台的桌面文字转语音与小说朗读应用。

基于 **Electron + React + TypeScript** 构建，提供两种使用方式：

- **文本转语音**：输入任意文字，选择音色、调整参数，在线试听或导出 MP3。
- **文档朗读**：把 TXT / DOCX / EPUB 拖进书架，像小说阅读器一样逐句朗读、自动续播、记录进度，还能一键生成本章要点。

## 🖼 界面预览

### 文本转语音

![文本转语音界面](docs/screenshots/text-to-speech.png)

### 文档朗读

![文档朗读界面](docs/screenshots/document-reader.png)

---

## ✨ 功能亮点

### 🎙 文本转语音

- **8 种免费中文音色**：甜美女声·晓晓、俏皮少女·晓晓、少年音·云夏、东北女声·晓北、陕西女声·晓妮、阳光青年·云希、成熟大叔·云健、专业主播·云扬，覆盖甜美、方言、少年、大叔、主播等风格。
- **实时参数调节**：语速、音调、音量三滑块，切换音色立即重新合成试听，无需等待。
- **一键导出 MP3**：合成结果可直接保存为本地音频文件。
- **零 API Key**：基于 Edge TTS 在线语音服务，免费使用（首次合成需联网）。

### 📚 文档朗读（核心）

- **书架管理**：拖放导入或多选批量导入 TXT / DOCX / EPUB；自动识别书名、章节目录与字数。MOBI / AZW 可先用 Calibre 转成 EPUB。
- **小说式阅读器**：左侧固定「书架 / 目录」，右侧只显示当前章节内容，底部播放栏固定可见；点击目录随时切章。
- **点哪句读哪句**：句子级粒度朗读，当前句高亮；手动滚动浏览其他位置不会被朗读拽回，点播放栏旁的定位按钮即可回到当前朗读句。
- **流畅连续播放**：播放当前句时，**后台按句串行预合成**本章后续句子；合成成功才继续下一句，失败自动重试（主进程 3 次 + 渲染层 6 次），重试耗尽则跳过继续，不中断整章。
- **跨章自动续播**：读完本章最后一句自动进入下一章；下一章等到实际播放时才开始合成，避免一次性占用大量资源。
- **阅读进度记忆**：按文档保存句子索引与百分比，下次打开自动恢复到上次位置。
- **一键总结本章**：本地抽取式摘要（无需联网、无需 API Key），按「汉字 bigram 词频 + 首尾位置权重 + 长度权重」挑出关键句，相似度去重后按原文顺序输出 6 条要点，结果按章节缓存。
- **自由窗口拖动**：顶栏、底栏、侧栏头尾及面板空白区域均可按住拖动窗口；按钮、输入框、正文句子不受影响。

---

## 🛠 技术要点

| 领域 | 实现 |
| --- | --- |
| 应用架构 | Electron 35 + React 18 + TypeScript 5 + Vite 5 + electron-vite；main / preload / renderer 三进程分层 |
| 安全 IPC | `contextBridge` 暴露受控 API，主进程 `ipcMain.handle` 处理 TTS、文档解析、进度读写；`webUtils.getPathForFile` 正确处理拖放文件的真实路径 |
| 语音合成 | `msedge-tts@2.1.1`，24kHz/48kbps 单声道 MP3；主进程合成返回 Buffer，渲染层用 Blob URL 播放并缓存，支持竞态令牌取消旧任务 |
| 文档解析 | DOCX 用 `mammoth`，TXT 用 `iconv-lite` 嗅探编码，EPUB 用 `JSZip` 提取并清洗 XHTML；统一建模为 `chapters → paragraphs → sentences`，智能过滤纯标点行 |
| 播放控制 | `playToken` / `prefetchToken` 管理播放与预合成生命周期，`Map` 缓存 + pending Promise 去重避免重复请求；失败重试与跳过策略保证长文朗读不中断 |
| 本地摘要 | 中文 bigram 文档频率 + 首尾位置加权 + 长度归一化 + Jaccard 相似度去重，纯本地计算，零费用、离线可用 |
| 界面与交互 | CSS Flex 固定布局（`min-height: 0` 解决滚动区域塌陷）、`-webkit-app-region: drag` 无边框拖动、句子级高亮与平滑滚动 |
| 打包分发 | electron-builder：Windows NSIS 安装包、macOS DMG、Linux AppImage |

---

## 🚀 快速开始

```bash
npm install
npm run dev          # 开发模式
npm run typecheck    # 类型检查
npm run build        # 仅构建
npm run dist:win     # 打包 Windows 安装包
npm run dist:mac     # 打包 macOS DMG
npm run dist:linux   # 打包 Linux AppImage
```

国内网络可使用镜像：

```bash
npm install --registry=https://registry.npmmirror.com
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm run dist:win
```

### 使用提示

- 语音合成依赖 Edge TTS 在线服务，**首次使用需要联网**；文档解析、章节总结、阅读进度均在本地完成。
- TXT 支持常见中英文编码自动识别；EPUB 会跳过目录页与脚本样式，只保留正文。
- 建议单篇文本控制在 3000 字以内以获得更快的首次响应；长篇文档请使用「文档朗读」模式。
- MOBI / AZW 不是内置支持格式，请先用 [Calibre](https://calibre-ebook.com/) 转换为 EPUB 后导入。

---

## 📁 项目结构

```
src/
├── main/                 # Electron 主进程
│   ├── index.ts          # TTS / 文档 / 进度 IPC，MP3 合成与重试
│   ├── document.ts       # TXT / DOCX / EPUB 解析与分章分句
│   └── summarize.ts      # 本地抽取式章节摘要
├── preload/index.ts      # contextBridge 安全暴露 window.api
└── renderer/src/
    ├── App.tsx           # 应用外壳与模式切换
    ├── TextToSpeechView.tsx  # 文本转语音界面
    ├── ReaderView.tsx    # 书架 + 目录 + 阅读器 + 总结面板
    ├── useReader.ts      # 按句朗读引擎（预合成 / 重试 / 跨章续播）
    ├── types.ts          # 共享类型声明
    └── styles.css        # 全部样式与窗口拖动区域
```

---

## 📌 说明

本项目为个人轻量 MVP：语音音色来自微软 Edge 在线朗读服务，请遵守其相关使用条款；章节总结为本地算法摘取关键句，不等同于大模型改写。欢迎 Issue 与 Pull Request。
