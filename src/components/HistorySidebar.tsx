import { useMemo, useState } from 'react'
import {
  BookmarkPlus, Clock, Files, History, Pencil, RotateCcw, Search, Trash2, X,
} from 'lucide-react'
import type { Document, Lang, Settings, Version } from '../types'

type TFunc = (key: string, vars?: Record<string, string | number>) => string

interface Props {
  documents: Document[]
  versions: Version[]
  activeDocId: string | null
  activeTab: 'versions' | 'documents'
  lang: Lang
  settings: Settings
  t: TFunc
  onTab: (tab: 'versions' | 'documents') => void
  onRestore: (v: Version) => void
  onDeleteVersion: (v: Version) => void
  onNewDoc: () => void
  onSelectDoc: (id: string) => void
  onRenameDoc: (doc: Document) => void
  onDeleteDoc: (doc: Document) => void
  onSaveVersion: () => void
  onClose: () => void
}

function timeLabel(ts: number, lang: Lang, t: TFunc): string {
  const d = new Date(ts)
  const now = new Date()
  const hhmm = d.toLocaleTimeString(lang === 'zh' ? 'zh-CN' : 'en-US', { hour: '2-digit', minute: '2-digit', hour12: false })
  if (d.toDateString() === now.toDateString()) return `${t('side.today')} ${hhmm}`
  const y = new Date(now.getTime() - 86400000)
  if (d.toDateString() === y.toDateString()) return `${t('side.yesterday')} ${hhmm}`
  return d.toLocaleDateString(lang === 'zh' ? 'zh-CN' : 'en-US', { month: 'short', day: 'numeric' }) + ' ' + hhmm
}

export default function HistorySidebar({
  documents, versions, activeDocId, activeTab, lang, settings, t,
  onTab, onRestore, onDeleteVersion, onNewDoc, onSelectDoc, onRenameDoc, onDeleteDoc, onSaveVersion, onClose,
}: Props) {
  const [query, setQuery] = useState('')
  const list = useMemo(() => {
    const mine = versions.filter((v) => v.docId === activeDocId)
      .sort((a, b) => b.createdAt - a.createdAt)
    return mine.filter((v) => v.title.toLowerCase().includes(query.toLowerCase()))
  }, [versions, activeDocId, query])

  const docs = useMemo(() => documents
    .filter((d) => d.title.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => b.updatedAt - a.updatedAt), [documents, query])

  return (
    <aside className="h-full flex flex-col flex-none border-r" style={{ width: 258, borderColor: 'var(--border)', background: 'var(--bg-1)' }}>
      <div className="flex items-center gap-1 px-3 h-11 border-b flex-none" style={{ borderColor: 'var(--border)' }}>
        <button type="button" className={`aw-btn flex-1 ${activeTab === 'versions' ? 'active' : ''}`}
          onClick={() => onTab('versions')}>
          <History size={15} /><span className="text-xs">{t('side.versions')}</span>
        </button>
        <button type="button" className={`aw-btn flex-1 ${activeTab === 'documents' ? 'active' : ''}`}
          onClick={() => onTab('documents')}>
          <Files size={15} /><span className="text-xs">{t('side.documents')}</span>
        </button>
        <button type="button" className="aw-btn aw-btn--sm lg:hidden" onClick={onClose} title={t('common.close')}>
          <X size={14} />
        </button>
      </div>

      <div className="px-3 py-2.5 border-b flex-none" style={{ borderColor: 'var(--border-soft)' }}>
        {activeTab === 'versions' ? (
          <button type="button" className="aw-btn w-full primary" onClick={onSaveVersion}>
            <BookmarkPlus size={15} /><span className="text-xs">{t('toolbar.saveVersion')}</span>
          </button>
        ) : (
          <button type="button" className="aw-btn w-full primary" onClick={onNewDoc}>
            <Files size={15} /><span className="text-xs">{t('toolbar.newDoc')}</span>
          </button>
        )}
      </div>

      <div className="px-3 py-2 flex-none">
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--fg-faint)' }} />
          <input className="aw-input !pl-8 !py-1.5 !text-xs" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder={t('side.searchDocs')} />
        </div>
      </div>

      <div className="aw-scroll flex-1 px-2 pb-3">
        {activeTab === 'versions' ? (
          list.length === 0 ? (
            <div className="px-3 py-10 text-center">
              <Clock size={26} className="mx-auto mb-3 opacity-30" />
              <p className="text-xs" style={{ color: 'var(--fg-muted)' }}>{t('side.noVersions')}</p>
              <p className="text-[11px] mt-2 leading-relaxed" style={{ color: 'var(--fg-faint)' }}>{t('side.noVersionsHint')}</p>
            </div>
          ) : list.map((v) => (
            <div key={v.id} className="group rounded-lg px-2.5 py-2.5 mb-1 border transition-colors"
              style={{ borderColor: 'transparent', background: 'transparent' }}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-hover)' }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}>
              <div className="flex items-center gap-1.5 mb-1">
                <span className={`aw-tag ${v.reason === 'manual' ? '' : 'success'}`}>
                  {v.reason === 'manual' ? t('side.manual') : t('side.auto')}
                </span>
                <span className="text-[10.5px]" style={{ color: 'var(--fg-faint)' }}>{timeLabel(v.createdAt, lang, t)}</span>
              </div>
              <p className="text-xs truncate font-medium mb-0.5">{v.title}</p>
              {settings.history.showDiffPreview && (
                <p className="text-[10.5px]" style={{ color: 'var(--fg-faint)' }}>{v.wordCount} {t('side.chars')}</p>
              )}
              <div className="flex gap-1 mt-2 opacity-0 group-hover:opacity-100 transition-opacity">
                <button type="button" className="aw-btn aw-btn--sm" onClick={() => onRestore(v)}>
                  <RotateCcw size={12} /><span className="text-[11px]">{t('side.restore')}</span>
                </button>
                <button type="button" className="aw-btn aw-btn--sm danger" onClick={() => onDeleteVersion(v)} title={t('side.delete')}>
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          ))
        ) : docs.length === 0 ? (
          <div className="px-3 py-10 text-center text-xs" style={{ color: 'var(--fg-faint)' }}>—</div>
        ) : docs.map((d) => (
          <div key={d.id}
            className={`group rounded-lg px-2.5 py-2.5 mb-1 cursor-pointer border ${d.id === activeDocId ? 'active-doc' : ''}`}
            style={{
              borderColor: d.id === activeDocId ? 'var(--accent)' : 'transparent',
              background: d.id === activeDocId ? 'var(--accent-soft)' : 'transparent',
            }}
            onClick={() => onSelectDoc(d.id)}>
            <div className="flex items-center gap-2">
              <Files size={14} className="flex-none" style={{ color: d.id === activeDocId ? 'var(--accent)' : 'var(--fg-faint)' }} />
              <span className="text-xs font-medium truncate flex-1">{d.title}</span>
              <div className="flex gap-0.5 opacity-0 group-hover:opacity-100">
                <button type="button" className="aw-btn aw-btn--sm" onClick={(e) => { e.stopPropagation(); onRenameDoc(d) }} title={t('side.rename')}>
                  <Pencil size={11} />
                </button>
                <button type="button" className="aw-btn aw-btn--sm danger" onClick={(e) => { e.stopPropagation(); onDeleteDoc(d) }} title={t('side.deleteDoc')}>
                  <Trash2 size={11} />
                </button>
              </div>
            </div>
            <p className="text-[10.5px] mt-1 pl-[22px]" style={{ color: 'var(--fg-faint)' }}>
              {d.wordCount} {t('side.chars')} · {timeLabel(d.updatedAt, lang, t)}
            </p>
          </div>
        ))}
      </div>
      <div className="px-3 py-2 border-t text-[10px] flex items-center gap-1.5 flex-none"
        style={{ borderColor: 'var(--border-soft)', color: 'var(--fg-faint)' }}>
        <Clock size={11} />
        {settings.history.autoSnapshot
          ? `${t('set.history.autoSnapshot')} · ${settings.history.snapshotIntervalMin}${t('common.minutes')}`
          : t('common.off')}
      </div>
    </aside>
  )
}
