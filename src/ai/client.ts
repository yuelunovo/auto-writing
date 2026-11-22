import type { AISettings, Settings } from '../types'

export interface ChatMsg {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface LLMOptions {
  signal?: AbortSignal
  onChunk?: (chunk: string) => void
  jsonMode?: boolean
  temperature?: number
  maxTokens?: number
}

function normalizeUrl(base: string): string {
  return base.trim().replace(/\/+$/, '')
}

export function isConfigured(ai: AISettings): boolean {
  return ai.mode === 'custom' && !!normalizeUrl(ai.baseUrl) && !!ai.model.trim()
}

export class AIError extends Error {
  constructor(message: string, public code?: string) {
    super(message)
    this.name = 'AIError'
  }
}

/** 调用 OpenAI 兼容的 chat/completions 接口 */
export async function callLLM(
  ai: AISettings,
  messages: ChatMsg[],
  options: LLMOptions = {},
): Promise<string> {
  if (!isConfigured(ai)) {
    throw new AIError('AI provider is not configured', 'NOT_CONFIGURED')
  }

  const url = `${normalizeUrl(ai.baseUrl)}/chat/completions`
  const useStream = !!options.onChunk && ai.streamResponses
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), Math.max(5, ai.timeoutSec) * 1000)
  if (options.signal) options.signal.addEventListener('abort', () => controller.abort(), { once: true })

  const body: Record<string, unknown> = {
    model: ai.model.trim(),
    messages,
    temperature: options.temperature ?? ai.temperature,
    top_p: ai.topP,
    max_tokens: options.maxTokens ?? ai.maxTokens,
    stream: useStream,
  }
  if (options.jsonMode) {
    body.response_format = { type: 'json_object' }
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ai.apiKey || 'empty'}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    })

    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw new AIError(`HTTP ${res.status}: ${detail.slice(0, 300)}`, `HTTP_${res.status}`)
    }

    if (!useStream || !res.body) {
      const data = await res.json()
      const content = data?.choices?.[0]?.message?.content
      if (typeof content !== 'string') throw new AIError('Empty response from model', 'EMPTY')
      return content
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder('utf-8')
    let buffer = ''
    let full = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed.startsWith('data:')) continue
        const payload = trimmed.slice(5).trim()
        if (payload === '[DONE]') continue
        try {
          const parsed = JSON.parse(payload)
          const delta = parsed?.choices?.[0]?.delta?.content
          if (typeof delta === 'string' && delta.length) {
            full += delta
            options.onChunk?.(delta)
          }
        } catch {
          // ignore partial SSE frames
        }
      }
    }
    if (!full) throw new AIError('Empty streamed response', 'EMPTY_STREAM')
    return full
  } finally {
    clearTimeout(timeout)
  }
}

export async function testConnection(settings: Settings): Promise<{ ok: boolean; message: string }> {
  const { ai } = settings
  if (ai.mode === 'local') {
    return { ok: true, message: '内置离线检查器已就绪（无需连接）' }
  }
  if (!isConfigured(ai)) {
    return { ok: false, message: '请先填写接口地址和模型名称' }
  }
  try {
    const reply = await callLLM(ai, [
      { role: 'user', content: '仅回复两个字：正常' },
    ], { temperature: 0, maxTokens: 32, onChunk: undefined })
    return { ok: true, message: `连接成功：${reply.trim().slice(0, 60)}` }
  } catch (e) {
    return { ok: false, message: (e as Error).message }
  }
}
