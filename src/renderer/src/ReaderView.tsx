import { useCallback, useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  Plus,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Loader2,
  Trash2,
  FileText,
  BookMarked,
  Volume2,
  AlertCircle,
  List,
  Library,
  UploadCloud,
  Type,
  Minus,
  Headphones,
  Sparkles,
  X,
  RotateCw,
  LocateFixed
} from 'lucide-react'
import type { ParsedDocument, ReadingProgress, Voice } from './types'
import { useReader } from './useReader'

const VOICES: Voice[] = [
  { id: 'zh-CN-XiaoxiaoNeural', name: '甜美少女 · 晓晓', desc: '清亮甜美', tag: '甜美', tagType: 'sweet' },
  { id: 'zh-CN-XiaoyiNeural', name: '俏皮少女 · 晓伊', desc: '灵动可爱', tag: '甜美', tagType: 'sweet' },
  { id: 'zh-CN-YunxiaNeural', name: '少年音 · 云夏', desc: '清澈少年感', tag: '少年', tagType: 'child' },
  { id: 'zh-CN-liaoning-XiaobeiNeural', name: '东北女声 · 晓北', desc: '幽默接地气', tag: '方言', tagType: 'warm' },
  { id: 'zh-CN-shaanxi-XiaoniNeural', name: '陕西女声 · 晓妮', desc: '醇厚亲切', tag: '方言', tagType: 'warm' },
  { id: 'zh-CN-YunxiNeural', name: '阳光青年 · 云希', desc: '活力清爽', tag: '青年', tagType: 'cool' },
  { id: 'zh-CN-YunjianNeural', name: '成熟大叔 · 云健', desc: '沉稳浑厚', tag: '大叔', tagType: 'cool' },
  { id: 'zh-CN-YunyangNeural', name: '专业主播 · 云扬', desc: '标准播音', tag: '主播', tagType: 'cool' }
]

const SUPPORTED = /\.(txt|md|docx|epub|mobi|azw|azw3|prc)$/i

function formatTime(ts: number): string {
  const d = new Date(ts)
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export default function ReaderView() {
  const [progressList, setProgressList] = useState<ReadingProgress[]>([])
  const [doc, setDoc] = useState<ParsedDocument | null>(null)
  const [voice, setVoice] = useState(VOICES[0].id)
  const [rate, setRate] = useState(0)
  const [loadError, setLoadError] = useState('')
  const [loadingDoc, setLoadingDoc] = useState(false)
  const [sidebarTab, setSidebarTab] = useState<'shelf' | 'toc'>('shelf')
  const [dragActive, setDragActive] = useState(false)
  const [fontSize, setFontSize] = useState(17)
  const [activeChapter, setActiveChapter] = useState(0)
  const [resumeIndex, setResumeIndex] = useState<number | null>(null)
  // 章节摘要：按 docId+章节缓存，切换章节不重复计算
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [summaryPoints, setSummaryPoints] = useState<string[]>([])
  const [summaryLoading, setSummaryLoading] = useState(false)
  // 是否跟随朗读位置自动滚动；用户手动滚动正文后关闭，点「定位」按钮恢复
  const [followCurrent, setFollowCurrent] = useState(true)
  const followCurrentRef = useRef(true)
  const autoScrollingRef = useRef(false)
  const autoScrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const summaryCache = useRef<Map<string, string[]>>(new Map())
  const sentenceRefs = useRef<Array<HTMLSpanElement | null>>([])

  // 程序触发的滚动要标记一下，避免被误判成用户手动滚动
  const markProgrammaticScroll = useCallback(() => {
    autoScrollingRef.current = true
    if (autoScrollTimer.current) clearTimeout(autoScrollTimer.current)
    autoScrollTimer.current = setTimeout(() => { autoScrollingRef.current = false }, 700)
  }, [])

  // 用户主动滚动正文（滚轮/触摸/拖动滚动条）→ 关闭自动跟随
  const handleUserScrollIntent = useCallback(() => {
    if (autoScrollingRef.current) return
    if (followCurrentRef.current) {
      followCurrentRef.current = false
      setFollowCurrent(false)
    }
  }, [])
  const contentRef = useRef<HTMLDivElement | null>(null)
  const reader = useReader()

  // 加载进度列表
  useEffect(() => {
    window.api.listProgress().then(setProgressList).catch(console.error)
  }, [])

  // 应用设置到朗读引擎
  useEffect(() => {
    reader.setSettings({ voice, rate, pitch: 0, volume: 0 })
  }, [voice, rate]) // eslint-disable-line react-hooks/exhaustive-deps

  // 当前句自动滚动到可视区（仅跟随模式下）
  useEffect(() => {
    if (followCurrent && reader.currentIndex >= 0) {
      markProgrammaticScroll()
      sentenceRefs.current[reader.currentIndex]?.scrollIntoView({
        behavior: 'smooth',
        block: 'center'
      })
    }
  }, [reader.currentIndex, followCurrent, markProgrammaticScroll])

  // 当前句所在章节高亮并切换正文（朗读跨章时自动跟随）
  useEffect(() => {
    if (!doc || reader.currentIndex < 0) return
    let idx = 0
    for (let i = 0; i < doc.chapters.length; i++) {
      if (reader.currentIndex >= doc.chapters[i].startIndex) idx = i
    }
    setActiveChapter((prev) => (prev === idx ? prev : idx))
  }, [reader.currentIndex, doc])

  // 切换章节时正文回到顶部（程序滚动，不算用户手动滚动）
  useEffect(() => {
    markProgrammaticScroll()
    contentRef.current?.scrollTo({ top: 0, behavior: 'auto' })
  }, [activeChapter, doc, markProgrammaticScroll])

  // 句子变化时保存进度
  const handleIndexChange = useCallback((index: number) => {
    setResumeIndex(null)
    if (!doc) return
    const percent = Math.round(((index + 1) / doc.sentences.length) * 100)
    window.api.saveProgress({
      docId: doc.id,
      filePath: doc.filePath,
      title: doc.title,
      sentenceIndex: index,
      percent
    }).then((saved) => {
      setProgressList((prev) => {
        const exists = prev.findIndex((p) => p.docId === saved.docId)
        if (exists >= 0) {
          const next = [...prev]
          next[exists] = saved
          return next
        }
        return [saved, ...prev]
      })
    }).catch(console.error)
  }, [doc])
  useEffect(() => {
    reader.onIndexChange(handleIndexChange)
  }, [handleIndexChange, reader])

  const showDocument = useCallback((parsed: ParsedDocument, saved?: ReadingProgress) => {
    setDoc(parsed)
    setLoadError('')
    reader.setSentences(parsed.sentences, parsed.chapters)
    if (saved && saved.sentenceIndex > 0) {
      // 定位到上次所在的章节
      let idx = 0
      for (let i = 0; i < parsed.chapters.length; i++) {
        if (saved.sentenceIndex >= parsed.chapters[i].startIndex) idx = i
      }
      setActiveChapter(idx)
      setResumeIndex(saved.sentenceIndex)
      setLoadError(`已恢复到上次阅读位置：第 ${saved.sentenceIndex + 1} 句（${saved.percent}%）`)
    } else {
      setActiveChapter(0)
      setResumeIndex(null)
    }
  }, [reader])

  const openDocument = useCallback(async (filePath: string) => {
    setLoadingDoc(true)
    setLoadError('')
    try {
      const parsed = await window.api.parseDocument(filePath)
      const saved = progressList.find((p) => p.docId === parsed.id)
      showDocument(parsed, saved)
    } catch (error) {
      setLoadError(`打开失败：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setLoadingDoc(false)
    }
  }, [progressList, showDocument])

  // 导入一批文件（拖放或批量选择）：全部加入书架，打开最后一本
  const importFiles = useCallback(async (paths: string[]) => {
    const valid = paths.filter((p) => SUPPORTED.test(p))
    const invalid = paths.length - valid.length
    if (valid.length === 0) {
      setLoadError('没有可导入的文档，支持 TXT / DOCX / EPUB / MD')
      return
    }
    setLoadingDoc(true)
    setLoadError('')
    let lastParsed: ParsedDocument | null = null
    const failures: string[] = []
    for (const filePath of valid) {
      try {
        const parsed = await window.api.parseDocument(filePath)
        const saved = await window.api.saveProgress({
          docId: parsed.id,
          filePath: parsed.filePath,
          title: parsed.title,
          sentenceIndex: 0,
          percent: 0
        })
        setProgressList((prev) =>
          prev.some((p) => p.docId === saved.docId)
            ? prev.map((p) => (p.docId === saved.docId ? saved : p))
            : [saved, ...prev]
        )
        lastParsed = parsed
      } catch (error) {
        failures.push(`${filePath.split(/[\\/]/).pop()}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    setLoadingDoc(false)
    if (lastParsed) showDocument(lastParsed)
    const notes: string[] = []
    if (failures.length) notes.push(`导入失败 ${failures.length} 本：${failures[0]}`)
    if (invalid > 0) notes.push(`跳过 ${invalid} 个不支持的文件（MOBI/AZW 请先用 Calibre 转 EPUB）`)
    if (notes.length) setLoadError(notes.join('；'))
    if (valid.length > 1 && failures.length === 0 && invalid === 0) {
      setLoadError(`已导入 ${valid.length} 本到书架`)
    }
  }, [showDocument])

  const handlePickMany = async () => {
    const paths = await window.api.pickDocuments()
    if (paths.length) await importFiles(paths)
  }

  const handleDrop = (event: React.DragEvent) => {
    event.preventDefault()
    setDragActive(false)
    const paths = Array.from(event.dataTransfer.files)
      .map((f) => window.api.getFilePath(f))
      .filter(Boolean)
    if (paths.length) void importFiles(paths)
  }

  const deleteProgress = async (docId: string) => {
    setProgressList((prev) => prev.filter((p) => p.docId !== docId))
    if (doc?.id === docId) {
      reader.setSentences([])
      setDoc(null)
    }
  }

  // 目录点击：切换章节显示（不打断播放）；点播放按钮则从该章开始朗读
  const goToChapter = (index: number, autoPlay = false) => {
    if (!doc) return
    const chapter = doc.chapters[index]
    if (!chapter) return
    setActiveChapter(index)
    setResumeIndex(null)
    setSummaryOpen(false)
    markProgrammaticScroll()
    contentRef.current?.scrollTo({ top: 0, behavior: 'auto' })
    if (autoPlay) {
      // 主动点播放，恢复跟随模式
      followCurrentRef.current = true
      setFollowCurrent(true)
      reader.jumpTo(chapter.startIndex)
    }
  }

  // 点击句子：从该句开始朗读，恢复跟随
  const handleSentenceClick = (index: number) => {
    setResumeIndex(null)
    followCurrentRef.current = true
    setFollowCurrent(true)
    markProgrammaticScroll()
    reader.jumpTo(index)
  }

  // 定位到当前朗读位置：恢复跟随并滚动过去
  const locateCurrent = () => {
    if (reader.currentIndex < 0) return
    followCurrentRef.current = true
    setFollowCurrent(true)
    markProgrammaticScroll()
    sentenceRefs.current[reader.currentIndex]?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  // 总结当前章节（本地抽取，无需联网），带缓存
  const summarizeCurrent = useCallback(async (force = false) => {
    if (!doc) return
    const chapter = doc.chapters[activeChapter]
    if (!chapter) return
    const key = `${doc.id}:${activeChapter}`
    setSummaryOpen(true)
    if (!force && summaryCache.current.has(key)) {
      setSummaryPoints(summaryCache.current.get(key)!)
      return
    }
    setSummaryLoading(true)
    try {
      const sentences = doc.sentences.slice(chapter.startIndex, chapter.endIndex)
      const result = await window.api.summarizeChapter(sentences, 6)
      summaryCache.current.set(key, result.points)
      setSummaryPoints(result.points)
    } catch (error) {
      setSummaryPoints([`总结失败：${error instanceof Error ? error.message : String(error)}`])
    } finally {
      setSummaryLoading(false)
    }
  }, [doc, activeChapter])

  const percent = doc && reader.currentIndex >= 0
    ? Math.round(((reader.currentIndex + 1) / doc.sentences.length) * 100)
    : doc ? (progressList.find((p) => p.docId === doc.id)?.percent ?? 0) : 0

  // 当前章的段落（只渲染这一章的内容）
  const visibleParagraphs = doc
    ? (() => {
        const chapter = doc.chapters[activeChapter]
        if (!chapter) return []
        const endPara = doc.chapters[activeChapter + 1]?.paragraphIndex ?? doc.paragraphs.length
        return doc.paragraphs
          .map((p, i) => ({ p, i }))
          .slice(chapter.paragraphIndex, endPara)
      })()
    : []

  return (
    <div
      className={`reader ${dragActive ? 'drag-active' : ''}`}
      onDragEnter={(e) => { e.preventDefault(); setDragActive(true) }}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragActive(false)
      }}
      onDrop={handleDrop}
    >
      <aside className="reader-sidebar">
        <div className="sidebar-tabs">
          <button
            className={sidebarTab === 'shelf' ? 'active' : ''}
            onClick={() => setSidebarTab('shelf')}
          >
            <Library size={14} /> 书架
          </button>
          <button
            className={sidebarTab === 'toc' ? 'active' : ''}
            onClick={() => setSidebarTab('toc')}
          >
            <List size={14} /> 目录
          </button>
        </div>

        {sidebarTab === 'shelf' ? (
          <>
            <div className="sidebar-head">
              <span className="sidebar-title"><BookOpen size={16} /> 我的书架</span>
              <button className="icon-btn" onClick={handlePickMany} title="批量导入文档" disabled={loadingDoc}>
                {loadingDoc ? <Loader2 size={16} className="spin" /> : <Plus size={17} />}
              </button>
            </div>
            <div className="shelf-list">
              {progressList.length === 0 && (
                <div className="shelf-empty">
                  <BookMarked size={30} />
                  <p>书架还是空的</p>
                  <span>点 + 选择，或把文件直接拖到这里</span>
                </div>
              )}
              {progressList.map((item) => (
                <div
                  key={item.docId}
                  className={`shelf-item ${doc?.id === item.docId ? 'active' : ''}`}
                  onClick={() => openDocument(item.filePath)}
                >
                  <div className="shelf-item-main">
                    <FileText size={15} className="shelf-file-icon" />
                    <div className="shelf-item-info">
                      <span className="shelf-title" title={item.title}>{item.title}</span>
                      <span className="shelf-meta">{formatTime(item.updatedAt)}</span>
                    </div>
                    <button
                      className="shelf-delete"
                      title="从书架移除"
                      onClick={(e) => { e.stopPropagation(); void deleteProgress(item.docId) }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                  <div className="shelf-progress">
                    <div className="progress-track"><div className="progress-fill" style={{ width: `${item.percent}%` }} /></div>
                    <span className="progress-text">{item.percent}%</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="shelf-drop-hint">
              <UploadCloud size={14} /> 拖入文件即可导入
            </div>
          </>
        ) : (
          <>
            <div className="sidebar-head">
              <span className="sidebar-title"><List size={16} /> 章节目录</span>
              <span className="sidebar-count">{doc ? `${doc.chapters.length} 章` : '未打开'}</span>
            </div>
            <div className="toc-list">
              {!doc && (
                <div className="shelf-empty">
                  <List size={30} />
                  <p>还没有目录</p>
                  <span>先在书架打开一本书</span>
                </div>
              )}
              {doc?.chapters.map((chapter, i) => (
                <div
                  key={i}
                  className={`toc-item ${activeChapter === i ? 'active' : ''}`}
                  onClick={() => goToChapter(i)}
                >
                  <span className="toc-title" title={chapter.title}>{chapter.title}</span>
                  <button
                    className="toc-play"
                    title="从本章开始朗读"
                    onClick={(e) => { e.stopPropagation(); goToChapter(i, true) }}
                  >
                    <Play size={12} />
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
        <div className="sidebar-foot">
          <Volume2 size={13} /> 逐句朗读 · 自动续播
        </div>
      </aside>

      <main className="reader-main">
        {!doc ? (
          <div className="reader-welcome">
            <div className="welcome-icon"><BookOpen size={38} /></div>
            <h2>把文档变成有声书</h2>
            <p>导入一本小说，点任意一句即可从那里开始朗读</p>
            <button className="btn btn-primary" onClick={handlePickMany} disabled={loadingDoc}>
              {loadingDoc ? <Loader2 size={16} className="spin" /> : <Plus size={16} />}
              导入文档（可多选）
            </button>
            <div className="welcome-formats">支持 TXT · DOCX · EPUB · MD，也可直接拖入书架（MOBI/AZW 请先用 Calibre 转 EPUB）</div>
          </div>
        ) : (
          <>
            <div className="reader-header">
              <div className="reader-doc-info">
                <h2>{doc.chapters[activeChapter]?.title ?? doc.title}</h2>
                <span>{doc.title} · 第 {activeChapter + 1}/{doc.chapters.length} 章 · {doc.charCount} 字</span>
              </div>
              <div className="reader-header-tools">
                <button
                  className={`summarize-btn ${summaryOpen ? 'active' : ''}`}
                  onClick={() => (summaryOpen ? setSummaryOpen(false) : void summarizeCurrent())}
                  title="总结本章要点（本地生成，无需联网）"
                >
                  <Sparkles size={14} /> 总结本章
                </button>
                <div className="reader-font-tools">
                  <button onClick={() => setFontSize((v) => Math.max(13, v - 1))} title="缩小字号"><Minus size={14} /></button>
                  <Type size={14} />
                  <button onClick={() => setFontSize((v) => Math.min(26, v + 1))} title="放大字号"><Plus size={14} /></button>
                </div>
              </div>
              {loadError && (
                <div className={`reader-notice ${loadError.startsWith('打开失败') || loadError.startsWith('导入失败') || loadError.startsWith('没有') ? 'error' : ''}`}>
                  <AlertCircle size={14} />
                  {loadError}
                </div>
              )}
            </div>

            {summaryOpen && (
              <div className="summary-panel">
                <div className="summary-head">
                  <span className="summary-title"><Sparkles size={15} /> 本章要点 · {doc.chapters[activeChapter]?.title}</span>
                  <div className="summary-head-actions">
                    <button onClick={() => void summarizeCurrent(true)} title="重新总结" disabled={summaryLoading}>
                      <RotateCw size={13} />
                    </button>
                    <button onClick={() => setSummaryOpen(false)} title="关闭"><X size={15} /></button>
                  </div>
                </div>
                <div className="summary-body">
                  {summaryLoading ? (
                    <div className="summary-loading"><Loader2 size={16} className="spin" /> 正在提取本章要点…</div>
                  ) : (
                    <ol className="summary-list">
                      {summaryPoints.map((point, i) => (
                        <li key={i}>{point}</li>
                      ))}
                    </ol>
                  )}
                </div>
                <div className="summary-foot">本地智能提取 · 从本章中筛选关键句，无需联网</div>
              </div>
            )}

            <div
              className="reader-content book-content"
              ref={contentRef}
              onWheel={handleUserScrollIntent}
              onTouchMove={handleUserScrollIntent}
              onScroll={handleUserScrollIntent}
              style={{ fontSize: `${fontSize}px` }}
            >
              {visibleParagraphs.map(({ p: paragraph, i: pi }) => {
                const isChapterStart = paragraph.heading !== null ||
                  doc.chapters.some((c) => c.paragraphIndex === pi)
                if (isChapterStart) {
                  return (
                    <div key={pi} className="book-chapter-title">
                      <h3>{paragraph.heading ?? doc.chapters[activeChapter]?.title}</h3>
                      <button
                        className="chapter-read-btn"
                        onClick={() => reader.jumpTo(paragraph.startIndex)}
                        title="从本章开始朗读"
                      >
                        <Headphones size={13} /> 朗读本章
                      </button>
                    </div>
                  )
                }
                return (
                  <p key={pi} className="book-paragraph">
                    {doc.sentences.slice(paragraph.startIndex, paragraph.endIndex).map((sentence, si) => {
                      const index = paragraph.startIndex + si
                      return (
                        <span
                          key={index}
                          ref={(el) => { sentenceRefs.current[index] = el }}
                          className={`book-sentence ${reader.currentIndex === index ? 'current' : ''} ${resumeIndex === index ? 'resume' : ''}`}
                          onClick={() => handleSentenceClick(index)}
                          title="点击从这里开始朗读"
                        >
                          {sentence}
                        </span>
                      )
                    })}
                  </p>
                )
              })}
              {activeChapter < doc.chapters.length - 1 && (
                <button className="next-chapter-btn" onClick={() => goToChapter(activeChapter + 1, true)}>
                  下一章：{doc.chapters[activeChapter + 1]?.title} <Play size={13} />
                </button>
              )}
            </div>

            <div className="reader-controls">
              <div className="control-progress">
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${percent}%` }} />
                </div>
                <span className="progress-text">
                  {reader.currentIndex >= 0 ? `第 ${reader.currentIndex + 1}/${doc.sentences.length} 句` : `共 ${doc.sentences.length} 句`} · {percent}%
                </span>
              </div>
              <div className="control-row">
                <div className="control-buttons">
                  <button className="ctrl-btn" onClick={reader.prev} disabled={reader.currentIndex <= 0} title="上一句">
                    <SkipBack size={17} />
                  </button>
                  <button className="ctrl-btn ctrl-play" onClick={reader.isPlaying ? reader.pause : reader.play} disabled={reader.isLoading}>
                    {reader.isLoading ? <Loader2 size={19} className="spin" /> : reader.isPlaying ? <Pause size={19} /> : <Play size={19} />}
                  </button>
                  <button className="ctrl-btn" onClick={reader.next} disabled={reader.currentIndex >= doc.sentences.length - 1} title="下一句">
                    <SkipForward size={17} />
                  </button>
                  <button
                    className={`ctrl-btn locate-btn ${!followCurrent ? 'attention' : ''}`}
                    onClick={locateCurrent}
                    disabled={reader.currentIndex < 0}
                    title="定位到当前朗读位置"
                  >
                    <LocateFixed size={16} />
                  </button>
                </div>
                <div className="control-settings">
                  <label className="voice-select-label">
                    <Volume2 size={14} />
                    <select value={voice} onChange={(e) => setVoice(e.target.value)}>
                      {VOICES.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                    </select>
                  </label>
                  <label className="rate-label">
                    语速
                    <input
                      type="range"
                      min="-50"
                      max="50"
                      value={rate}
                      onChange={(e) => setRate(Number(e.target.value))}
                    />
                    <span className="rate-value">{rate >= 0 ? '+' : ''}{rate}%</span>
                  </label>
                </div>
              </div>
              {reader.status && <div className="reader-status"><AlertCircle size={13} /> {reader.status}</div>}
            </div>
          </>
        )}
      </main>

      {dragActive && (
        <div className="reader-drop-overlay">
          <div className="drop-box">
            <UploadCloud size={42} />
            <h3>松开鼠标导入文档</h3>
            <p>支持 TXT · DOCX · EPUB · MD，可一次拖入多本</p>
          </div>
        </div>
      )}
    </div>
  )
}
