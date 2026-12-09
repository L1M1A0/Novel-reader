export interface Voice {
  id: string
  name: string
  desc: string
  tag?: string
  tagType?: 'sweet' | 'warm' | 'cool' | 'child'
}

export interface SynthOptions {
  text: string
  voice: string
  rate: number
  pitch: number
  volume: number
}

export interface Chapter {
  title: string
  startIndex: number
  endIndex: number
  paragraphIndex: number
}

export interface Paragraph {
  text: string
  heading: string | null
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

export interface ReadingProgress {
  docId: string
  filePath: string
  title: string
  sentenceIndex: number
  percent: number
  updatedAt: number
}

declare global {
  interface Window {
    api: {
      synthesize: (options: SynthOptions) => Promise<Uint8Array>
      saveAudio: (
        data: Uint8Array,
        suggestedName: string
      ) => Promise<{ success: boolean; filePath: string; error?: string }>
      pickDocument: () => Promise<string | null>
      pickDocuments: () => Promise<string[]>
      parseDocument: (filePath: string) => Promise<ParsedDocument>
      summarizeChapter: (sentences: string[], maxPoints?: number) => Promise<{
        points: string[]
        method: 'local-extractive'
      }>
      listProgress: () => Promise<ReadingProgress[]>
      saveProgress: (entry: Omit<ReadingProgress, 'updatedAt'>) => Promise<ReadingProgress>
      openExternal: (url: string) => Promise<void>
      getFilePath: (file: File) => string
    }
  }
}
