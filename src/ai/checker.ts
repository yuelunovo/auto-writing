import type { CheckCategory, Severity, Settings } from '../types'
import { callLLM, isConfigured } from './client'
import { offlineCheck, type RawIssue } from './offlineChecker'
import { CHECK_CATEGORIES } from '../store/defaults'

const VALID_CATS = new Set<string>(CHECK_CATEGORIES)
const VALID_SEV = new Set<string>(['low', 'medium', 'high'])

function extractJSON(raw: string): unknown {
  let s = raw.trim()
  const fence = s.match(/^```(?:json)?\s*([\s\S]*?)```$/i)
  if (fence) s = fence[1].trim()
  const first = s.indexOf('{')
  const last = s.lastIndexOf('}')
  if (first >= 0 && last > first) s = s.slice(first, last + 1)
  try { return JSON.parse(s) } catch { return null }
}

function sanitizeIssues(parsed: unknown, text: string, settings: Settings): RawIssue[] {
  if (!parsed || typeof parsed !== 'object') return []
  const arr = (parsed as Record<string, unknown>).issues
  if (!Array.isArray(arr)) return []
  const out: RawIssue[] = []
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue
    const o = item as Record<string, unknown>
    const aiStart = Number(o.start)
    const aiEnd = Number(o.end)
    const aiOriginal = typeof o.original === 'string' ? o.original : ''
    // AI 常把 replacement 写成带引号的原文，或把原文前后的上下文一起带进来，这里先清洗。
    const stripWrap = (s: string) => s.trim().replace(/^["'"'"'「」『』`]+|["'"'"'「」『』`]+$/g, '').trim()
    const replacement = typeof o.replacement === 'string' ? stripWrap(o.replacement) : ''
    // 详细理由：清洗后供气泡展示
    const reason = typeof o.reason === 'string' && o.reason.trim()
      ? o.reason.trim().slice(0, 600) : undefined
    const rawAlternatives = Array.isArray(o.alternatives) ? o.alternatives : []

    /**
     * AI 在含 Markdown 标记（#、**、`、换行）的文本里很容易把 start/end 算偏，
     * 若直接用该索引截取原文，标记就会落到错误位置。
     * 策略：以 AI 返回的 original 原文为准在文本中重新定位；索引只作为「就近」参考。
     */
    let start = -1
    let end = -1
    let original = ''
    // 定位候选：(原文, 该原文在 text 中的实际长度)
    // 编辑器里 Markdown 已渲染为纯文本，AI 却常把 ## / ** / ` 等标记也写进 original，
    // 因此额外尝试剥离 Markdown 标记后再定位。
    const stripMd = (s: string) => s
      .replace(/^#{1,6}\s+/, '')
      .replace(/\*\*|__|`/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .trim()
    const locate = (needle: string) => {
      if (!needle) return -1
      const first = text.indexOf(needle)
      if (first < 0) return -1
      if (text.indexOf(needle, first + 1) < 0) return first
      if (!Number.isFinite(aiStart)) return first
      let best = first
      let bestDist = Infinity
      let from = 0
      while (true) {
        const idx = text.indexOf(needle, from)
        if (idx < 0) break
        const dist = Math.abs(idx - aiStart)
        if (dist < bestDist) { bestDist = dist; best = idx }
        from = idx + 1
      }
      return best
    }
    if (aiOriginal) {
      let found = locate(aiOriginal)
      let needle = aiOriginal
      if (found < 0) {
        // 原文含 Markdown 标记 —— 剥离后再找
        const cleaned = stripMd(aiOriginal)
        if (cleaned && cleaned !== aiOriginal) {
          found = locate(cleaned)
          needle = cleaned
        }
      }
      if (found >= 0) {
        start = found
        end = found + needle.length
        original = needle // 用实际匹配到的文本，保证替换落点正确
      }
    }
    // 回退：AI 没给可用的原文片段时，才使用其索引，并做一致性校验
    if (start < 0) {
      if (!Number.isFinite(aiStart) || !Number.isFinite(aiEnd)) continue
      start = Math.max(0, Math.floor(aiStart))
      end = Math.min(text.length, Math.ceil(aiEnd))
      original = text.slice(start, end)
      if (!original || (aiOriginal && aiOriginal !== original)) continue
    }
    if (end <= start || end > text.length) continue
    const category: CheckCategory = VALID_CATS.has(String(o.category))
      ? (o.category as CheckCategory) : 'wording'
    const severity: Severity = VALID_SEV.has(String(o.severity))
      ? (o.severity as Severity) : 'medium'
    if (!settings.check.categories[category]) continue
    const rank = { low: 0, medium: 1, high: 2 }
    if (rank[severity] < rank[settings.check.severityThreshold]) continue
    if (!replacement || replacement === original) continue
    // 坏建议过滤：把原文原样加上引号（""非常非常""）或把上下文带进来（"会以" + 原文）都丢弃
    if (replacement === stripWrap(original) || replacement === stripWrap(aiOriginal)) continue
    // 原文出现在建议末尾却不在开头 → 典型的"原文 + 前文上下文"污染（如 的→输入的、红色标记→会以红色标记）
    if (replacement.endsWith(original) && !replacement.startsWith(original)) continue
    if (original.length >= 2 && replacement.includes(original) && replacement !== original) continue
    // 受保护区域（代码/公式被 mask 成空格）不检查
    if (settings.check.skipCodeBlocks || settings.check.skipMath) {
      const seg = text.slice(start, end)
      if (seg.trim() === '') continue
    }
    // 备选改写：必须能直接替换原文才保留，避免"原文 + 上下文"污染
    const alternatives: string[] = []
    for (const candidate of rawAlternatives) {
      if (typeof candidate !== 'string') continue
      const alt = stripWrap(candidate)
      if (!alt || alt === original || alt === replacement || alt.length > 200) continue
      if (alt.endsWith(original) && !alt.startsWith(original)) continue
      if (original.length >= 2 && alt.includes(original)) continue
      if (alternatives.includes(alt)) continue
      alternatives.push(alt)
      if (alternatives.length >= 3) break
    }
    out.push({
      start, end, original, replacement, category, severity, reason, alternatives,
      message: typeof o.message === 'string' && o.message.trim()
        ? o.message.trim().slice(0, 200)
        : (settings.appearance.language === 'zh' ? 'AI 建议修改此处' : 'AI suggests a change here'),
    })
  }
  // 交叠去重
  out.sort((a, b) => a.start - b.start || b.end - a.end)
  const kept: RawIssue[] = []
  for (const i of out) {
    if (kept.some((k) => i.start < k.end && k.start < i.end)) continue
    kept.push(i)
  }
  return kept.slice(0, settings.check.maxIssuesPerCheck)
}

export interface CheckResult {
  issues: RawIssue[]
  source: 'local' | 'ai'
  error?: string
}

export async function checkText(
  text: string,
  settings: Settings,
  signal?: AbortSignal,
  /** 与 text 等长、已把代码/公式区域置空格的掩码；传入后 AI 不会看到这些区域 */
  maskText?: string,
): Promise<CheckResult> {
  const { ai, check } = settings
  // 若开启了跳过代码/公式，优先把掩码发给 AI，避免模型改写数学公式或代码示例
  const checkInput = maskText && maskText.length === text.length ? maskText : text
  if (ai.mode === 'custom' && isConfigured(ai)) {
    try {
      let prompt = ai.checkSystemPrompt
      const strict = check.strictness === 'strict'
        ? '只报告真实问题，但尽可能覆盖所有可改进之处。'
        : check.strictness === 'lenient'
          ? '只报告非常明显、确定无疑的错误，宁缺毋滥。'
          : '平衡准确度与覆盖度，只报告真实存在的问题。'
      prompt += `\n\n严格程度：${strict}`
      prompt += `\n启用维度：${Object.entries(check.categories).filter(([, v]) => v).map(([k]) => k).join(', ')}`
      const reply = await callLLM(ai, [
        { role: 'system', content: prompt },
        { role: 'user', content: checkInput },
      ], { signal, jsonMode: true, temperature: 0.1, maxTokens: Math.max(400, check.maxIssuesPerCheck * 120) })
      const parsed = extractJSON(reply)
      if (!parsed) return { issues: [], source: 'ai', error: '无法解析模型返回的 JSON' }
      return { issues: sanitizeIssues(parsed, checkInput, settings), source: 'ai' }
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e
      return {
        issues: offlineCheck(maskText && maskText.length === text.length ? maskText : text, check, settings.appearance.language),
        source: 'local',
        error: (e as Error).message,
      }
    }
  }
  return { issues: offlineCheck(text, check, settings.appearance.language), source: 'local' }
}
