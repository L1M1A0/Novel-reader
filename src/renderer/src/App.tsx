import { useState } from 'react'
import { Sparkles, BookOpen, PenLine } from 'lucide-react'
import TextToSpeechView from './TextToSpeechView'
import ReaderView from './ReaderView'

type Tab = 'tts' | 'reader'

function App() {
  const [tab, setTab] = useState<Tab>('tts')

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon"><Sparkles size={20} /></div>
          <div>
            <h1>甜音工坊</h1>
            <p>让文字有温度</p>
          </div>
        </div>
        <nav className="tab-nav">
          <button
            className={`tab-btn ${tab === 'tts' ? 'active' : ''}`}
            onClick={() => setTab('tts')}
          >
            <PenLine size={15} /> 文本转语音
          </button>
          <button
            className={`tab-btn ${tab === 'reader' ? 'active' : ''}`}
            onClick={() => setTab('reader')}
          >
            <BookOpen size={15} /> 文档朗读
          </button>
        </nav>
        <div className="topbar-right">
          <span className="badge"><span className="dot" /> 在线音色</span>
        </div>
      </header>

      {tab === 'tts' ? <TextToSpeechView /> : <ReaderView />}
    </div>
  )
}

export default App
