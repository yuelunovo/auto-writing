import { useEffect, useState } from 'react'
import { Check, X } from 'lucide-react'
import type { Lang, Suggestion } from '../types'

type TFunc = (key: string) => string

interface Props {
  t: TFunc
  lang: Lang
  onAccept: (id: string) => void
  onReject: (id: string) => void
}

export default function SuggestionPopover({ t, lang, onAccept, onReject }: Props) {
  const [s, setS] = useState<Suggestion | null>(null)
  const [pos, setPos] = useState({ x: 0, y: 0 })

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<Suggestion>).detail
      const original = e as CustomEvent & { sourceEvent?: MouseEvent }
      setS(detail)
      const mouse = original.sourceEvent
      const x = mouse?.clientX ?? window.innerWidth / 2
      const y = mouse?.clientY ?? window.innerHeight / 2
      setPos({
        x: Math.max(12, Math.min(x - 120, window.innerWidth - 302)),
        y: Math.max(12, Math.min(y + 22, window.innerHeight - 200)),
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
  return (
    <div className="aw-popover" style={{ left: pos.x, top: pos.y }}>
      <div className="aw-popover-head">
        <span className="aw-tag error">{t(`suggestion.${s.category}`)}</span>
        <span className={`aw-tag ${s.severity === 'high' ? 'error' : ''}`}>{t(`suggestion.severity.${s.severity}`)}</span>
        <span className="text-[10px] ml-auto" style={{ color: 'var(--fg-faint)' }}>
          {new Date(s.createdAt).toLocaleTimeString(lang === 'zh' ? 'zh-CN' : 'en-US', { hour: '2-digit', minute: '2-digit', hour12: false })}
        </span>
      </div>
      <p className="text-[12px] mb-2.5 leading-relaxed">{s.message}</p>
      <div className="rounded-lg p-2 mb-2.5" style={{ background: 'var(--bg-3)' }}>
        <div className="aw-popover-row">
          <span>{t('suggestion.original')}</span>
          <span className="flex-1 line-through" style={{ color: 'var(--error)' }}>{s.original || '␣'}</span>
        </div>
        <div className="aw-popover-row !mb-0">
          <span>{t('suggestion.fixed')}</span>
          <span className="flex-1" style={{ color: 'var(--success)' }}>{s.replacement || '␣'}</span>
        </div>
      </div>
      <div className="flex gap-2">
        <button type="button" className="aw-btn primary flex-1 !h-7" onClick={() => { onAccept(s.id); setS(null) }}>
          <Check size={13} /><span className="text-[11px]">{t('suggestion.accept')}</span>
        </button>
        <button type="button" className="aw-btn flex-1 !h-7" onClick={() => { onReject(s.id); setS(null) }}>
          <X size={13} /><span className="text-[11px]">{t('suggestion.reject')}</span>
        </button>
      </div>
    </div>
  )
}
