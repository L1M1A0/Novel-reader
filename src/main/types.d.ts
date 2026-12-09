declare module 'mammoth' {
  export function extractRawText(options: { path: string }): Promise<{ value: string }>
}

declare module 'iconv-lite' {
  export function decode(buffer: Buffer, encoding: string): string
}
