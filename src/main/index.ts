import { app, shell, BrowserWindow, ipcMain, dialog } from 'electron'
import { join } from 'path'
import { writeFile, readFile } from 'fs/promises'
import { existsSync } from 'fs'
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts'
import { parseDocument, docId } from './document'
import { summarizeChapter } from './summarize'

const PROGRESS_PATH = join(app.getPath('userData'), 'reading-progress.json')

interface ReadingProgress {
  docId: string
  filePath: string
  title: string
  sentenceIndex: number
  percent: number
  updatedAt: number
}

async function readProgress(): Promise<ReadingProgress[]> {
  try {
    if (!existsSync(PROGRESS_PATH)) return []
    return JSON.parse(await readFile(PROGRESS_PATH, 'utf-8')) as ReadingProgress[]
  } catch {
    return []
  }
}

async function writeProgress(items: ReadingProgress[]): Promise<void> {
  try {
    await writeFile(PROGRESS_PATH, JSON.stringify(items, null, 2), 'utf-8')
  } catch (error) {
    console.error('[progress] write failed:', error)
  }
}

const isDev = !app.isPackaged

function signedPercent(value: number): string {
  return `${value >= 0 ? '+' : ''}${Math.round(value)}%`
}

function signedHz(value: number): string {
  return `${value >= 0 ? '+' : ''}${Math.round(value)}Hz`
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

async function synthesizeOnce(options: SynthOptions): Promise<Buffer> {
  const { text, voice, rate, pitch, volume } = options
  const ttsClient = new MsEdgeTTS()
  await ttsClient.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3)
  const { audioStream } = ttsClient.toStream(escapeXml(text.trim()), {
    rate: signedPercent(rate),
    pitch: signedHz(pitch),
    volume: signedPercent(volume)
  })
  const chunks: Buffer[] = []
  await new Promise<void>((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      audioStream.destroy()
      reject(new Error('合成超时，请检查网络或稍后重试'))
    }, 60000)
    audioStream.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)))
    // 只有收到 turn.end（'end' 事件）才算成功；'close' 可能意味着中途断流
    audioStream.on('end', () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve()
    })
    audioStream.on('error', (error: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(error)
    })
    audioStream.on('close', () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(new Error('连接中断，音频可能不完整'))
    })
  })
  const buffer = Buffer.concat(chunks)
  if (buffer.length === 0) {
    throw new Error('未收到音频数据')
  }
  return buffer
}

// 服务端偶发断流，自动重试 2 次（换新的 WebSocket 连接）
async function synthesizeText(options: SynthOptions): Promise<Buffer> {
  let lastError: unknown
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await synthesizeOnce(options)
    } catch (error) {
      lastError = error
      console.warn(`[tts] attempt ${attempt} failed:`, error instanceof Error ? error.message : error)
      if (attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, 600 * attempt))
      }
    }
  }
  throw new Error(
    `合成失败（已重试 2 次）：${lastError instanceof Error ? lastError.message : String(lastError)}`
  )
}

interface SynthOptions {
  text: string
  voice: string
  rate: number
  pitch: number
  volume: number
}

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 980,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#f8f9fc',
      symbolColor: '#5f6368'
    },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.voice.studio')

  ipcMain.handle('tts:synthesize', async (_event, options: SynthOptions) => {
    const { text, voice, rate, pitch, volume } = options
    if (!text || !text.trim()) {
      throw new Error('文本内容不能为空')
    }
    console.log('[tts] synthesize:', { voice, rate, pitch, volume, length: text.length })
    const audioBuffer = await synthesizeText(options)
    console.log('[tts] done, bytes:', audioBuffer.length)
    return new Uint8Array(audioBuffer)
  })

  ipcMain.handle('tts:save', async (_event, data: Uint8Array, suggestedName: string) => {
    const result = await dialog.showSaveDialog({
      title: '保存语音文件',
      defaultPath: suggestedName,
      filters: [{ name: 'MP3 音频', extensions: ['mp3'] }]
    })
    if (result.canceled || !result.filePath) return { success: false, filePath: '' }
    try {
      await writeFile(result.filePath, Buffer.from(data))
      return { success: true, filePath: result.filePath }
    } catch (error) {
      console.error('[tts] save failed:', error)
      return { success: false, filePath: '', error: String(error) }
    }
  })

  // 选择文档文件
  ipcMain.handle('doc:pick', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择要朗读的文档',
      filters: [
        { name: '电子书与文档', extensions: ['txt', 'docx', 'epub', 'md', 'mobi', 'azw', 'azw3', 'prc'] },
        { name: '所有文件', extensions: ['*'] }
      ],
      properties: ['openFile']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  // 批量选择文档
  ipcMain.handle('doc:pick-many', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择要导入的文档（可多选）',
      filters: [
        { name: '电子书与文档', extensions: ['txt', 'docx', 'epub', 'md', 'mobi', 'azw', 'azw3', 'prc'] },
        { name: '所有文件', extensions: ['*'] }
      ],
      properties: ['openFile', 'multiSelections']
    })
    if (result.canceled) return []
    return result.filePaths
  })

  // 解析文档为句子数组
  ipcMain.handle('doc:parse', async (_event, filePath: string) => {
    console.log('[doc] parse:', filePath)
    return await parseDocument(filePath)
  })

  // 本地抽取式章节摘要（无需联网）
  ipcMain.handle('doc:summarize', async (_event, sentences: string[], maxPoints?: number) => {
    return summarizeChapter(sentences, maxPoints)
  })

  // 获取全部阅读进度
  ipcMain.handle('progress:list', async () => {
    return await readProgress()
  })

  // 保存某本书的阅读进度
  ipcMain.handle('progress:save', async (_event, entry: ReadingProgress) => {
    const items = await readProgress()
    const index = items.findIndex((item) => item.docId === entry.docId)
    const updated = { ...entry, updatedAt: Date.now() }
    if (index >= 0) {
      items[index] = updated
    } else {
      items.unshift(updated)
    }
    await writeProgress(items)
    return updated
  })

  ipcMain.handle('open-external', (_event, url: string) => {
    shell.openExternal(url)
  })

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
