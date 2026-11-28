import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bot, Check, ChevronRight, Download, Keyboard, Palette, RefreshCw, RotateCcw, Search,
  Settings2, SlidersHorizontal, Sparkles, Upload, Wifi, X,
} from 'lucide-react'
import type {
  CheckCategory, Lang, OTAProgress, OTACheckResult, Settings, ShortcutSettings, Theme,
} from '../types'
import { AI_PROVIDERS, CHECK_CATEGORIES, defaultSettings } from '../store/defaults'
import { testConnection } from '../ai/client'
import type { SyncStatus } from '../sync/useSync'

type TFunc = (key: string) => string

interface Props {
  settings: Settings
  lang: Lang
  t: TFunc
  onPatch: (patch: Partial<Settings>) => void
  onReset: () => void
  onClose: () => void
  onExport: () => void
  onImport: (json: string) => void
  syncStatus?: SyncStatus
  onSyncNow?: () => Promise<boolean>
  onTestSync?: () => Promise<{ ok: boolean; error?: string }>
}

type Category = 'general' | 'ai' | 'check' | 'shortcuts' | 'appearance' | 'editor' | 'history' | 'chat' | 'sync' | 'update' | 'advanced'

const CATS: { id: Category; icon: React.ComponentType<{ size?: number }> }[] = [
  { id: 'general', icon: Settings2 },
  { id: 'ai', icon: Bot },
  { id: 'check', icon: Sparkles },
  { id: 'shortcuts', icon: Keyboard },
  { id: 'appearance', icon: Palette },
  { id: 'editor', icon: SlidersHorizontal },
  { id: 'history', icon: RotateCcw },
  { id: 'chat', icon: Bot },
  { id: 'sync', icon: ChevronRight },
  { id: 'update', icon: Download },
  { id: 'advanced', icon: Settings2 },
]

type UpdateStatus = 'idle' | 'checking' | 'available' | 'none' | 'error' | 'downloading' | 'downloaded' | 'installing'
interface UpdateState {
  status: UpdateStatus
  result?: OTACheckResult
  file?: { path: string; size: number; name: string }
  progress?: OTAProgress
  error?: string
}

function Row({ label, hint, children, wide }: { label: string; hint?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`py-3 border-b flex flex-col gap-2 sm:gap-4 ${wide ? '' : 'sm:flex-row sm:items-center'}`}
      style={{ borderColor: 'var(--border-soft)' }}>
      <div className={wide ? '' : 'sm:flex-1 sm:min-w-0'}>
        <div className="text-[13px] font-medium">{label}</div>
        {hint && <div className="aw-hint">{hint}</div>}
      </div>
      <div className={wide ? 'w-full' : 'w-full sm:w-[280px] sm:flex-none'}>{children}</div>
    </div>
  )
}

function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return <button type="button" className="aw-switch" data-on={value} onClick={() => onChange(!value)} aria-pressed={value} />
}

function Num({ value, onChange, min = 0, max = 10000, step = 1 }: {
  value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number
}) {
  return <input type="number" className="aw-input" value={value} min={min} max={max} step={step}
    onChange={(e) => onChange(Math.min(max, Math.max(min, Number(e.target.value) || 0)))} />
}

function Select<T extends string>({ value, options, onChange }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void
}) {
  return <select className="aw-select" value={value} onChange={(e) => onChange(e.target.value as T)}>
    {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
  </select>
}

function keyFromEvent(e: React.KeyboardEvent): string | null {
  if (['Escape', 'Tab', 'Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return null
  if (e.key === 'Backspace' || e.key === 'Delete') return ''
  const parts: string[] = []
  if (e.ctrlKey) parts.push('Ctrl')
  if (e.altKey) parts.push('Alt')
  if (e.shiftKey) parts.push('Shift')
  if (e.metaKey) parts.push('Meta')
  if (/^F\d{1,2}$/.test(e.key)) parts.push(e.key)
  else if (e.key === ' ') parts.push('Space')
  else parts.push(e.key.length === 1 ? e.key.toUpperCase() : e.key)
  return parts.join('+')
}

function ShortcutField({ value, onChange, conflict }: { value: string; onChange: (v: string) => void; conflict: boolean }) {
  const [editing, setEditing] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const start = () => { setEditing(true); setTimeout(() => inputRef.current?.focus(), 0) }
  return (
    <div>
      {editing ? (
        <input
          ref={inputRef}
          className="aw-input text-center font-mono text-xs"
          value=""
          readOnly
          placeholder="按下快捷键…"
          onKeyDown={(e) => {
            e.preventDefault()
            const k = keyFromEvent(e)
            if (k === null) return
            onChange(k)
            if (k) setEditing(false)
          }}
          onBlur={() => setEditing(false)}
        />
      ) : (
        <button type="button" className="aw-input text-center font-mono text-xs" onClick={start}
          style={{ borderColor: conflict ? 'var(--error)' : undefined }}>
          {value || '—'}
        </button>
      )}
      {conflict && <span className="text-[10px] block mt-1" style={{ color: 'var(--error)' }}>冲突</span>}
    </div>
  )
}

export default function SettingsModal({ settings, lang, t, onPatch, onReset, onClose, onExport, onImport, syncStatus, onSyncNow, onTestSync }: Props) {
  const [syncMsg, setSyncMsg] = useState('')
  const [cat, setCat] = useState<Category>('general')
  const [query, setQuery] = useState('')
  const [testing, setTesting] = useState(false)
  const [testMsg, setTestMsg] = useState('')
  const [updateState, setUpdateState] = useState<UpdateState>({ status: 'idle' })
  const [desktopVersion, setDesktopVersion] = useState('')

  const isDesktop = typeof window !== 'undefined' && !!window.awDesktop?.isElectron
  useEffect(() => {
    if (!isDesktop) return
    window.awDesktop?.version().then(setDesktopVersion).catch(() => setDesktopVersion(''))
  }, [isDesktop])

  const patchAI = (p: Partial<Settings['ai']>) => onPatch({ ai: { ...settings.ai, ...p } })
  const patchCheck = (p: Partial<Settings['check']>) => onPatch({ check: { ...settings.check, ...p } })
  const patchShort = (p: Partial<ShortcutSettings>) => onPatch({ shortcuts: { ...settings.shortcuts, ...p } })
  const patchApp = (p: Partial<Settings['appearance']>) => onPatch({ appearance: { ...settings.appearance, ...p } })
  const patchEd = (p: Partial<Settings['editor']>) => onPatch({ editor: { ...settings.editor, ...p } })
  const patchHist = (p: Partial<Settings['history']>) => onPatch({ history: { ...settings.history, ...p } })
  const patchChat = (p: Partial<Settings['chat']>) => onPatch({ chat: { ...settings.chat, ...p } })
  const patchSync = (p: Partial<Settings['sync']>) => onPatch({ sync: { ...settings.sync, ...p } })
  const patchAdv = (p: Partial<Settings['advanced']>) => onPatch({ advanced: { ...settings.advanced, ...p } })
  const patchUpdate = (p: Partial<Settings['update']>) => onPatch({ update: { ...settings.update, ...p } })

  const filteredCats = useMemo(() => {
    if (!query.trim()) return CATS.map((c) => c.id)
    const q = query.toLowerCase()
    return CATS.filter((c) => t(`settings.category.${c.id}`).toLowerCase().includes(q)).map((c) => c.id)
  }, [query, t])

  const conflictOf = (key: keyof ShortcutSettings): boolean => {
    const value = settings.shortcuts[key]
    if (!value) return false
    return (Object.keys(settings.shortcuts) as (keyof ShortcutSettings)[])
      .some((k) => k !== key && settings.shortcuts[k] === value)
  }

  const doTest = async () => {
    setTesting(true); setTestMsg('')
    const result = await testConnection(settings)
    setTestMsg(result.message)
    setTesting(false)
  }

  const doUpdateCheck = async () => {
    const api = window.awDesktop?.ota
    if (!api) return
    setUpdateState({ status: 'checking' })
    const r = await api.check()
    if (!r.ok) setUpdateState({ status: 'error', error: r.error })
    else if (r.available) setUpdateState({ status: 'available', result: r })
    else setUpdateState({ status: 'none', result: r })
  }

  const doUpdateDownload = async () => {
    const api = window.awDesktop?.ota
    const result = updateState.result
    if (!api || !result) return
    setUpdateState((s) => ({ ...s, status: 'downloading', progress: { received: 0, total: 0, percent: 0 } }))
    const off = api.onProgress((progress) => {
      setUpdateState((s) => (s.status === 'downloading' ? { ...s, progress } : s))
    })
    try {
      const res = await api.download(result)
      off()
      if (!res.ok || !res.file) setUpdateState((s) => ({ ...s, status: 'error', error: res.error }))
      else setUpdateState((s) => ({ ...s, status: 'downloaded', file: res.file }))
    } catch (e) {
      off()
      setUpdateState((s) => ({ ...s, status: 'error', error: (e as Error).message }))
    }
  }

  const doUpdateInstall = async () => {
    const api = window.awDesktop?.ota
    if (!api || !updateState.file) return
    setUpdateState((s) => ({ ...s, status: 'installing' }))
    const res = await api.install(updateState.file)
    if (!res.ok) setUpdateState((s) => ({ ...s, status: 'error', error: res.error }))
  }

  const openReleasePage = () => {
    const url = updateState.result?.pageUrl || 'https://github.com/yuelunovo/auto-writing/releases'
    if (window.awDesktop?.openExternal) window.awDesktop.openExternal(url)
    else window.open(url, '_blank', 'noopener,noreferrer')
  }

  const updateStatusText = () => {
    const s = updateState
    const mb = (n?: number) => `${((n || 0) / 1048576).toFixed(1)} MB`
    switch (s.status) {
      case 'idle': return ''
      case 'checking': return t('set.update.checking')
      case 'available': return `${t('set.update.available')} ${s.result?.version || ''}`
      case 'none': return `${t('set.update.none')} · ${s.result?.current || ''}${s.result?.reason === 'no-release' ? ` · ${t('set.update.noRelease')}` : ''}`
      case 'error': return `${t('set.update.error')}: ${s.error || ''}`
      case 'downloading': return `${t('set.update.downloading')} ${s.progress?.percent || 0}% · ${mb(s.progress?.received)} / ${mb(s.progress?.total)}`
      case 'downloaded': return `${t('set.update.downloaded')}: ${s.file?.name || ''}`
      case 'installing': return t('set.update.installing')
    }
  }

  const shortcutRows: { key: keyof ShortcutSettings; label: string }[] = [
    { key: 'acceptCurrent', label: 'set.shortcut.acceptCurrent' },
    { key: 'rejectCurrent', label: 'set.shortcut.rejectCurrent' },
    { key: 'acceptAll', label: 'set.shortcut.acceptAll' },
    { key: 'rejectAll', label: 'set.shortcut.rejectAll' },
    { key: 'toggleLeft', label: 'set.shortcut.toggleLeft' },
    { key: 'toggleRight', label: 'set.shortcut.toggleRight' },
    { key: 'saveVersion', label: 'set.shortcut.saveVersion' },
    { key: 'focusChat', label: 'set.shortcut.focusChat' },
    { key: 'runCheck', label: 'set.shortcut.runCheck' },
  ]

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-8"
      style={{ background: 'rgba(4,7,14,.68)', backdropFilter: 'blur(5px)' }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="w-full max-w-[980px] h-full max-h-[760px] rounded-2xl border flex flex-col overflow-hidden"
        style={{ background: 'var(--bg-1)', borderColor: 'var(--border)', boxShadow: 'var(--shadow)' }}>
        <div className="flex items-center gap-3 px-5 h-14 border-b flex-none" style={{ borderColor: 'var(--border)' }}>
          <Settings2 size={18} style={{ color: 'var(--accent)' }} />
          <h2 className="text-sm font-semibold">{t('settings.title')}</h2>
          <div className="relative ml-auto w-28 sm:w-52">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--fg-faint)' }} />
            <input className="aw-input !pl-8 !py-1.5 !text-xs" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('settings.search')} />
          </div>
          <button type="button" className="aw-btn" title={t('settings.reset')}
            onClick={() => { if (window.confirm(t('settings.resetConfirm'))) { onReset(); setTestMsg('') } }}>
            <RotateCcw size={14} /><span className="text-xs hidden sm:inline">{t('settings.reset')}</span>
          </button>
          <button type="button" className="aw-btn" title={t('settings.close')} aria-label={t('settings.close')} onClick={onClose}><X size={17} /></button>
        </div>

        <div className="flex flex-1 min-h-0 flex-col sm:flex-row">
          <nav className="w-full sm:w-[190px] flex-none border-b sm:border-b-0 sm:border-r overflow-x-auto sm:overflow-y-auto p-2 flex sm:block gap-1"
            style={{ borderColor: 'var(--border)' }}>
            {filteredCats.map((id) => {
              const Icon = CATS.find((c) => c.id === id)!.icon
              return (
                <button key={id} type="button" className={`aw-btn flex-none sm:w-full justify-start mb-0.5 ${cat === id ? 'active' : ''}`}
                  onClick={() => setCat(id)} title={t(`settings.category.${id}`)}>
                  <Icon size={14} /><span className="text-[12px] whitespace-nowrap">{t(`settings.category.${id}`)}</span>
                </button>
              )
            })}
            {filteredCats.length === 0 && <p className="text-[11px] p-3" style={{ color: 'var(--fg-faint)' }}>—</p>}
          </nav>

          <div className="aw-scroll flex-1 px-4 sm:px-6 py-5 min-w-0">
            <h3 className="text-base font-semibold mb-1">{t(`settings.category.${cat}`)}</h3>

            {cat === 'general' && <>
              <Row label={t('set.language')} hint={t('set.languageDesc')}>
                <Select value={settings.appearance.language} onChange={(v: Lang) => patchApp({ language: v })}
                  options={[{ value: 'zh', label: '简体中文' }, { value: 'en', label: 'English' }]} />
              </Row>
              <Row label={t('set.theme')} hint={t('set.themeDesc')}>
                <Select value={settings.appearance.theme} onChange={(v: Theme) => patchApp({ theme: v })}
                  options={[
                    { value: 'dark', label: t('set.theme.dark') },
                    { value: 'light', label: t('set.theme.light') },
                    { value: 'system', label: t('set.theme.system') },
                  ]} />
              </Row>
              <Row label={t('set.editor.autoSave')}>
                <Num value={settings.editor.autoSaveSec} onChange={(v) => patchEd({ autoSaveSec: v })} min={1} max={300} />
              </Row>
              <Row label={t('set.editor.defaultMode')}>
                <Select value={settings.editor.defaultMode} onChange={(v) => patchEd({ defaultMode: v })}
                  options={[
                    { value: 'wysiwyg', label: t('set.editor.defaultMode.wysiwyg') },
                    { value: 'source', label: t('set.editor.defaultMode.source') },
                  ]} />
              </Row>
            </>}

            {cat === 'ai' && <>
              <Row label={t('set.ai.mode')} hint={t('set.ai.modeDesc')}>
                <Select value={settings.ai.mode} onChange={(v: 'local' | 'custom') => patchAI({ mode: v })}
                  options={[{ value: 'local', label: t('set.ai.mode.local') }, { value: 'custom', label: t('set.ai.mode.custom') }]} />
              </Row>
              {settings.ai.mode === 'custom' && <>
                <Row label={t('set.ai.provider')}>
                  <Select value={settings.ai.providerId} onChange={(v) => {
                    const p = AI_PROVIDERS.find((x) => x.id === v)
                    patchAI({ providerId: v, baseUrl: p?.baseUrl || '', model: p?.defaultModel || '' })
                  }} options={AI_PROVIDERS.map((p) => ({ value: p.id, label: p.name }))} />
                </Row>
                <Row label={t('set.ai.baseUrl')}>
                  <input className="aw-input" value={settings.ai.baseUrl} onChange={(e) => patchAI({ baseUrl: e.target.value })} placeholder="https://api.example.com/v1" />
                </Row>
                <Row label={t('set.ai.apiKey')}>
                  <input type="password" className="aw-input" value={settings.ai.apiKey} onChange={(e) => patchAI({ apiKey: e.target.value })} placeholder="sk-..." />
                </Row>
                <Row label={t('set.ai.model')}>
                  <input className="aw-input" value={settings.ai.model} onChange={(e) => patchAI({ model: e.target.value })} placeholder="gpt-4o-mini" />
                </Row>
                <Row label={t('set.ai.temperature')}>
                  <div className="flex items-center gap-3">
                    <input type="range" className="flex-1 accent-[var(--accent)]" min={0} max={2} step={0.1} value={settings.ai.temperature}
                      onChange={(e) => patchAI({ temperature: Number(e.target.value) })} />
                    <span className="text-xs w-8 text-right font-mono">{settings.ai.temperature.toFixed(1)}</span>
                  </div>
                </Row>
                <Row label={t('set.ai.topP')}>
                  <div className="flex items-center gap-3">
                    <input type="range" className="flex-1 accent-[var(--accent)]" min={0} max={1} step={0.05} value={settings.ai.topP}
                      onChange={(e) => patchAI({ topP: Number(e.target.value) })} />
                    <span className="text-xs w-8 text-right font-mono">{settings.ai.topP.toFixed(2)}</span>
                  </div>
                </Row>
                <Row label={t('set.ai.maxTokens')}><Num value={settings.ai.maxTokens} onChange={(v) => patchAI({ maxTokens: v })} min={100} max={32000} step={100} /></Row>
                <Row label={t('set.ai.timeout')}><Num value={settings.ai.timeoutSec} onChange={(v) => patchAI({ timeoutSec: v })} min={5} max={180} /></Row>
                <Row label={t('set.ai.stream')}><Toggle value={settings.ai.streamResponses} onChange={(v) => patchAI({ streamResponses: v })} /></Row>
                <Row label={t('set.ai.retry')}><Num value={settings.ai.retryOnError} onChange={(v) => patchAI({ retryOnError: v })} min={0} max={5} /></Row>
                <Row label={t('set.ai.test')}>
                  <div className="flex gap-2">
                    <button type="button" className="aw-btn primary" onClick={doTest} disabled={testing}>
                      {testing ? t('set.ai.testing') : t('set.ai.test')}
                    </button>
                  </div>
                  {testMsg && <p className="aw-hint" style={{ color: testMsg.startsWith('连接成功') || testMsg.startsWith('内置') ? 'var(--success)' : 'var(--error)' }}>{testMsg}</p>}
                </Row>
              </>}
              <Row label={t('set.ai.checkPrompt')} wide>
                <textarea className="aw-textarea !min-h-[190px] font-mono !text-[11px]" value={settings.ai.checkSystemPrompt}
                  onChange={(e) => patchAI({ checkSystemPrompt: e.target.value })} />
              </Row>
              <Row label={t('set.ai.chatPrompt')} wide>
                <textarea className="aw-textarea !min-h-[110px] font-mono !text-[11px]" value={settings.ai.chatSystemPrompt}
                  onChange={(e) => patchAI({ chatSystemPrompt: e.target.value })} />
              </Row>
            </>}

            {cat === 'check' && <>
              <Row label={t('set.check.enabled')} hint={t('set.check.enabledDesc')}><Toggle value={settings.check.enabled} onChange={(v) => patchCheck({ enabled: v })} /></Row>
              <Row label={t('set.check.interval')} hint={t('set.check.intervalDesc')}>
                <div className="flex items-center gap-3">
                  <input type="range" className="flex-1 accent-[var(--accent)]" min={2} max={120} value={settings.check.intervalSec}
                    onChange={(e) => patchCheck({ intervalSec: Number(e.target.value) })} />
                  <span className="text-xs w-12 text-right font-mono">{settings.check.intervalSec}s</span>
                </div>
              </Row>
              <Row label={t('set.check.scope')} hint={t('set.check.scopeDesc')}>
                <Select value={settings.check.scope} onChange={(v: 'delta' | 'full') => patchCheck({ scope: v })}
                  options={[{ value: 'delta', label: t('set.check.scope.delta') }, { value: 'full', label: t('set.check.scope.full') }]} />
              </Row>
              <Row label={t('set.check.minChars')} hint={t('set.check.minCharsDesc')}><Num value={settings.check.minChars} onChange={(v) => patchCheck({ minChars: v })} min={1} max={200} /></Row>
              <Row label={t('set.check.maxIssues')} hint={t('set.check.maxIssuesDesc')}><Num value={settings.check.maxIssuesPerCheck} onChange={(v) => patchCheck({ maxIssuesPerCheck: v })} min={1} max={80} /></Row>
              <Row label={t('set.check.strictness')} hint={t('set.check.strictnessDesc')}>
                <Select value={settings.check.strictness} onChange={(v: 'lenient' | 'normal' | 'strict') => patchCheck({ strictness: v })}
                  options={[
                    { value: 'lenient', label: t('set.check.strictness.lenient') },
                    { value: 'normal', label: t('set.check.strictness.normal') },
                    { value: 'strict', label: t('set.check.strictness.strict') },
                  ]} />
              </Row>
              <Row label={t('set.check.severity')} hint={t('set.check.severityDesc')}>
                <Select value={settings.check.severityThreshold} onChange={(v: 'low' | 'medium' | 'high') => patchCheck({ severityThreshold: v })}
                  options={[
                    { value: 'low', label: t('suggestion.severity.low') },
                    { value: 'medium', label: t('suggestion.severity.medium') },
                    { value: 'high', label: t('suggestion.severity.high') },
                  ]} />
              </Row>
              <div className="py-3 border-b" style={{ borderColor: 'var(--border-soft)' }}>
                <div className="text-[13px] font-medium mb-2.5">{t('set.check.categories')}</div>
                <p className="aw-hint mb-3">{t('set.check.categoriesDesc')}</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {CHECK_CATEGORIES.map((c: CheckCategory) => (
                    <button key={c} type="button" className="flex items-center justify-between px-2.5 py-2 rounded-lg border text-xs"
                      style={{ borderColor: 'var(--border)', background: settings.check.categories[c] ? 'var(--accent-soft)' : 'var(--bg-2)' }}
                      onClick={() => patchCheck({ categories: { ...settings.check.categories, [c]: !settings.check.categories[c] } })}>
                      <span>{t(`suggestion.${c}`)}</span>
                      {settings.check.categories[c] && <Check size={13} style={{ color: 'var(--accent)' }} />}
                    </button>
                  ))}
                </div>
              </div>
              <Row label={t('set.check.autoPause')} hint={t('set.check.autoPauseDesc')}><Toggle value={settings.check.autoCheckOnPause} onChange={(v) => patchCheck({ autoCheckOnPause: v })} /></Row>
              <Row label={t('set.check.pauseMs')} hint={t('set.check.pauseMsDesc')}><Num value={settings.check.pauseWhileTypingMs} onChange={(v) => patchCheck({ pauseWhileTypingMs: v })} min={200} max={10000} step={100} /></Row>
              <Row label={t('set.check.skipCode')} hint={t('set.check.skipCodeDesc')}><Toggle value={settings.check.skipCodeBlocks} onChange={(v) => patchCheck({ skipCodeBlocks: v })} /></Row>
              <Row label={t('set.check.skipMath')} hint={t('set.check.skipMathDesc')}><Toggle value={settings.check.skipMath} onChange={(v) => patchCheck({ skipMath: v })} /></Row>
              <Row label={t('set.check.cooldown')} hint={t('set.check.cooldownDesc')}><Num value={settings.check.cooldownSec} onChange={(v) => patchCheck({ cooldownSec: v })} min={0} max={60} /></Row>
              <Row label={t('set.check.keepHistory')} hint={t('set.check.keepHistoryDesc')}><Toggle value={settings.check.keepResolvedHistory} onChange={(v) => patchCheck({ keepResolvedHistory: v })} /></Row>
            </>}

            {cat === 'shortcuts' && <>
              <p className="aw-hint mb-3">{t('set.shortcut.hint')}</p>
              {shortcutRows.map((s) => (
                <Row key={s.key} label={t(s.label)}>
                  <ShortcutField value={settings.shortcuts[s.key]} conflict={conflictOf(s.key)}
                    onChange={(v) => patchShort({ [s.key]: v } as Partial<ShortcutSettings>)} />
                </Row>
              ))}
            </>}

            {cat === 'appearance' && <>
              <Row label={t('set.fontFamily')}>
                <Select value={settings.appearance.fontFamily} onChange={(v: 'sans' | 'serif' | 'mono') => patchApp({ fontFamily: v })}
                  options={[{ value: 'sans', label: 'Sans' }, { value: 'serif', label: 'Serif' }, { value: 'mono', label: 'Mono' }]} />
              </Row>
              <Row label={t('set.fontSize')}>
                <div className="flex items-center gap-3">
                  <input type="range" className="flex-1 accent-[var(--accent)]" min={12} max={26} value={settings.appearance.fontSize}
                    onChange={(e) => patchApp({ fontSize: Number(e.target.value) })} />
                  <span className="text-xs w-8 text-right font-mono">{settings.appearance.fontSize}</span>
                </div>
              </Row>
              <Row label={t('set.lineHeight')}>
                <div className="flex items-center gap-3">
                  <input type="range" className="flex-1 accent-[var(--accent)]" min={1.2} max={2.4} step={0.05} value={settings.appearance.lineHeight}
                    onChange={(e) => patchApp({ lineHeight: Number(e.target.value) })} />
                  <span className="text-xs w-8 text-right font-mono">{settings.appearance.lineHeight.toFixed(2)}</span>
                </div>
              </Row>
              <Row label={t('set.editorWidth')}>
                <Select value={settings.appearance.editorWidth} onChange={(v) => patchApp({ editorWidth: v })}
                  options={(['narrow', 'normal', 'wide', 'full'] as const).map((v) => ({ value: v, label: t(`set.editorWidth.${v}`) }))} />
              </Row>
              <Row label={t('set.accentColor')}>
                <div className="flex gap-2">
                  {([
                    { id: 'indigo', color: '#6c7dff' }, { id: 'violet', color: '#a78bfa' },
                    { id: 'emerald', color: '#34d399' }, { id: 'rose', color: '#fb7185' },
                    { id: 'amber', color: '#fbbf24' },
                  ] as const).map((c) => (
                    <button key={c.id} type="button" title={c.id} onClick={() => patchApp({ accentColor: c.id })}
                      className="w-6 h-6 rounded-full border-2 transition-transform hover:scale-110"
                      style={{ background: c.color, borderColor: settings.appearance.accentColor === c.id ? 'var(--fg)' : 'transparent' }} />
                  ))}
                </div>
              </Row>
              <Row label={t('set.showToolbarLabels')}><Toggle value={settings.appearance.showToolbarLabels} onChange={(v) => patchApp({ showToolbarLabels: v })} /></Row>
              <Row label={t('set.compactToolbar')}><Toggle value={settings.appearance.compactToolbar} onChange={(v) => patchApp({ compactToolbar: v })} /></Row>
              <Row label={t('set.paperTexture')}><Toggle value={settings.appearance.paperTexture} onChange={(v) => patchApp({ paperTexture: v })} /></Row>
              <Row label={t('set.focusMode')}><Toggle value={settings.appearance.focusMode} onChange={(v) => patchApp({ focusMode: v })} /></Row>
            </>}

            {cat === 'editor' && <>
              <Row label={t('set.editor.spellcheck')}><Toggle value={settings.editor.spellcheck} onChange={(v) => patchEd({ spellcheck: v })} /></Row>
              <Row label={t('set.editor.autoPair')}><Toggle value={settings.editor.autoPairMarkdown} onChange={(v) => patchEd({ autoPairMarkdown: v })} /></Row>
              <Row label={t('set.editor.showWordCount')}><Toggle value={settings.editor.showWordCount} onChange={(v) => patchEd({ showWordCount: v })} /></Row>
              <Row label={t('set.editor.showLineNumbers')}><Toggle value={settings.editor.showLineNumbers} onChange={(v) => patchEd({ showLineNumbers: v })} /></Row>
              <Row label={t('set.editor.tabSize')}><Num value={settings.editor.tabSize} onChange={(v) => patchEd({ tabSize: v })} min={1} max={8} /></Row>
              <Row label={t('set.editor.smartQuotes')}><Toggle value={settings.editor.smartQuotes} onChange={(v) => patchEd({ smartQuotes: v })} /></Row>
              <Row label={t('set.editor.livePreview')}><Toggle value={settings.editor.livePreview} onChange={(v) => patchEd({ livePreview: v })} /></Row>
              <Row label={t('set.editor.math')}><Toggle value={settings.editor.mathEnabled} onChange={(v) => patchEd({ mathEnabled: v })} /></Row>
              <Row label={t('set.editor.table')}><Toggle value={settings.editor.tableEnabled} onChange={(v) => patchEd({ tableEnabled: v })} /></Row>
              <Row label={t('set.editor.taskList')}><Toggle value={settings.editor.taskListEnabled} onChange={(v) => patchEd({ taskListEnabled: v })} /></Row>
              <Row label={t('set.editor.highlight')}><Toggle value={settings.editor.highlightEnabled} onChange={(v) => patchEd({ highlightEnabled: v })} /></Row>
            </>}

            {cat === 'history' && <>
              <Row label={t('set.history.autoSnapshot')}><Toggle value={settings.history.autoSnapshot} onChange={(v) => patchHist({ autoSnapshot: v })} /></Row>
              <Row label={t('set.history.snapshotInterval')}><Num value={settings.history.snapshotIntervalMin} onChange={(v) => patchHist({ snapshotIntervalMin: v })} min={1} max={120} /></Row>
              <Row label={t('set.history.maxSnapshots')}><Num value={settings.history.maxSnapshots} onChange={(v) => patchHist({ maxSnapshots: v })} min={5} max={500} /></Row>
              <Row label={t('set.history.snapshotOnManual')}><Toggle value={settings.history.snapshotOnManualSave} onChange={(v) => patchHist({ snapshotOnManualSave: v })} /></Row>
              <Row label={t('set.history.showDiff')}><Toggle value={settings.history.showDiffPreview} onChange={(v) => patchHist({ showDiffPreview: v })} /></Row>
            </>}

            {cat === 'chat' && <>
              <Row label={t('set.chat.sendWithEnter')}><Toggle value={settings.chat.sendWithEnter} onChange={(v) => patchChat({ sendWithEnter: v })} /></Row>
              <Row label={t('set.chat.includeDoc')}><Toggle value={settings.chat.includeDocContext} onChange={(v) => patchChat({ includeDocContext: v })} /></Row>
              <Row label={t('set.chat.contextLimit')}><Num value={settings.chat.contextCharLimit} onChange={(v) => patchChat({ contextCharLimit: v })} min={500} max={50000} step={500} /></Row>
              <Row label={t('set.chat.quickActions')}><Toggle value={settings.chat.showQuickActions} onChange={(v) => patchChat({ showQuickActions: v })} /></Row>
              <Row label={t('set.chat.saveHistory')}><Toggle value={settings.chat.saveChatHistory} onChange={(v) => patchChat({ saveChatHistory: v })} /></Row>
              <Row label={t('set.chat.insertSource')}><Toggle value={settings.chat.insertWithSource} onChange={(v) => patchChat({ insertWithSource: v })} /></Row>
            </>}

            {cat === 'sync' && <>
              <p className="aw-hint mb-4 !text-xs leading-relaxed">{t('set.sync.note')}</p>
              <Row label={t('set.sync.enabled')}><Toggle value={settings.sync.enabled} onChange={(v) => patchSync({ enabled: v })} /></Row>
              <Row label={t('set.sync.endpoint')}>
                <input className="aw-input" value={settings.sync.endpoint} onChange={(e) => patchSync({ endpoint: e.target.value })} placeholder="https://sync.example.com/api" />
              </Row>
              <Row label={t('set.sync.apiKey')}>
                <input type="password" className="aw-input" value={settings.sync.apiKey} onChange={(e) => patchSync({ apiKey: e.target.value })} />
              </Row>
              <Row label={t('set.sync.deviceId')}>
                <input className="aw-input font-mono !text-[11px]" value={settings.sync.deviceId} onChange={(e) => patchSync({ deviceId: e.target.value })} />
              </Row>
              <Row label={t('set.sync.autoPull')}><Num value={settings.sync.autoPullSec} onChange={(v) => patchSync({ autoPullSec: v })} min={10} max={600} /></Row>
              <Row label={t('set.sync.test')} hint={t('set.sync.status') + ': ' + (syncStatus?.state === 'ok' ? t('set.sync.ok') : syncStatus?.state === 'error' ? (syncStatus.message || t('set.sync.error')) : syncStatus?.state === 'syncing' ? t('set.sync.syncing') : t('set.sync.idle'))}>
                <div className="flex gap-2">
                  <button type="button" className="aw-btn" onClick={async () => {
                    setSyncMsg(t('set.sync.testing'))
                    const r = await onTestSync?.()
                    setSyncMsg(r?.ok ? t('set.sync.testOk') : `${t('set.sync.testFail')}${r?.error || ''}`)
                  }}><Wifi size={14} /><span className="text-xs">{t('set.sync.test')}</span></button>
                  <button type="button" className="aw-btn" onClick={async () => {
                    setSyncMsg(t('set.sync.syncing'))
                    const ok = await onSyncNow?.()
                    setSyncMsg(ok ? t('set.sync.ok') : t('set.sync.error'))
                  }}><RefreshCw size={14} /><span className="text-xs">{t('set.sync.syncNow')}</span></button>
                </div>
                {syncMsg && <div className="aw-hint mt-1.5">{syncMsg}</div>}
              </Row>
              <Row label={t('set.sync.export')}>
                <button type="button" className="aw-btn" onClick={onExport}><Download size={14} /><span className="text-xs">{t('set.sync.export')}</span></button>
              </Row>
              <Row label={t('set.sync.import')}>
                <label className="aw-btn cursor-pointer">
                  <Upload size={14} /><span className="text-xs">{t('set.sync.import')}</span>
                  <input type="file" accept=".json,application/json" className="hidden" onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (!file) return
                    file.text().then(onImport as (t: string) => void)
                    e.target.value = ''
                  }} />
                </label>
              </Row>
            </>}

            {cat === 'update' && <>
              <p className="aw-hint mb-4 !text-xs leading-relaxed">{t('set.update.webNote')}</p>
              <Row label={t('set.update.current')} hint={t('set.update.currentDesc')}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs">{isDesktop ? (desktopVersion || updateState.result?.current || '—') : 'Web'}</span>
                  <button type="button" className="aw-btn" onClick={openReleasePage}>
                    <Download size={14} /><span className="text-xs">{t('set.update.openRelease')}</span>
                  </button>
                </div>
              </Row>
              <Row label={t('set.update.autoCheck')} hint={t('set.update.autoCheckDesc')}>
                <Toggle value={settings.update.autoCheck} onChange={(v) => patchUpdate({ autoCheck: v })} />
              </Row>
              <Row label={t('set.update.autoInstall')} hint={t('set.update.autoInstallDesc')}>
                <Toggle value={settings.update.autoInstall} onChange={(v) => patchUpdate({ autoInstall: v })} />
              </Row>
              <Row label={t('set.update.interval')} hint={t('set.update.intervalDesc')}>
                <Num value={settings.update.checkIntervalH} onChange={(v) => patchUpdate({ checkIntervalH: v })} min={1} max={168} />
              </Row>
              <Row label={t('set.update.check')} wide>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="aw-btn primary" onClick={doUpdateCheck}
                    disabled={!isDesktop || updateState.status === 'checking' || updateState.status === 'downloading' || updateState.status === 'installing'}>
                    <RefreshCw size={14} /><span className="text-xs">
                      {updateState.status === 'checking' ? t('set.update.checking') : t('set.update.check')}
                    </span>
                  </button>
                  {updateState.status === 'available' && <button type="button" className="aw-btn primary" onClick={doUpdateDownload}>
                    <Download size={14} /><span className="text-xs">{t('set.update.download')}</span>
                  </button>}
                  {updateState.status === 'downloaded' && <>
                    <button type="button" className="aw-btn primary" onClick={doUpdateInstall}>
                      <Check size={14} /><span className="text-xs">{t('set.update.installNow')}</span>
                    </button>
                    <button type="button" className="aw-btn" onClick={() => window.awDesktop?.ota.reveal(updateState.file!.path)}>
                      <ChevronRight size={14} /><span className="text-xs">{t('set.update.openFile')}</span>
                    </button>
                  </>}
                  {updateState.status === 'error' && <button type="button" className="aw-btn" onClick={doUpdateCheck}>
                    <RefreshCw size={14} /><span className="text-xs">{t('set.update.retry')}</span>
                  </button>}
                </div>
                {updateStatusText() && <div className="aw-hint mt-2" style={{
                  color: updateState.status === 'error' ? 'var(--error)'
                    : updateState.status === 'available' || updateState.status === 'downloaded' ? 'var(--success)' : undefined,
                }}>{updateStatusText()}</div>}
                {updateState.status === 'downloading' && <div className="w-full h-1.5 rounded-full overflow-hidden mt-2"
                  style={{ background: 'var(--bg-3)' }}>
                  <div className="h-full rounded-full transition-all" style={{ width: `${updateState.progress?.percent || 0}%`, background: 'var(--accent)' }} />
                </div>}
                {updateState.result?.notes && <div className="mt-3">
                  <div className="text-[12px] font-medium mb-1.5">{t('set.update.notes')}</div>
                  <pre className="aw-hint !text-[11px] whitespace-pre-wrap break-words !leading-relaxed"
                    style={{ maxHeight: 180, overflow: 'auto' }}>{updateState.result.notes}</pre>
                </div>}
              </Row>
            </>}

            {cat === 'advanced' && <>
              <Row label={t('set.advanced.debug')}><Toggle value={settings.advanced.debugMode} onChange={(v) => patchAdv({ debugMode: v })} /></Row>
              <Row label={t('set.advanced.devTools')}><Toggle value={settings.advanced.devTools} onChange={(v) => patchAdv({ devTools: v })} /></Row>
              <Row label={t('set.advanced.exportMeta')}><Toggle value={settings.advanced.exportIncludeMeta} onChange={(v) => patchAdv({ exportIncludeMeta: v })} /></Row>
              <Row label={t('set.advanced.confirmDelete')}><Toggle value={settings.advanced.confirmBeforeDelete} onChange={(v) => patchAdv({ confirmBeforeDelete: v })} /></Row>
              <Row label={t('set.advanced.reduceMotion')}><Toggle value={settings.advanced.decreaseMotion} onChange={(v) => patchAdv({ decreaseMotion: v })} /></Row>
              <Row label={t('set.advanced.localeFallback')}><Toggle value={settings.advanced.localeFallback} onChange={(v) => patchAdv({ localeFallback: v })} /></Row>
              <div className="py-4">
                <button type="button" className="aw-btn danger" onClick={() => { if (window.confirm(t('settings.resetConfirm'))) onReset() }}>
                  <RotateCcw size={14} /><span className="text-xs">{t('settings.reset')}</span>
                </button>
              </div>
            </>}
          </div>
        </div>
      </div>
    </div>
  )
}
