import { readFileSync } from 'fs'
import { extname, basename } from 'path'
import { createHash } from 'crypto'
import mammoth from 'mammoth'
import iconv from 'iconv-lite'

export interface Chapter {
  title: string
  startIndex: number // 该章第一句在 sentences 中的索引
  endIndex: number // 下一章起始索引（不含）
  paragraphIndex: number // 该章标题所在段落索引
}

export interface Paragraph {
  text: string
  heading: string | null // 非 null 表示本章从这里开始
  startIndex: number
  endIndex: number
}

export interface ParsedDocument {
  id: string
  title: string
  filePath: string
  format: string
  text: string
  sentences: string[]
  paragraphs: Paragraph[]
  chapters: Chapter[]
  charCount: number
}

interface RawChapter {
  title: string
  text: string
}

/** 按文件绝对路径生成稳定 id */
export function docId(filePath: string): string {
  return createHash('sha1').update(filePath).digest('hex').slice(0, 16)
}

/** 是否是可独立朗读的内容（含汉字/字母/数字），纯标点、纯引号不算 */
function hasSpeakable(text: string): boolean {
  return /[\u4e00-\u9fa5a-zA-Z0-9]/.test(text)
}

/** 按句末标点切分单行，标点保留在句尾；
 *  纯引号/标点等无意义片段并入相邻句子，避免合成出空音频 */
function splitLine(line: string): string[] {
  if (line.length <= 30 && !/[。！？!?；;]$/.test(line)) return [line]
  const parts = line.match(/[^。！？!?；;]+[。！？!?；;]+|[^。！？!?；;]+$/g)
  const raw = parts ? parts.map((p) => p.trim()).filter(Boolean) : [line]
  const merged: string[] = []
  for (const part of raw) {
    if (!hasSpeakable(part)) {
      // 无朗读内容（如单独一个 " ）：并入前一句，没有前一句则留待和后句合并
      if (merged.length) merged[merged.length - 1] += part
      else merged.push(part)
      continue
    }
    if (merged.length && !hasSpeakable(merged[merged.length - 1])) {
      // 前一句是无意义片段，先接上再合并
      merged[merged.length - 1] += part
    } else {
      merged.push(part)
    }
  }
  // 过滤掉最终仍无朗读内容的句子（如整行都是引号），但保留至少一个避免空章
  const speakable = merged.filter(hasSpeakable)
  return speakable.length ? speakable : (merged.length ? [merged.join('')] : [line])
}

/** 兼容旧调用：把整段文本切成句子 */
export function splitSentences(text: string): string[] {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap(splitLine)
}

const CHAPTER_RE =
  /^(第\s*[零〇一二三四五六七八九十百千万两0-9]+\s*[章节回卷篇部集].*|Chapter\s+\d+.*|Book\s+\d+.*|楔子|序章|序言|前言|自序|后记|尾声|终章|番外.*|附录.*|楔子.*)$/i

/** 判断一行是否是章节标题 */
function isChapterTitle(line: string): boolean {
  if (line.length > 40 || line.length < 2) return false
  if (/[。！？!?；;，,]$/.test(line)) return false
  if (CHAPTER_RE.test(line)) return true
  // 短行、无句末标点、基本由汉字数字组成 —— 视为小标题
  return (
    line.length <= 20 &&
    /^[\u4e00-\u9fa50-9\s·:：—\-—]+$/.test(line)
  )
}

/** 由原始章节构建段落 / 句子 / 章节索引 */
function buildStructure(rawChapters: RawChapter[]) {
  const sentences: string[] = []
  const paragraphs: Paragraph[] = []

  for (const raw of rawChapters) {
    const rawStartParagraph = paragraphs.length
    const lines = raw.text.replace(/\r\n/g, '\n').split('\n')
    let foundHeading = false

    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed) continue
      // 跳过纯装饰性分隔线（————、***、※※※ 等），既不朗读也不作为章节
      if (/^[\s\-—－=＝*＊※·•～~_＿]+$/.test(trimmed)) continue
      // 跳过无任何朗读内容的行（如“……”独行），避免合成空音频
      if (!hasSpeakable(trimmed)) continue
      const heading = isChapterTitle(trimmed) ? trimmed : null
      if (heading) foundHeading = true
      const start = sentences.length
      sentences.push(...splitLine(trimmed))
      paragraphs.push({
        text: trimmed,
        heading,
        startIndex: start,
        endIndex: sentences.length
      })
    }

    // EPUB 一个文件就是一章：若文件内没有识别到标题，用文件名/提取的 h 标签作为本章标题
    if (!foundHeading && raw.title && paragraphs.length > rawStartParagraph) {
      // 若首行就是普通正文，仍把它作为章节起点，但显示文字保持原样
      if (paragraphs[rawStartParagraph].heading === null) {
        paragraphs[rawStartParagraph].heading = raw.title
      }
    }
  }

  const headingParagraphs = paragraphs
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.heading !== null)

  let chapters: Chapter[]
  if (headingParagraphs.length === 0) {
    chapters = [
      { title: '全文', startIndex: 0, endIndex: sentences.length, paragraphIndex: 0 }
    ]
    if (paragraphs.length > 0) paragraphs[0].heading = '全文'
  } else {
    chapters = headingParagraphs.map(({ p, i }, idx) => ({
      title: p.heading as string,
      startIndex: p.startIndex,
      endIndex:
        idx + 1 < headingParagraphs.length
          ? headingParagraphs[idx + 1].p.startIndex
          : sentences.length,
      paragraphIndex: i
    }))
  }

  return { sentences, paragraphs, chapters }
}

async function parseTxt(filePath: string): Promise<RawChapter[]> {
  const buf = readFileSync(filePath)
  const utf8 = buf.toString('utf8')
  let text = utf8
  if (utf8.includes('\uFFFD')) {
    try {
      text = iconv.decode(buf, 'gbk')
    } catch {
      text = utf8
    }
  }
  return [{ title: '', text }]
}

async function parseDocx(filePath: string): Promise<RawChapter[]> {
  const result = await mammoth.extractRawText({ path: filePath })
  return [{ title: '', text: result.value }]
}

function htmlToText(html: string): string {
  return html
    .replace(/<head[\s\S]*?<\/head>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<\/(p|h[1-6]|div|li|br)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function extractHtmlTitle(html: string, fileName: string): string {
  const match = html.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i)
  if (match) {
    const title = htmlToText(match[1]).replace(/\s+/g, ' ').trim()
    if (title && title.length <= 40) return title
  }
  const base = fileName.replace(/^.*\//, '').replace(/\.(xhtml|html|htm)$/i, '')
  const num = base.match(/(\d+)/)
  if (/chapter|chap/i.test(base) && num) return `第 ${num[1]} 章`
  return base.replace(/[-_]/g, ' ').trim()
}

async function parseEpub(filePath: string): Promise<RawChapter[]> {
  const JSZip = require('jszip') as new () => {
    loadAsync: (data: Buffer) => Promise<{
      files: Record<string, { async: (type: string) => Promise<string> }>
    }>
  }
  const zip = new JSZip()
  const archive = await zip.loadAsync(readFileSync(filePath))
  const htmlFiles = Object.keys(archive.files)
    .filter((name) => /\.(xhtml|html|htm)$/i.test(name))
    // 跳过导航/目录/封面页，它们不是正文，会把目录项误当成章节
    .filter((name) => !/(nav|toc|contents?|cover|titlepage|index)\.(xhtml|html|htm)$/i.test(name))
    .sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }))

  if (htmlFiles.length === 0) {
    throw new Error('EPUB 中没有找到可朗读的章节文件')
  }

  const chapters: RawChapter[] = []
  for (const name of htmlFiles) {
    try {
      const raw = await archive.files[name].async('string')
      const plain = htmlToText(raw)
      if (plain) {
        chapters.push({ title: extractHtmlTitle(raw, name), text: plain })
      }
    } catch (error) {
      console.warn('[epub] chapter skipped:', name, error)
    }
  }
  return chapters
}

async function parseMobi(_filePath: string): Promise<RawChapter[]> {
  throw new Error(
    '暂不支持 MOBI/AZW 格式。请先用 Calibre 将其转换为 TXT 或 EPUB 后导入（Calibre 免费且支持批量转换）。'
  )
}

export async function parseDocument(filePath: string): Promise<ParsedDocument> {
  const ext = extname(filePath).toLowerCase()
  let rawChapters: RawChapter[]

  switch (ext) {
    case '.txt':
    case '.md':
      rawChapters = await parseTxt(filePath)
      break
    case '.docx':
      rawChapters = await parseDocx(filePath)
      break
    case '.epub':
      rawChapters = await parseEpub(filePath)
      break
    case '.mobi':
    case '.azw':
    case '.azw3':
    case '.prc':
      rawChapters = await parseMobi(filePath)
      break
    default:
      throw new Error(`不支持的格式：${ext || '未知'}（支持 txt/docx/epub/md）`)
  }

  const { sentences, paragraphs, chapters } = buildStructure(rawChapters)
  const cleanText = rawChapters.map((c) => c.text).join('\n\n').replace(/\u0000/g, '').trim()
  if (!cleanText) {
    throw new Error('文档内容为空或无法提取文本')
  }
  if (sentences.length === 0) {
    throw new Error('文档中没有可朗读的句子')
  }

  return {
    id: docId(filePath),
    title: basename(filePath, ext),
    filePath,
    format: ext.slice(1).toUpperCase(),
    text: cleanText,
    sentences,
    paragraphs,
    chapters,
    charCount: cleanText.length
  }
}
