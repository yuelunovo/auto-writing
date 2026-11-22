import { useEffect, useRef, useState } from 'react'
import {
  Bot, Check, Copy, MessageSquare, Send, Sparkles, Trash2, UserRound, WandSparkles, X,
} from 'lucide-react'
import type { ChatMessage, Lang, Settings } from '../types'

type TFunc = (key: string) => string

interface Props {
  messages: ChatMessage[]
  settings: Settings
  lang: Lang
  t: TFunc
  busy: boolean
  onSend: (text: string) => void
  onInsert: (msg: ChatMessage) => void
  onClear: () => void
  onClose: () => void
}

function inlineParts(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = []
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g
  let last = 0
  let m: RegExpExecArray | null
  let i = 0
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index))
    const tok = m[0]
    if (tok.startsWith('**')) parts.push(<strong key={i++}>{tok.slice(2, -2)}</strong>)
    else if (tok.startsWith('`')) parts.push(<code key={i++} className="px-1 rounded font-mono text-[.9em]" style={{ background: 'var(--bg-3)' }}>{tok.slice(1, -1)}</code>)
    else parts.push(<em key={i++}>{tok.slice(1, -1)}</em>)
    last = m.index + tok.length
  }
  if (last < text.length) parts.push(text.slice(last))
  return parts
}

function ChatText({ content }: { content: string }) {
  const blocks = content.split(/```/g)
  return (
    <div className="text-[13px] leading-[1.75] break-words">
      {blocks.map((block, idx) => {
        if (idx % 2 === 1) {
          const lines = block.replace(/^\w+\n/, '').trimEnd()
          return (
            <pre key={idx} className="my-2 p-2.5 rounded-lg overflow-x-auto text-[11.5px] leading-relaxed"
              style={{ background: 'var(--bg-3)', border: '1px solid var(--border)' }}>
              <code>{lines}</code>
            </pre>
          )
        }
        return block.split('\n').map((line, li) => (
          <p key={`${idx}-${li}`} className={line.trim() === '' ? 'h-2' : ''}>{inlineParts(line)}</p>
        ))
      })}
    </div>
  )
}

export default function ChatSidebar({ messages, settings, lang, t, busy, onSend, onInsert, onClear, onClose }: Props) {
  const [input, setInput] = useState('')
  const [copied, setCopied] = useState<string | null>(null)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages])

  const send = () => {
    const text = input.trim()
    if (!text || busy) return
    onSend(text)
    setInput('')
  }

  const quickActions = [
    { key: 'chat.quick.polish', prompt: lang === 'zh' ? '请润色全文，保持原意和风格，直接给出润色后的完整文本。' : 'Polish the entire document. Keep the meaning and voice. Return the full polished text.' },
    { key: 'chat.quick.continue', prompt: lang === 'zh' ? '请从当前结尾自然续写 300 字左右。' : 'Continue writing naturally from the current ending (~200 words).' },
    { key: 'chat.quick.shorten', prompt: lang === 'zh' ? '请缩写全文，保留核心观点。' : 'Shorten the document while keeping the key points.' },
    { key: 'chat.quick.translate', prompt: lang === 'zh' ? '请把全文翻译成英文。' : 'Translate the entire document into Chinese.' },
    { key: 'chat.quick.outline', prompt: lang === 'zh' ? '请根据全文生成一份结构化提纲。' : 'Generate a structured outline for this document.' },
    { key: 'chat.quick.advice', prompt: lang === 'zh' ? '请给出具体的修改建议，逐条列出问题与改法。' : 'Give concrete, itemized revision advice.' },
  ]

  return (
    <aside className="h-full flex flex-col flex-none border-l" style={{ width: 348, borderColor: 'var(--border)', background: 'var(--bg-1)' }}>
      <div className="flex items-center gap-2 px-3 h-11 border-b flex-none" style={{ borderColor: 'var(--border)' }}>
        <Bot size={16} style={{ color: 'var(--accent)' }} />
        <span className="text-xs font-semibold flex-1">{t('chat.title')}</span>
        <span className="text-[10px] px-1.5 py-0.5 rounded"
          style={{ color: settings.ai.mode === 'local' ? 'var(--warning)' : 'var(--success)', background: 'var(--bg-3)' }}>
          {settings.ai.mode === 'local' ? 'Offline' : settings.ai.model}
        </span>
        <button type="button" className="aw-btn aw-btn--sm" onClick={onClear} title={t('chat.clear')}><Trash2 size={13} /></button>
        <button type="button" className="aw-btn aw-btn--sm lg:hidden" onClick={onClose} title={t('common.close')}><X size={14} /></button>
      </div>

      <div className="aw-scroll flex-1 px-3 py-4 space-y-4">
        {messages.length === 0 && (
          <div className="rounded-xl p-4 border" style={{ borderColor: 'var(--border-soft)', background: 'var(--bg-2)' }}>
            <div className="flex items-center gap-2 mb-2">
              <Sparkles size={15} style={{ color: 'var(--accent)' }} />
              <span className="text-xs font-semibold">{t('chat.title')}</span>
            </div>
            <p className="text-[12px] leading-relaxed" style={{ color: 'var(--fg-muted)' }}>{t('chat.welcome')}</p>
            {settings.ai.mode === 'local' && (
              <p className="text-[11px] leading-relaxed mt-2" style={{ color: 'var(--warning)' }}>{t('chat.offline')}</p>
            )}
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className="flex gap-2.5">
            <div className="w-6 h-6 rounded-lg flex items-center justify-center flex-none mt-0.5"
              style={{ background: m.role === 'user' ? 'var(--bg-3)' : 'var(--accent-soft)', color: m.role === 'user' ? 'var(--fg-muted)' : 'var(--accent)' }}>
              {m.role === 'user' ? <UserRound size={13} /> : <Bot size={13} />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-[10.5px] font-semibold" style={{ color: 'var(--fg-faint)' }}>
                  {m.role === 'user' ? (lang === 'zh' ? '我' : 'You') : 'AI'}
                </span>
                <span className="text-[10px]" style={{ color: 'var(--fg-faint)' }}>
                  {new Date(m.createdAt).toLocaleTimeString(lang === 'zh' ? 'zh-CN' : 'en-US', { hour: '2-digit', minute: '2-digit', hour12: false })}
                </span>
              </div>
              <div className={`rounded-xl px-3 py-2.5 border ${m.error ? '!border-red-500/50' : ''}`}
                style={{ background: m.role === 'user' ? 'var(--bg-3)' : 'var(--bg-2)', borderColor: 'var(--border-soft)' }}>
                {m.pending && !m.content
                  ? <span className="text-xs animate-pulse" style={{ color: 'var(--fg-faint)' }}>{t('chat.thinking')}</span>
                  : <ChatText content={m.content} />}
                {m.pending && m.content && <span className="inline-block w-1.5 h-3 ml-0.5 animate-pulse bg-current" />}
              </div>
              {m.role === 'assistant' && !m.pending && m.content && (
                <div className="flex gap-1 mt-1.5">
                  <button type="button" className="aw-btn aw-btn--sm" onClick={() => onInsert(m)}>
                    <WandSparkles size={11} /><span className="text-[10.5px]">{t('chat.insert')}</span>
                  </button>
                  <button type="button" className="aw-btn aw-btn--sm" onClick={() => {
                    navigator.clipboard?.writeText(m.content)
                    setCopied(m.id)
                    setTimeout(() => setCopied(null), 1400)
                  }}>
                    {copied === m.id ? <Check size={11} /> : <Copy size={11} />}
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>

      {settings.chat.showQuickActions && (
        <div className="px-3 pb-2 flex flex-wrap gap-1.5 flex-none border-t pt-2.5" style={{ borderColor: 'var(--border-soft)' }}>
          {quickActions.map((a) => (
            <button key={a.key} type="button" className="aw-btn aw-btn--sm !h-6 !px-2"
              style={{ border: '1px solid var(--border)', borderRadius: 999 }}
              disabled={busy} onClick={() => onSend(a.prompt)}>
              <Sparkles size={10} /><span className="text-[10.5px]">{t(a.key)}</span>
            </button>
          ))}
        </div>
      )}

      <div className="p-3 pt-2 border-t flex-none" style={{ borderColor: 'var(--border)' }}>
        <div className="relative">
          <textarea
            data-aw-chat-input
            className="aw-textarea !pr-10 !min-h-[66px] !text-xs"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              const sendNow = settings.chat.sendWithEnter
                ? e.key === 'Enter' && !e.shiftKey
                : e.key === 'Enter' && (e.ctrlKey || e.metaKey)
              if (sendNow) { e.preventDefault(); send() }
            }}
            placeholder={t('chat.placeholder')}
          />
          <button type="button" onClick={send} disabled={busy || !input.trim()}
            className="absolute right-2 bottom-2 w-7 h-7 rounded-lg flex items-center justify-center disabled:opacity-40"
            style={{ background: 'var(--accent)', color: '#fff' }} title={t('chat.send')}>
            {busy ? <span className="w-3 h-3 border-2 border-white/40 border-t-white rounded-full animate-spin" /> : <Send size={13} />}
          </button>
        </div>
        <p className="text-[10px] mt-1.5 flex items-center gap-1" style={{ color: 'var(--fg-faint)' }}>
          <MessageSquare size={10} />
          {settings.chat.sendWithEnter ? 'Enter' : 'Ctrl+Enter'} · {t('chat.send')}
          {settings.chat.includeDocContext && ` · ${t('chat.context')}`}
        </p>
      </div>
    </aside>
  )
}
