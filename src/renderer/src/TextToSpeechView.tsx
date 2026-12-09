import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Sparkles,
  Volume2,
  Download,
  RotateCcw,
  Loader2,
  CheckCircle2,
  AlertCircle,
  FileText,
  SlidersHorizontal,
  Play,
  Square,
  Wand2
} from 'lucide-react'
import type { Voice } from './types'

const VOICES: Voice[] = [
  { id: 'zh-CN-XiaoxiaoNeural', name: '甜美少女 · 晓晓', desc: '清亮甜美，适合言情甜宠', tag: '甜美', tagType: 'sweet' },
  { id: 'zh-CN-XiaoyiNeural', name: '俏皮少女 · 晓伊', desc: '灵动可爱，适合轻松日常', tag: '甜美', tagType: 'sweet' },
  { id: 'zh-CN-YunxiaNeural', name: '少年音 · 云夏', desc: '清澈少年感，适合校园青春', tag: '少年', tagType: 'child' },
  { id: 'zh-CN-liaoning-XiaobeiNeural', name: '东北女声 · 晓北', desc: '幽默接地气，东北方言', tag: '方言', tagType: 'warm' },
  { id: 'zh-CN-shaanxi-XiaoniNeural', name: '陕西女声 · 晓妮', desc: '醇厚亲切，陕西方言', tag: '方言', tagType: 'warm' },
  { id: 'zh-CN-YunxiNeural', name: '阳光青年 · 云希', desc: '活力清爽，适合玄幻冒险', tag: '青年', tagType: 'cool' },
  { id: 'zh-CN-YunjianNeural', name: '成熟大叔 · 云健', desc: '沉稳浑厚，适合悬疑历史', tag: '大叔', tagType: 'cool' },
  { id: 'zh-CN-YunyangNeural', name: '专业主播 · 云扬', desc: '标准播音，适合资讯解说', tag: '主播', tagType: 'cool' }
]

const SAMPLE_TEXT = `夜色温柔，城市灯火次第亮起。她捧着一杯热奶茶，走在熟悉的小巷里，嘴角不自觉地上扬。也许幸福从来都不遥远，它就藏在每一个平凡又闪光的瞬间里。`

type Status = 'idle' | 'synth' | 'ready' | 'error'

export default function TextToSpeechView() {
  const [text, setText] = useState('')
  const [voice, setVoice] = useState(VOICES[0].id)
  const [rate, setRate] = useState(0)
  const [pitch, setPitch] = useState(0)
  const [volume, setVolume] = useState(0)
  const [status, setStatus] = useState<Status>('idle')
  const [message, setMessage] = useState('')
  const [audioUrl, setAudioUrl] = useState('')
  const [isPlaying, setIsPlaying] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const audioDataRef = useRef<Uint8Array | null>(null)
  const urlRef = useRef('')
  const requestIdRef = useRef(0)

  useEffect(() => {
    return () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
      audioRef.current?.pause()
    }
  }, [])

  // 文本/音色/参数变化后，旧的音频数据即失效，必须清掉，否则试听会播放旧声音
  const resetAudio = useCallback(() => {
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current)
      urlRef.current = ''
    }
    audioDataRef.current = null
    audioRef.current?.pause()
    audioRef.current = null
    setIsPlaying(false)
    setAudioUrl('')
  }, [])

  const synth = useCallback(async (overrideVoice?: string): Promise<Uint8Array | null> => {
    const targetVoice = overrideVoice ?? voice
    if (!text.trim()) {
      setStatus('error')
      setMessage('请先输入要转换的文字')
      return null
    }
    if (text.length > 3000) {
      setStatus('error')
      setMessage('单次建议不超过 3000 字，请分段转换')
      return null
    }
    const requestId = ++requestIdRef.current
    setStatus('synth')
    setMessage(`正在用「${VOICES.find((v) => v.id === targetVoice)?.name ?? targetVoice}」合成语音…`)
    try {
      const data = await window.api.synthesize({
        text,
        voice: targetVoice,
        rate,
        pitch,
        volume
      })
      // 丢弃过期请求（例如快速连续切换音色时的旧结果）
      if (requestId !== requestIdRef.current) return null
      audioDataRef.current = data
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
      const url = URL.createObjectURL(new Blob([data as BlobPart], { type: 'audio/mpeg' }))
      urlRef.current = url
      setAudioUrl(url)
      setStatus('ready')
      setMessage('合成完成，可以试听或导出')
      return data
    } catch (error) {
      if (requestId !== requestIdRef.current) return null
      console.error('[renderer] synth failed:', error)
      setStatus('error')
      setMessage(`合成失败：${error instanceof Error ? error.message : String(error)}`)
      return null
    }
  }, [text, voice, rate, pitch, volume])

  const playCurrent = useCallback(async () => {
    const url = urlRef.current
    if (!url) return
    audioRef.current?.pause()
    const audio = new Audio(url)
    audio.onended = () => setIsPlaying(false)
    audio.onerror = () => {
      setIsPlaying(false)
      setStatus('error')
      setMessage('音频播放失败，请重新合成')
    }
    audioRef.current = audio
    await audio.play()
    setIsPlaying(true)
  }, [])

  const handlePlay = async () => {
    if (isPlaying) {
      audioRef.current?.pause()
      setIsPlaying(false)
      return
    }
    if (!urlRef.current) {
      const data = await synth()
      if (!data) return
    }
    await playCurrent()
  }

  const handleVoiceChange = async (newVoice: string) => {
    if (newVoice === voice) return
    requestIdRef.current++ // 使进行中的旧合成失效
    setVoice(newVoice)
    resetAudio()
    setStatus('idle')
    setMessage('')
    // 有文本时自动用新音色合成并播放，直接听到音色变化
    if (text.trim()) {
      const data = await synth(newVoice)
      if (data) await playCurrent()
    }
  }

  const handleExport = async () => {
    let data = audioDataRef.current
    if (!data) {
      data = await synth()
      if (!data) return
    }
    setStatus('synth')
    setMessage('正在准备导出…')
    const voiceName = VOICES.find((v) => v.id === voice)?.name ?? voice
    const safeName = `${voiceName}-${new Date().toISOString().slice(0, 10)}.mp3`.replace(
      /[\\/:*?"<>|]/g,
      '_'
    )
    const result = await window.api.saveAudio(data, safeName)
    if (result.success) {
      setStatus('ready')
      setMessage(`已保存到：${result.filePath}`)
    } else if (result.error) {
      setStatus('error')
      setMessage(`保存失败：${result.error}`)
    } else {
      setStatus('ready')
      setMessage('已取消保存')
    }
  }

  const paramChanged = () => {
    requestIdRef.current++
    resetAudio()
    setStatus('idle')
    setMessage('')
  }

  const handleReset = () => {
    setRate(0)
    setPitch(0)
    setVolume(0)
    paramChanged()
    setMessage('参数已重置')
  }

  const busy = status === 'synth'

  return (
    <div className="tts-view">
      <main className="main">
        <section className="panel input-panel">
          <div className="section-head">
            <div className="section-title"><FileText size={17} /> 文本内容</div>
            <div className="section-actions">
              <span className="count">{text.length} 字</span>
              <button className="link-btn" onClick={() => {
                setText(SAMPLE_TEXT)
                resetAudio()
                setStatus('idle')
                setMessage('')
              }}>
                <Wand2 size={14} /> 填入示例
              </button>
              <button className="link-btn" onClick={() => {
                setText('')
                resetAudio()
                setStatus('idle')
                setMessage('')
              }} disabled={!text}>
                <RotateCcw size={14} /> 清空
              </button>
            </div>
          </div>
          <textarea
            className="text-input"
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              resetAudio()
              setStatus('idle')
              setMessage('')
            }}
            placeholder="在这里输入想转换成语音的文字，比如一段小说、一篇散文，或任何你想听的内容…"
            spellCheck={false}
          />
          <div className="hint">💡 建议使用 3000 字以内的文本，长篇内容可分段转换后拼接</div>
        </section>

        <section className="panel voice-panel">
          <div className="section-head">
            <div className="section-title"><Volume2 size={17} /> 选择音色</div>
            <span className="section-sub">共 {VOICES.length} 种音色 · 免费使用</span>
          </div>
          <div className="voice-grid">
            {VOICES.map((v) => (
              <button
                key={v.id}
                className={`voice-card ${voice === v.id ? 'active' : ''}`}
                onClick={() => handleVoiceChange(v.id)}
              >
                <div className="voice-card-top">
                  <span className="voice-name">{v.name}</span>
                  {v.tag && <span className={`tag tag-${v.tagType}`}>{v.tag}</span>}
                </div>
                <span className="voice-desc">{v.desc}</span>
                {voice === v.id && <CheckCircle2 className="voice-check" size={16} />}
              </button>
            ))}
          </div>
        </section>

        <section className="panel control-panel">
          <div className="section-head">
            <div className="section-title"><SlidersHorizontal size={17} /> 语音参数</div>
            <button className="link-btn" onClick={handleReset}><RotateCcw size={14} /> 重置</button>
          </div>
          <div className="sliders">
            <div className="slider-row">
              <label>语速 <span className="slider-value">{rate >= 0 ? '+' : ''}{rate}%</span></label>
              <input type="range" min="-50" max="50" value={rate} onChange={(e) => { setRate(Number(e.target.value)); paramChanged() }} />
              <div className="slider-labels"><span>慢</span><span>正常</span><span>快</span></div>
            </div>
            <div className="slider-row">
              <label>音调 <span className="slider-value">{pitch >= 0 ? '+' : ''}{pitch}Hz</span></label>
              <input type="range" min="-50" max="50" value={pitch} onChange={(e) => { setPitch(Number(e.target.value)); paramChanged() }} />
              <div className="slider-labels"><span>低沉</span><span>正常</span><span>高亮</span></div>
            </div>
            <div className="slider-row">
              <label>音量 <span className="slider-value">{volume >= 0 ? '+' : ''}{volume}%</span></label>
              <input type="range" min="-50" max="50" value={volume} onChange={(e) => { setVolume(Number(e.target.value)); paramChanged() }} />
              <div className="slider-labels"><span>小</span><span>正常</span><span>大</span></div>
            </div>
          </div>
        </section>

        <section className="action-bar">
          <div className={`status status-${status}`}>
            {busy ? <Loader2 size={16} className="spin" /> : status === 'ready' ? <CheckCircle2 size={16} /> : status === 'error' ? <AlertCircle size={16} /> : <Sparkles size={16} />}
            <span>{message || '准备好后即可合成，首次使用需要联网'}</span>
          </div>
          <div className="action-buttons">
            <button className="btn btn-secondary" onClick={handlePlay} disabled={busy}>
              {isPlaying ? <Square size={16} /> : <Play size={16} />}
              {isPlaying ? '停止' : '试听'}
            </button>
            <button className="btn btn-primary" onClick={handleExport} disabled={busy}>
              {busy ? <Loader2 size={16} className="spin" /> : <Download size={16} />}
              导出 MP3
            </button>
          </div>
        </section>
      </main>
    </div>
  )
}

