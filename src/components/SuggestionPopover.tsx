import { useEffect, useState } from 'react'
import { Check, X } from 'lucide-react'
import type { Lang, Suggestion } from '../types'

type TFunc = (key: string) => string

interface Props {
  t: TFunc
  lang: Lang
  /** text 省略时用建议自带的 replacement */
  onAccept: (id: string, text?: string) => void
  onReject: (id: string) => void
}

export default function SuggestionPopover({ t, lang, onAccept, onReject }: Props) {
  const [s, setS] = useState<Suggestion | null>(null)
  const [pos, setPos] = useState({ x: 0, y: 0 })
  const [picked, setPicked] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)

  // 每次点开一条建议时重置选中项与展开状态
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<Suggestion>).detail
      const original = e as CustomEvent & { sourceEvent?: MouseEvent }
      setS(detail)
      setPicked(null)
      setExpanded(false)
      const mouse = original.sourceEvent
      const x = mouse?.clientX ?? window.innerWidth / 2
      const y = mouse?.clientY ?? window.innerHeight / 2
      const width = 340
      const height = detail?.alternatives?.length ? 420 : 300
      setPos({
        x: Math.max(12, Math.min(x - 120, window.innerWidth - width - 12)),
        y: Math.max(12, Math.min(y + 22, window.innerHeight - height - 12)),
      })
    }
    window.addEventListener('aw:suggestion-click', handler)
    return () => window.removeEventListener('aw:suggestion-click', handler)
  }, [])

  useEffect(() => {
    if (!s) return
    const close = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (target.closest('.aw-popover') || target.closest('[data-suggestion-id]')) return
      setS(null)
    }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setS(null) }
    setTimeout(() => {
      document.addEventListener('mousedown', close)
      document.addEventListener('keydown', esc)
    }, 0)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [s])

  if (!s) return null
  const options = [s.replacement, ...(s.alternatives ?? [])].filter(Boolean)
  const choice = picked ?? s.replacement
  const hasReason = !!s.reason && s.reason.trim() !== s.message.trim()
  const detail = s.reason || s.message

  return (
    <div className="aw-popover" data-aw-suggestion-popover style={{ left: pos.x, top: pos.y }}>
      <div className="aw-popover-head">
        <span className="aw-tag error">{t(`suggestion.${s.category}`)}</span>
        <span className={`aw-tag ${s.severity === 'high' ? 'error' : ''}`}>{t(`suggestion.severity.${s.severity}`)}</span>
        <span className="text-[10px] ml-auto" style={{ color: 'var(--fg-faint)' }}>
          {new Date(s.createdAt).toLocaleTimeString(lang === 'zh' ? 'zh-CN' : 'en-US', { hour: '2-digit', minute: '2-digit', hour12: false })}
        </span>
      </div>

      <p className="text-[12px] mb-1.5 leading-relaxed" style={{ color: 'var(--fg)' }}>{s.message}</p>

      {hasReason && (
        <div className="mb-2.5" data-aw-suggestion-reason>
          <button type="button" className="aw-reason-toggle" onClick={() => setExpanded((v) => !v)}>
            {expanded ? t('suggestion.reason.hide') : t('suggestion.reason.show')}
          </button>
          {expanded && (
            <p className="aw-reason-detail mt-1" data-aw-suggestion-reason-text>{detail}</p>
          )}
        </div>
      )}

      <div className="rounded-lg p-2 mb-2.5" style={{ background: 'var(--bg-3)' }}>
        <div className="aw-popover-row">
          <span>{t('suggestion.original')}</span>
          <span className="flex-1 line-through" style={{ color: 'var(--error)' }}>{s.original || '␣'}</span>
        </div>
      </div>

      <div className="mb-2.5" data-aw-suggestion-options>
        <div className="text-[10.5px] mb-1.5" style={{ color: 'var(--fg-faint)' }}>
          {options.length > 1 ? t('suggestion.optionsMany') : t('suggestion.optionsOne')}
        </div>
        <div className="flex flex-col gap-1.5">
          {options.map((opt, i) => (
            <button
              key={opt}
              type="button"
              data-aw-suggestion-option={opt}
              className={`aw-option ${choice === opt ? 'selected' : ''}`}
              onClick={() => setPicked(opt)}
            >
              <span className="aw-option-radio" aria-hidden>{choice === opt ? '●' : '○'}</span>
              <span className="flex-1" style={{ color: opt === choice ? 'var(--success)' : 'var(--fg)' }}>{opt}</span>
              {i === 0 && <span className="aw-option-badge">{t('suggestion.recommended')}</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          className="aw-btn primary flex-1 !h-7"
          data-aw-suggestion-apply
          onClick={() => { onAccept(s.id, choice); setS(null) }}
        >
          <Check size={13} /><span className="text-[11px]">{t('suggestion.applyChosen')}</span>
        </button>
        <button type="button" className="aw-btn flex-1 !h-7" onClick={() => { onReject(s.id); setS(null) }}>
          <X size={13} /><span className="text-[11px]">{t('suggestion.reject')}</span>
        </button>
      </div>
    </div>
  )
}
