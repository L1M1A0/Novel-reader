import { contextBridge, ipcRenderer, webUtils } from 'electron'

const api = {
  synthesize: (options: {
    text: string
    voice: string
    rate: number
    pitch: number
    volume: number
  }): Promise<Uint8Array> => ipcRenderer.invoke('tts:synthesize', options),
  saveAudio: (data: Uint8Array, suggestedName: string): Promise<{
    success: boolean
    filePath: string
    error?: string
  }> => ipcRenderer.invoke('tts:save', data, suggestedName),
  pickDocument: (): Promise<string | null> => ipcRenderer.invoke('doc:pick'),
  pickDocuments: (): Promise<string[]> => ipcRenderer.invoke('doc:pick-many'),
  parseDocument: (filePath: string): Promise<{
    id: string
    title: string
    filePath: string
    format: string
    text: string
    sentences: string[]
    paragraphs: Array<{
      text: string
      heading: string | null
      startIndex: number
      endIndex: number
    }>
    chapters: Array<{
      title: string
      startIndex: number
      endIndex: number
      paragraphIndex: number
    }>
    charCount: number
  }> => ipcRenderer.invoke('doc:parse', filePath),
  summarizeChapter: (sentences: string[], maxPoints?: number): Promise<{
    points: string[]
    method: 'local-extractive'
  }> => ipcRenderer.invoke('doc:summarize', sentences, maxPoints),
  listProgress: (): Promise<Array<{
    docId: string
    filePath: string
    title: string
    sentenceIndex: number
    percent: number
    updatedAt: number
  }>> => ipcRenderer.invoke('progress:list'),
  saveProgress: (entry: {
    docId: string
    filePath: string
    title: string
    sentenceIndex: number
    percent: number
  }): Promise<unknown> => ipcRenderer.invoke('progress:save', entry),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke('open-external', url),
  /** 从拖放的 File 对象取本地路径（Electron 32+ File.path 已移除） */
  getFilePath: (file: File): string => webUtils.getPathForFile(file)
}

contextBridge.exposeInMainWorld('api', api)
