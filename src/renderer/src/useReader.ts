import { useCallback, useEffect, useRef, useState } from 'react'
import type { Chapter, SynthOptions } from './types'

/** 单句合成重试次数（主进程内部还有 3 次重试，这里是渲染层的额外兜底） */
const MAX_RETRY = 6
const RETRY_BASE_MS = 500

/** 按句朗读引擎：逐句合成 + 本章预合成 + 失败重试 + 跨章自动续播 */
export function useReader() {
  const [currentIndex, setCurrentIndex] = useState(-1)
  const [isPlaying, setIsPlaying] = useState(false)
  const [status, setStatus] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  const sentencesRef = useRef<string[]>([])
  const chaptersRef = useRef<Chapter[]>([])
  const cacheRef = useRef<Map<number, string>>(new Map()) // 句索引 -> 音频 URL
  const pendingRef = useRef<Map<number, Promise<string>>>(new Map()) // 正在合成的句
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const playTokenRef = useRef(0) // 播放令牌，用于中断旧的播放序列
  const prefetchTokenRef = useRef(0) // 预合成令牌，切换播放时停止旧的后台预合成
  const prefetchedChapterRef = useRef<{ token: number; chapterIdx: number } | null>(null) // 已启动整章预合成的标记
  const settingsRef = useRef<{ voice: string; rate: number; pitch: number; volume: number }>({
    voice: 'zh-CN-XiaoxiaoNeural',
    rate: 0,
    pitch: 0,
    volume: 0
  })
  const onIndexChangeRef = useRef<((index: number) => void) | null>(null)

  const clearAudio = useCallback(() => {
    playTokenRef.current++
    prefetchTokenRef.current++
    prefetchedChapterRef.current = null
    audioRef.current?.pause()
    audioRef.current = null
    for (const url of cacheRef.current.values()) URL.revokeObjectURL(url)
    cacheRef.current.clear()
    pendingRef.current.clear()
    setIsPlaying(false)
  }, [])

  const setSentences = useCallback((sentences: string[], chapters: Chapter[] = []) => {
    clearAudio()
    sentencesRef.current = sentences
    chaptersRef.current = chapters
    setCurrentIndex(-1)
  }, [clearAudio])

  const setSettings = useCallback((settings: { voice: string; rate: number; pitch: number; volume: number }) => {
    clearAudio()
    settingsRef.current = settings
  }, [clearAudio])

  const onIndexChange = useCallback((cb: (index: number) => void) => {
    onIndexChangeRef.current = cb
  }, [])

  /** 判断某句属于哪一章 */
  const chapterOf = useCallback((index: number): number => {
    const chapters = chaptersRef.current
    if (!chapters.length) return -1
    for (let i = 0; i < chapters.length; i++) {
      if (index >= chapters[i].startIndex && index < chapters[i].endIndex) return i
    }
    return -1
  }, [])

  /** 合成指定句子（带缓存、去重、失败重试） */
  const getAudio = useCallback(async (index: number): Promise<string | null> => {
    const sentences = sentencesRef.current
    if (index < 0 || index >= sentences.length) return null

    const cached = cacheRef.current.get(index)
    if (cached) return cached

    const pending = pendingRef.current.get(index)
    if (pending) return await pending

    const options: SynthOptions = {
      text: sentences[index],
      ...settingsRef.current
    }
    const task = (async () => {
      let lastError: unknown = new Error('未知错误')
      for (let attempt = 0; attempt < MAX_RETRY; attempt++) {
        try {
          const data = await window.api.synthesize(options)
          const url = URL.createObjectURL(new Blob([data as BlobPart], { type: 'audio/mpeg' }))
          cacheRef.current.set(index, url)
          pendingRef.current.delete(index)
          return url
        } catch (error) {
          lastError = error
          pendingRef.current.delete(index)
          if (attempt < MAX_RETRY - 1) {
            await new Promise((r) => setTimeout(r, RETRY_BASE_MS * (attempt + 1)))
          }
        }
      }
      throw lastError
    })()
    pendingRef.current.set(index, task)

    try {
      return await task
    } catch (error) {
      pendingRef.current.delete(index)
      throw error
    }
  }, [])

  /**
   * 后台串行预合成：从 fromIndex 开始，一路合成到本章最后一句。
   * 只预合成当前章，跨章交给播放到那一章时再触发。
   * 前一句合成成功后才启动下一句，保证顺序、避免并发压垮服务。
   */
  const prefetchChapter = useCallback((fromIndex: number, chapterIdx: number, token: number) => {
    const chapters = chaptersRef.current
    const sentences = sentencesRef.current
    const endIndex = chapterIdx >= 0 ? chapters[chapterIdx].endIndex : sentences.length
    void (async () => {
      for (let i = fromIndex + 1; i < endIndex; i++) {
        if (token !== prefetchTokenRef.current) return // 播放已切换，停止预合成
        try {
          await getAudio(i)
        } catch (error) {
          // 单句重试耗尽仍失败，跳过它继续预合成后面的（播放到时还会再试）
          console.warn('[reader] prefetch failed at', i, error)
        }
      }
    })()
  }, [getAudio])

  /**
   * 计算下一句索引：跨章时跳到下一章第一句，章内顺序 +1。
   * 返回 -1 表示全书读完。
   */
  const nextIndexOf = useCallback((index: number): number => {
    const ci = chapterOf(index)
    let next = index + 1
    if (ci >= 0 && next >= chaptersRef.current[ci].endIndex) {
      if (ci + 1 < chaptersRef.current.length) next = chaptersRef.current[ci + 1].startIndex
      else return -1
    }
    if (next >= sentencesRef.current.length) return -1
    return next
  }, [chapterOf])

  /**
   * 播放序列：从 startIndex 连续往下读，跨章自动进入下一章。
   * 单句合成/播放失败不中断——重试耗尽后跳过该句继续下一句，保证整章读下去。
   * 同一个 token 贯穿整段播放，天然衔接的下一句不中断后台预合成。
   */
  const playSequence = useCallback(async (startIndex: number, token: number) => {
    let index = startIndex
    if (index < 0 || index >= sentencesRef.current.length) return

    while (token === playTokenRef.current && index >= 0 && index < sentencesRef.current.length) {
      setIsLoading(true)
      setStatus(`正在合成第 ${index + 1} 句…`)
      let url: string | null = null
      try {
        url = await getAudio(index)
      } catch (error) {
        console.warn('[reader] 合成失败，跳过该句:', index, error)
        setStatus(`第 ${index + 1} 句合成失败，已跳过`)
      }
      if (token !== playTokenRef.current) return
      setIsLoading(false)

      if (url) {
        setCurrentIndex(index)
        onIndexChangeRef.current?.(index)
        setStatus('')

        // 进入某章时启动一次「本章剩余句子」的后台整章预合成；
        // 同一章内的后续句子不再重复启动，跨章时 chapterIdx 变化会自动触发下一章
        const ci = chapterOf(index)
        const marked = prefetchedChapterRef.current
        if (!marked || marked.token !== token || marked.chapterIdx !== ci) {
          prefetchedChapterRef.current = { token, chapterIdx: ci }
          prefetchChapter(index, ci, token)
        }

        const audio = new Audio(url)
        audioRef.current = audio
        setIsPlaying(true)

        // 关键：真正播放，等待自然结束或暂停
        let playError = ''
        await new Promise<void>((resolve) => {
          audio.onended = () => resolve()
          audio.onerror = () => { playError = '音频解码失败'; resolve() }
          audio.onpause = () => { if (!audio.ended) resolve() }
          audio.play().catch((error: unknown) => {
            playError = error instanceof Error ? error.message : String(error)
            resolve()
          })
        })
        if (token !== playTokenRef.current) return
        if (playError) setStatus(`第 ${index + 1} 句播放失败：${playError}`)
      }

      const next = nextIndexOf(index)
      if (next < 0) {
        setIsPlaying(false)
        setStatus('全书已读完')
        return
      }
      index = next
    }
  }, [getAudio, prefetchChapter, chapterOf, nextIndexOf])

  /** 从指定句开始一段新的播放序列 */
  const startFrom = useCallback((index: number) => {
    const token = ++playTokenRef.current
    prefetchTokenRef.current++
    audioRef.current?.pause()
    audioRef.current = null
    void playSequence(index, token)
  }, [playSequence])

  const play = useCallback(() => {
    startFrom(currentIndex >= 0 ? currentIndex : 0)
  }, [currentIndex, startFrom])

  const pause = useCallback(() => {
    playTokenRef.current++
    prefetchTokenRef.current++
    audioRef.current?.pause()
    setIsPlaying(false)
    setStatus('已暂停')
  }, [])

  const jumpTo = useCallback((index: number) => {
    startFrom(index)
  }, [startFrom])

  const next = useCallback(() => {
    const target = Math.min(currentIndex + 1, sentencesRef.current.length - 1)
    startFrom(target < 0 ? 0 : target)
  }, [currentIndex, startFrom])

  const prev = useCallback(() => {
    const target = Math.max(currentIndex - 1, 0)
    startFrom(target)
  }, [currentIndex, startFrom])

  useEffect(() => {
    return () => {
      playTokenRef.current++
      prefetchTokenRef.current++
      audioRef.current?.pause()
      for (const url of cacheRef.current.values()) URL.revokeObjectURL(url)
    }
  }, [])

  return {
    currentIndex,
    isPlaying,
    isLoading,
    status,
    setSentences,
    setSettings,
    onIndexChange,
    play,
    pause,
    jumpTo,
    next,
    prev
  }
}
