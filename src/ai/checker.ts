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
    let start = Number(o.start)
    let end = Number(o.end)
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue
    start = Math.max(0, Math.floor(start))
    end = Math.min(text.length, Math.ceil(end))
    if (end <= start) continue
    const original = text.slice(start, end)
    const replacement = typeof o.replacement === 'string' ? o.replacement : ''
    const category: CheckCategory = VALID_CATS.has(String(o.category))
      ? (o.category as CheckCategory) : 'wording'
    const severity: Severity = VALID_SEV.has(String(o.severity))
      ? (o.severity as Severity) : 'medium'
    if (!settings.check.categories[category]) continue
    const rank = { low: 0, medium: 1, high: 2 }
    if (rank[severity] < rank[settings.check.severityThreshold]) continue
    if (replacement === original) continue
    out.push({
      start, end, original, replacement, category, severity,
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
): Promise<CheckResult> {
  const { ai, check } = settings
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
        { role: 'user', content: text },
      ], { signal, jsonMode: true, temperature: 0.1, maxTokens: Math.max(400, check.maxIssuesPerCheck * 120) })
      const parsed = extractJSON(reply)
      if (!parsed) return { issues: [], source: 'ai', error: '无法解析模型返回的 JSON' }
      return { issues: sanitizeIssues(parsed, text, settings), source: 'ai' }
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e
      return {
        issues: offlineCheck(text, check, settings.appearance.language),
        source: 'local',
        error: (e as Error).message,
      }
    }
  }
  return { issues: offlineCheck(text, check, settings.appearance.language), source: 'local' }
}
