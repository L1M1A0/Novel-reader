/**
 * 本地抽取式摘要（无需联网、无需 API Key）
 * 思路：从章节句子里按「词频(汉字 bigram) + 位置权重 + 长度权重」打分，
 * 选出最能代表本章的句子，再按原文顺序输出，并做相似度去重。
 */

export interface SummaryResult {
  points: string[]
  method: 'local-extractive'
}

/** 常见中文虚词 / 标点，统计词频时忽略，避免"的""了"之类噪声淹没关键词 */
const STOP = new Set([
  '的', '了', '和', '是', '在', '我', '有', '就', '不', '人', '都', '一', '上', '也', '很', '到',
  '说', '要', '去', '你', '会', '着', '没', '看', '好', '自', '己', '这', '那', '么', '之', '与',
  '其', '以', '于', '而', '或', '被', '把', '从', '中', '对', '下', '过', '来', '个', '们', '什么',
  '可以', '因为', '所以', '但是', '如果', '已经', '还是', '这个', '那个', '一个', '没有', '自己'
])

/** 把句子切成汉字 bigram（相邻两字），过滤停用词与非汉字 */
function toBigrams(text: string): string[] {
  const chars = Array.from(text).filter((ch) => /[\u4e00-\u9fa5]/.test(ch))
  const grams: string[] = []
  for (let i = 0; i < chars.length - 1; i++) {
    const g = chars[i] + chars[i + 1]
    if (!STOP.has(g) && !STOP.has(chars[i]) && !STOP.has(chars[i + 1])) grams.push(g)
  }
  return grams
}

/** 把 bigram 数组转成去重后的集合（用对象模拟 Set，兼容低 target 编译） */
function toSet(grams: string[]): Record<string, true> {
  const set: Record<string, true> = {}
  for (const g of grams) set[g] = true
  return set
}

function keys(set: Record<string, true>): string[] {
  return Object.keys(set)
}

/** 两句 bigram 集合的 Jaccard 相似度，用于去重 */
function similarity(a: Record<string, true>, b: Record<string, true>): number {
  const aKeys = keys(a)
  const bKeys = keys(b)
  if (aKeys.length === 0 || bKeys.length === 0) return 0
  let inter = 0
  for (const g of aKeys) if (b[g]) inter++
  return inter / (aKeys.length + bKeys.length - inter)
}

export function summarizeChapter(sentences: string[], maxPoints = 6): SummaryResult {
  // 清理：去空白行、去纯引号/标点、按长度过滤
  const clean = sentences
    .map((s) => s.trim())
    .filter((s) => s.length >= 6 && /[\u4e00-\u9fa5a-zA-Z0-9]/.test(s))

  if (clean.length === 0) {
    return { points: ['本章内容太短，暂无可总结的要点。'], method: 'local-extractive' }
  }

  const gramSets = clean.map((s) => toSet(toBigrams(s)))

  // 词频：一个 bigram 在多少句里出现过（文档频率）
  const freq: Record<string, number> = {}
  for (const gs of gramSets) {
    for (const g of keys(gs)) freq[g] = (freq[g] ?? 0) + 1
  }

  const total = clean.length
  const scored = clean.map((sentence, i) => {
    let score = 0
    const gs = keys(gramSets[i])
    for (const g of gs) score += freq[g] ?? 0
    // 长度归一化，避免长句单纯因为词多而占优
    score = score / Math.sqrt(gs.length || 1)

    // 位置权重：开头 15% 与结尾 15% 的句子更可能是总起 / 收束
    if (i < total * 0.15) score *= 1.25
    else if (i >= total * 0.85) score *= 1.18

    // 长度权重：过短(对话/语气词)降权，适中句子加分
    if (sentence.length < 12) score *= 0.6
    else if (sentence.length > 80) score *= 0.85
    else score *= 1.1

    return { index: i, score }
  })

  // 按分数降序挑选，相似度高的跳过，最后按原文顺序输出保证连贯
  const ranked = scored.sort((a, b) => b.score - a.score)
  const picked: number[] = []
  for (const { index } of ranked) {
    if (picked.length >= maxPoints) break
    const tooSimilar = picked.some((p) => similarity(gramSets[p], gramSets[index]) > 0.5)
    if (tooSimilar) continue
    picked.push(index)
  }
  if (picked.length === 0) picked.push(ranked[0].index)

  picked.sort((a, b) => a - b)
  return {
    points: picked.map((i) => clean[i]),
    method: 'local-extractive'
  }
}
