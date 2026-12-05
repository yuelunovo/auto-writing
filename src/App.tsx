import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import {
  Bot, Check, ChevronLeft, ChevronRight, CircleCheck, CircleX, Clock, FileText,
  Loader2, Menu, MessageSquare, PanelLeft, PanelRight, Sparkles, WandSparkles, X,
} from 'lucide-react'
import Toolbar from './components/Toolbar'
import HistorySidebar from './components/HistorySidebar'
import ChatSidebar from './components/ChatSidebar'
import SettingsModal from './components/SettingsModal'
import SuggestionPopover from './components/SuggestionPopover'
import MarkdownPreview from './components/MarkdownPreview'
import { buildExtensions } from './editor/extensions'
import {
  acceptSuggestions, buildTextMap, clearEditorSuggestions, findSuggestionAt,
  getSuggestions, rejectSuggestions, setEditorSuggestions, setProtectedRanges,
} from './editor/suggestionPlugin'
import { checkText } from './ai/checker'
import { callLLM, isConfigured } from './ai/client'
import { offlineCheck } from './ai/offlineChecker'
import { translate } from './i18n'
import { useAppStore } from './store/useAppStore'
import { useSync } from './sync/useSync'
import type { ChatMessage, Document, Lang, ShortcutSettings, Suggestion, Version } from './types'

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

function comboFromEvent(e: KeyboardEvent): string {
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

function offlineReply(question: string, docText: string, lang: Lang, settings: ReturnType<typeof useAppStore.getState>['settings']): string {
  const issues = offlineCheck(docText, settings.check, lang)
  const chars = docText.replace(/\s/g, '').length
  const q = question.toLowerCase()
  if (lang === 'zh') {
    if (/续写|继续/.test(q)) {
      const last = docText.split(/[。！？\n]/).filter((s) => s.trim()).slice(-1)[0]?.trim() || '故事才刚刚开始'
      return `**续写建议**\n\n承接「${last.slice(0, 40)}」，可以从以下方向展开：\n\n1. 引入一个新的变量或冲突，让情节产生转折。\n2. 用一个具体细节代替抽象概括，读者更容易进入情境。\n3. 在本段结尾抛出 unanswered question，为下一段留出张力。\n\n> 当前为离线模式。配置 AI 接口后可生成真正贴合上下文的续写文本。`
    }
    if (/提纲|大纲/.test(q)) {
      const heads = docText.split('\n').filter((l) => /^#{1,4}\s/.test(l)).slice(0, 20)
      return `**文档提纲**\n\n${heads.length ? heads.map((h, i) => `${i + 1}. ${h.replace(/^#+\s*/, '')}`).join('\n') : '1. 开篇：提出核心问题\n2. 主体：分论点与证据\n3. 结尾：结论与展望'}`
    }
    if (/润色|修改|建议|问题/.test(q)) {
      return `**离线审阅结果**（全文约 ${chars} 字，发现 ${issues.length} 处可改进）\n\n${issues.slice(0, 6).map((i, n) => `${n + 1}. ${i.message}\n   - 原文：${i.original}\n   - 建议：${i.replacement}`).join('\n') || '未发现明显问题。'}\n\n这些标记也已同步显示在正文中，可用 F1 / F3 逐条处理。`
    }
    return `我已读取当前文档（约 ${chars} 字）。离线模式下我可以提供结构性建议：\n\n- 全文共发现 **${issues.length}** 处可改进之处，正文中已用红绿标记显示。\n- 可用 F2 一键接受全部，或 F1 / F3 逐条处理。\n- 在「设置 → AI 服务」中填入 OpenAI 兼容接口后，我就能真正理解你的问题并给出具体改写。`
  }
  if (/continue|write more/.test(q)) {
    return `**Continuation ideas**\n\nBuild on the last sentence with a concrete detail, introduce a small conflict, then end with a question that opens the next paragraph.\n\n> Offline mode — configure an AI provider for context-aware continuation.`
  }
  if (/outline/.test(q)) {
    const heads = docText.split('\n').filter((l) => /^#{1,4}\s/.test(l)).slice(0, 20)
    return `**Outline**\n\n${heads.length ? heads.map((h, i) => `${i + 1}. ${h.replace(/^#+\s*/, '')}`).join('\n') : '1. Opening — state the question\n2. Body — evidence and arguments\n3. Closing — conclusion'}`
  }
  return `I read your document (~${chars} characters) and found **${issues.length}** improvement points, already marked inline in red and green.\n\nUse F2 to accept all, or F1 / F3 one at a time. Configure an OpenAI-compatible endpoint in Settings → AI Service for real answers.`
}

export default function App() {
  const store = useAppStore()
  const {
    settings, documents, versions, chats, suggestions, ui, lastCheckAt, saveStatus, remoteRevision,
  } = store
  const lang = settings.appearance.language
  const t = useCallback((key: string, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang])
  const { status: syncStatus, syncNow, testConnection } = useSync()

  // OTA：桌面端启动 / 定时检查 GitHub Release。
  // autoInstall 开启时全自动：检查 → 下载 → 静默安装 → 重启，全程无需用户操作。
  const lastOtaCheckRef = useRef(0)
  const autoUpdatingRef = useRef(false)
  useEffect(() => {
    if (!window.awDesktop?.isElectron) return
    const api = window.awDesktop.ota
    const run = async () => {
      if (autoUpdatingRef.current) return
      lastOtaCheckRef.current = Date.now()
      try {
        const r = await api.check()
        if (!r.ok || !r.available) return
        const cfg = useAppStore.getState().settings.update
        if (cfg.autoInstall) {
          autoUpdatingRef.current = true
          try {
            useAppStore.getState().showToast(t('update.autoInstalling', { version: r.version }), 'info')
            const dl = await api.download(r)
            if (dl.ok && dl.file) {
              useAppStore.getState().showToast(t('set.update.installing'), 'info')
              await api.install(dl.file)
            } else {
              useAppStore.getState().showToast((dl as { error?: string }).error || t('set.update.error'), 'error')
            }
          } finally {
            autoUpdatingRef.current = false
          }
        } else {
          useAppStore.getState().showToast(t('update.found', { version: r.version }), 'info')
        }
      } catch { /* 静默失败，用户可在设置中手动检查 */ }
    }
    if (settings.update.autoCheck && Date.now() - lastOtaCheckRef.current > 60_000) void run()
    const hours = Math.max(1, settings.update.checkIntervalH || 6)
    const timer = window.setInterval(() => {
      const cfg = useAppStore.getState().settings.update
      if (cfg.autoCheck) void run()
    }, hours * 3_600_000)
    return () => window.clearInterval(timer)
  }, [settings.update.autoCheck, settings.update.checkIntervalH, t])

  const activeDoc = documents.find((d) => d.id === ui.activeDocId) || documents[0]
  const activeDocId = activeDoc?.id ?? null
  const docIdRef = useRef(activeDocId)
  docIdRef.current = activeDocId

  const toggleLeft = useCallback(() => {
    const s = useAppStore.getState()
    const next = !s.ui.leftOpen
    s.updateUISettings({ leftOpen: next, ...(next && window.innerWidth < 1024 ? { rightOpen: false } : {}) })
  }, [])
  const toggleRight = useCallback(() => {
    const s = useAppStore.getState()
    const next = !s.ui.rightOpen
    s.updateUISettings({ rightOpen: next, ...(next && window.innerWidth < 1024 ? { leftOpen: false } : {}) })
  }, [])

  const [checking, setChecking] = useState(false)
  const [chatBusy, setChatBusy] = useState(false)
  const [sourceText, setSourceText] = useState('')
  const chatAbortRef = useRef<AbortController | null>(null)
  const checkAbortRef = useRef<AbortController | null>(null)
  const checkingRef = useRef(false)
  const suppressUpdateRef = useRef(false)
  const checkedLenRef = useRef(0)
  const checkedPrefixRef = useRef('')
  const lastEditRef = useRef(0)
  const lastSnapshotRef = useRef<Record<string, number>>({})
  const lastSavedRef = useRef(0)

  const editorSettings = useMemo(() => ({
    ...settings,
    editor: { ...settings.editor, mathEnabled: true, tableEnabled: true, taskListEnabled: true, highlightEnabled: true },
  }), [settings])

  const editor = useEditor({
    extensions: buildExtensions(editorSettings, lang === 'zh' ? '开始写作…' : 'Start writing…'),
    content: activeDoc?.content || ' ',
    contentType: 'markdown',
    editorProps: {
      attributes: {
        spellcheck: String(settings.editor.spellcheck),
        'aria-label': 'Auto Writing editor',
      },
    },
    onUpdate: ({ editor: e }) => {
      if (suppressUpdateRef.current) return
      const md = e.getMarkdown()
      const id = docIdRef.current
      if (id) store.updateDocument(id, md)
      lastEditRef.current = Date.now()
    },
  })

  /* ---------- 小屏默认收起侧栏 ---------- */
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)')
    const apply = (e: MediaQueryListEvent | MediaQueryList) => {
      if (e.matches) useAppStore.getState().updateUISettings({ leftOpen: false, rightOpen: false })
    }
    apply(mq)
    mq.addEventListener('change', apply as (e: MediaQueryListEvent) => void)
    return () => mq.removeEventListener('change', apply as (e: MediaQueryListEvent) => void)
  }, [])

  /* ---------- 主题 / 字体 ---------- */
  useEffect(() => {
    const root = document.documentElement
    const dark = settings.appearance.theme === 'dark'
      || (settings.appearance.theme === 'system' && !window.matchMedia('(prefers-color-scheme: light)').matches)
    root.classList.toggle('dark', dark)
    root.classList.toggle('light', !dark)
    root.dataset.accent = settings.appearance.accentColor
    root.style.setProperty('--aw-font-size', `${settings.appearance.fontSize}px`)
    root.style.setProperty('--aw-line-height', String(settings.appearance.lineHeight))
    const ff = settings.appearance.fontFamily === 'serif'
      ? 'Georgia, "Noto Serif SC", "Songti SC", serif'
      : settings.appearance.fontFamily === 'mono'
        ? '"JetBrains Mono", Consolas, monospace'
        : 'Inter, system-ui, "PingFang SC", "Microsoft YaHei", sans-serif'
    root.style.setProperty('--aw-font-family', ff)
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
  }, [settings.appearance, lang])

  /* ---------- 切换文档 ---------- */
  useEffect(() => {
    if (!editor || !activeDoc) return
    suppressUpdateRef.current = true
    editor.commands.setContent(activeDoc.content || ' ', { contentType: 'markdown', emitUpdate: false })
    clearEditorSuggestions(editor)
    store.setSuggestions([])
    const initial = buildTextMap(editor).text
    checkedLenRef.current = initial.length
    checkedPrefixRef.current = initial
    suppressUpdateRef.current = false
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDocId, editor, remoteRevision])

  /* ---------- 保存状态 ---------- */
  useEffect(() => {
    if (saveStatus !== 'saving') return
    const timer = setTimeout(() => store.setSaveStatus('saved'), 900)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveStatus, documents])

  /* ---------- 自动快照 ---------- */
  useEffect(() => {
    if (!settings.history.autoSnapshot || !activeDocId) return
    const timer = setInterval(() => {
      const doc = useAppStore.getState().documents.find((d) => d.id === docIdRef.current)
      if (!doc) return
      const last = lastSnapshotRef.current[doc.id] || 0
      if (doc.updatedAt > last && doc.content.trim().length > 0) {
        store.createVersion(doc.id, doc.content, 'auto')
        lastSnapshotRef.current[doc.id] = Date.now()
      }
    }, Math.max(1, settings.history.snapshotIntervalMin) * 60 * 1000)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.history.autoSnapshot, settings.history.snapshotIntervalMin, activeDocId])

  /* ---------- 同步建议到 store ---------- */
  const syncSuggestions = useCallback(() => {
    if (editor) store.setSuggestions(getSuggestions(editor))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor])

  const doAccept = useCallback((ids: string[], picks?: Record<string, string>) => {
    const n = acceptSuggestions(editor, ids, picks)
    syncSuggestions()
    if (n) store.showToast(t('check.accepted', { n }), 'success')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, syncSuggestions, t])

  const doReject = useCallback((ids: string[]) => {
    const n = rejectSuggestions(editor, ids)
    syncSuggestions()
    if (n) store.showToast(t('check.rejected', { n }), 'success')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, syncSuggestions, t])

  /* ---------- 定时检查 ---------- */
  const runCheck = useCallback(async (force = false) => {
    if (!editor || !activeDocId || checkingRef.current) return
    if (ui.sourceMode && !force) return
    const cfg = useAppStore.getState().settings
    if (!cfg.check.enabled && !force) return
    if (!force && cfg.check.autoCheckOnPause && Date.now() - lastEditRef.current < cfg.check.pauseWhileTypingMs) return

    setProtectedRanges(editor, cfg.check.skipCodeBlocks, cfg.check.skipMath)
    const map = buildTextMap(editor)
    const text = map.text
    if (text.replace(/\s/g, '').length < cfg.check.minChars) return

    let base = 0
    let target = text
    let reset = false
    if (force) {
      reset = true
    } else if (cfg.check.scope === 'delta' && checkedLenRef.current > 0) {
      if (!text.startsWith(checkedPrefixRef.current)) {
        reset = true
      } else {
        base = checkedLenRef.current
        target = text.slice(base)
      }
    } else if (cfg.check.scope === 'full') {
      reset = true
    }
    if (target.replace(/\s/g, '').length < cfg.check.minChars) return

    const controller = new AbortController()
    checkAbortRef.current = controller
    checkingRef.current = true
    setChecking(true)
    const started = Date.now()
    try {
      const targetMask = base > 0 ? map.mask.slice(base) : map.mask
      const result = await checkText(target, cfg, controller.signal, targetMask)
      const existing = reset ? [] : getSuggestions(editor)
      const next: Suggestion[] = []
      for (const issue of result.issues) {
        if (issue.replacement === issue.original) continue
        const absStart = base + issue.start
        const absEnd = base + issue.end
        const from = map.positions[absStart]
        const endPos = map.positions[absEnd - 1]
        if (from === undefined || endPos === undefined) continue
        const to = Math.min(endPos + 1, editor.state.doc.content.size)
        if (from >= to) continue
        if (next.some((s) => from < s.to && s.from < to) || existing.some((s) => from < s.to && s.from < to)) continue
        next.push({
          id: uid(), from, to,
          original: issue.original, replacement: issue.replacement,
          category: issue.category, severity: issue.severity, message: issue.message,
          reason: issue.reason, alternatives: issue.alternatives,
          createdAt: Date.now(),
        })
      }
      setEditorSuggestions(editor, [...existing, ...next])
      syncSuggestions()
      checkedLenRef.current = text.length
      checkedPrefixRef.current = text
      const log = cfg.check.keepResolvedHistory ? {
        id: uid(), docId: docIdRef.current || '', at: Date.now(),
        charCount: target.length, issueCount: next.length,
        provider: result.source, durationMs: Date.now() - started,
      } : undefined
      store.setCheckState(text, Date.now(), log)
      if (result.error && cfg.advanced.debugMode) store.showToast(result.error, 'error')
    } catch (e) {
      if ((e as Error).name !== 'AbortError' && cfg.advanced.debugMode) {
        store.showToast((e as Error).message, 'error')
      }
    } finally {
      checkingRef.current = false
      setChecking(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, activeDocId, ui.sourceMode, syncSuggestions])

  useEffect(() => {
    if (!settings.check.enabled || !activeDocId) return
    const id = setInterval(() => void runCheck(), Math.max(2, settings.check.intervalSec) * 1000)
    return () => clearInterval(id)
  }, [settings.check.enabled, settings.check.intervalSec, activeDocId, runCheck])

  // 停止输入后立即检查
  useEffect(() => {
    if (!settings.check.autoCheckOnPause || !settings.check.enabled) return
    const id = setInterval(() => {
      if (lastEditRef.current && Date.now() - lastEditRef.current >= settings.check.pauseWhileTypingMs) {
        if (lastSavedRef.current !== lastEditRef.current) {
          lastSavedRef.current = lastEditRef.current
          void runCheck()
        }
      }
    }, 400)
    return () => clearInterval(id)
  }, [settings.check.autoCheckOnPause, settings.check.enabled, settings.check.pauseWhileTypingMs, runCheck])

  /* ---------- 快捷键 ---------- */
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (target?.closest('input, textarea, select') && !/^F\d{1,2}$/.test(e.key)) return
      const combo = comboFromEvent(e)
      const sc = settings.shortcuts
      if (combo === sc.acceptCurrent) { e.preventDefault(); acceptAtCursor() }
      else if (combo === sc.rejectCurrent) { e.preventDefault(); rejectAtCursor() }
      else if (combo === sc.acceptAll) { e.preventDefault(); doAccept(getSuggestions(editor).map((s) => s.id)) }
      else if (combo === sc.rejectAll) { e.preventDefault(); doReject(getSuggestions(editor).map((s) => s.id)) }
      else if (combo === sc.toggleLeft) { e.preventDefault(); toggleLeft() }
      else if (combo === sc.toggleRight) { e.preventDefault(); toggleRight() }
      else if (combo === sc.saveVersion) { e.preventDefault(); saveVersion() }
      else if (combo === sc.runCheck) { e.preventDefault(); void runCheck(true) }
      else if (combo === sc.focusChat) {
        e.preventDefault()
        useAppStore.getState().updateUISettings({ rightOpen: true, leftOpen: window.innerWidth < 1024 ? false : useAppStore.getState().ui.leftOpen })
        setTimeout(() => document.querySelector<HTMLTextAreaElement>('[data-aw-chat-input]')?.focus(), 80)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.shortcuts, editor, doAccept, doReject, runCheck])

  function acceptAtCursor() {
    if (!editor) return
    const s = findSuggestionAt(editor, editor.state.selection.from)
    if (s) doAccept([s.id]); else store.showToast(t('check.noSuggestion'))
  }
  function rejectAtCursor() {
    if (!editor) return
    const s = findSuggestionAt(editor, editor.state.selection.from)
    if (s) doReject([s.id]); else store.showToast(t('check.noSuggestion'))
  }

  /* ---------- 点击绿色建议 ---------- */
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const el = (e.target as HTMLElement).closest('[data-suggestion-kind="replacement"]') as HTMLElement | null
      if (!el) return
      const id = el.dataset.suggestionId
      if (!id) return
      e.preventDefault()
      const s = getSuggestions(editor).find((x) => x.id === id)
      if (!s) return
      const custom = new CustomEvent('aw:suggestion-click', { detail: s })
      ;(custom as CustomEvent & { sourceEvent?: MouseEvent }).sourceEvent = e
      window.dispatchEvent(custom)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [editor])

  /* ---------- 源码模式切换 ---------- */
  useEffect(() => {
    const handler = () => {
      const next = !useAppStore.getState().ui.sourceMode
      if (next && editor) setSourceText(editor.getMarkdown())
      if (!next && editor && sourceText !== undefined) {
        suppressUpdateRef.current = true
        editor.commands.setContent(sourceText || ' ', { contentType: 'markdown', emitUpdate: false })
        suppressUpdateRef.current = false
        if (activeDocId) store.updateDocument(activeDocId, sourceText)
      }
      store.updateUISettings({ sourceMode: next })
    }
    window.addEventListener('aw:toggle-source', handler)
    return () => window.removeEventListener('aw:toggle-source', handler)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, sourceText, activeDocId])

  /* ---------- 文档操作 ---------- */
  const saveVersion = useCallback(() => {
    const id = docIdRef.current
    if (!id) return
    const doc = useAppStore.getState().documents.find((d) => d.id === id)
    if (!doc) return
    store.createVersion(id, doc.content, 'manual')
    lastSnapshotRef.current[id] = Date.now()
    store.showToast(t('common.saved'), 'success')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleRestore = (v: Version) => {
    if (settings.advanced.confirmBeforeDelete && !window.confirm(t('side.restoreConfirm'))) return
    const content = store.restoreVersion(v.id)
    if (content === null || !editor) return
    suppressUpdateRef.current = true
    editor.commands.setContent(content || ' ', { contentType: 'markdown', emitUpdate: false })
    clearEditorSuggestions(editor)
    store.setSuggestions([])
    const restored = buildTextMap(editor).text
    checkedLenRef.current = restored.length
    checkedPrefixRef.current = restored
    suppressUpdateRef.current = false
    store.showToast(t('common.saved'), 'success')
  }

  const handleDeleteVersion = (v: Version) => {
    if (settings.advanced.confirmBeforeDelete && !window.confirm(t('side.deleteConfirm'))) return
    store.deleteVersion(v.id)
  }

  const handleNewDoc = () => {
    const id = store.createDocument(lang === 'zh' ? '未命名文档' : 'Untitled document', '')
    if (editor) {
      suppressUpdateRef.current = true
      editor.commands.setContent(' ', { contentType: 'markdown', emitUpdate: false })
      clearEditorSuggestions(editor)
      suppressUpdateRef.current = false
    }
    checkedLenRef.current = 0
    checkedPrefixRef.current = ''
    store.setSuggestions([])
    store.showToast(t('common.created'), 'success')
    void id
  }

  const handleRenameDoc = (doc: Document) => {
    const name = window.prompt(t('side.rename'), doc.title)
    if (name?.trim()) store.renameDocument(doc.id, name.trim())
  }

  const handleDeleteDoc = (doc: Document) => {
    if (!window.confirm(t('side.deleteDocConfirm'))) return
    store.deleteDocument(doc.id)
  }

  /* ---------- AI 对话 ---------- */
  const handleSendChat = useCallback(async (text: string) => {
    const id = activeDocId
    if (!id) return
    store.addChatMessage(id, { role: 'user', content: text })
    setChatBusy(true)
    const assistantId = store.addChatMessage(id, { role: 'assistant', content: '', pending: true })

    const cfg = useAppStore.getState().settings
    if (cfg.ai.mode === 'local' || !isConfigured(cfg.ai)) {
      setTimeout(() => {
        const doc = useAppStore.getState().documents.find((d) => d.id === id)
        const reply = offlineReply(text, doc?.content || '', lang, cfg)
        store.updateChatMessage(id, assistantId, { content: reply, pending: false })
        setChatBusy(false)
      }, 380)
      return
    }

    const controller = new AbortController()
    chatAbortRef.current = controller
    const doc = useAppStore.getState().documents.find((d) => d.id === id)
    let context = ''
    if (cfg.chat.includeDocContext && doc) {
      context = doc.content.slice(0, cfg.chat.contextCharLimit)
      if (doc.content.length > cfg.chat.contextCharLimit) context += '\n…[truncated]'
    }
    const selected = editor?.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, '\n') || ''
    const userContent = [
      context ? `以下是当前文档内容：\n<document>\n${context}\n</document>\n` : '',
      selected ? `用户选中的文本：\n<selected>\n${selected}\n</selected>\n` : '',
      `用户的问题：${text}`,
    ].join('')

    try {
      const reply = await callLLM(cfg.ai, [
        { role: 'system', content: cfg.ai.chatSystemPrompt },
        { role: 'user', content: userContent },
      ], {
        signal: controller.signal,
        onChunk: (chunk) => {
          const current = useAppStore.getState().chats[id]?.find((m) => m.id === assistantId)?.content || ''
          store.updateChatMessage(id, assistantId, { content: current + chunk })
        },
      })
      store.updateChatMessage(id, assistantId, { content: reply || t('chat.error'), pending: false })
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        store.updateChatMessage(id, assistantId, {
          content: `${t('chat.error')}: ${(e as Error).message}`, pending: false, error: true,
        })
      } else {
        store.updateChatMessage(id, assistantId, { pending: false })
      }
    } finally {
      setChatBusy(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDocId, editor, lang, t])

  const handleInsertChat = (msg: ChatMessage) => {
    if (!editor) return
    const content = settings.chat.insertWithSource
      ? msg.content
      : msg.content.replace(/```[\s\S]*?```/g, (m) => m.replace(/```\w*/g, ''))
    editor.chain().focus().insertContent(`\n\n${content}\n`).run()
    store.showToast(t('common.saved'), 'success')
  }

  /* ---------- 导入导出 ---------- */
  const handleExport = () => {
    const data = store.exportData()
    const blob = new Blob([data], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `auto-writing-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }
  const handleImport = (json: string) => {
    const ok = store.importData(json)
    store.updateUISettings({ settingsOpen: false })
    store.showToast(ok ? t('common.saved') : t('chat.error'), ok ? 'success' : 'error')
  }

  /* ---------- 状态栏 ---------- */
  const wordCount = activeDoc?.wordCount ?? 0
  const suggestionCount = suggestions.length
  const nextSec = settings.check.intervalSec - Math.floor((Date.now() - (lastCheckAt || Date.now())) / 1000)

  return (
    <div className="h-full flex flex-col" style={{ background: 'var(--bg)' }}>
      {/* 顶部标题栏 */}
      <header className="h-12 flex items-center gap-2 px-3 border-b flex-none"
        style={{ borderColor: 'var(--border)', background: 'var(--bg-1)' }}>
        <div className="flex items-center gap-2 flex-none">
          <div className="w-7 h-7 rounded-lg flex items-center justify-center"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
            <WandSparkles size={16} />
          </div>
          <div className="hidden sm:block leading-tight">
            <div className="text-[12.5px] font-bold tracking-tight">Auto Writing</div>
            <div className="text-[9.5px]" style={{ color: 'var(--fg-faint)' }}>{t('app.subtitle')}</div>
          </div>
        </div>
        <span className="aw-divider hidden sm:block" />
        <input
          className="bg-transparent outline-none text-[13px] font-medium min-w-0 flex-1 max-w-[420px] px-1 py-1 rounded hover:bg-[var(--bg-hover)]"
          value={activeDoc?.title || ''}
          onChange={(e) => activeDocId && store.renameDocument(activeDocId, e.target.value)}
          placeholder={t('app.untitled')}
        />
        <div className="flex items-center gap-1.5 ml-auto flex-none">
          <span className="hidden md:flex items-center gap-1.5 text-[10.5px] px-2 py-1 rounded-md"
            style={{ color: 'var(--fg-faint)', background: 'var(--bg-2)' }}>
            {saveStatus === 'saving' ? <Loader2 size={11} className="animate-spin" /> : <CircleCheck size={11} />}
            {saveStatus === 'saving' ? t('status.saving') : t('status.saved')}
          </span>
          <button type="button" className="aw-btn lg:hidden" onClick={() => toggleLeft()} title={t('set.shortcut.toggleLeft')}>
            <Menu size={16} />
          </button>
          <button type="button" className="aw-btn lg:hidden" onClick={() => toggleRight()} title={t('set.shortcut.toggleRight')}>
            <MessageSquare size={16} />
          </button>
        </div>
      </header>

      <Toolbar
        editor={editor} settings={settings} ui={ui} t={t}
        onToggleLeft={toggleLeft}
        onToggleRight={toggleRight}
        onSettings={() => store.updateUISettings({ settingsOpen: true })}
        onSaveVersion={saveVersion}
      />

      {/* 主体三栏 */}
      <div className="flex flex-1 min-h-0 relative">
        {ui.leftOpen && (
          <>
            <div className="absolute inset-0 z-20 lg:hidden" style={{ background: 'rgba(0,0,0,.45)' }}
              onClick={() => toggleLeft()} />
            <div className="absolute inset-y-0 left-0 z-30 lg:relative lg:z-auto shadow-panel lg:shadow-none">
              <HistorySidebar
                documents={documents} versions={versions} activeDocId={activeDocId}
                activeTab={ui.activeTab} lang={lang} settings={settings} t={t}
                onTab={(tab) => store.updateUISettings({ activeTab: tab })}
                onRestore={handleRestore} onDeleteVersion={handleDeleteVersion}
                onNewDoc={handleNewDoc}
                onSelectDoc={(id) => store.setActiveDocument(id)}
                onRenameDoc={handleRenameDoc} onDeleteDoc={handleDeleteDoc}
                onSaveVersion={saveVersion}
                onClose={() => toggleLeft()}
              />
            </div>
          </>
        )}

        <main className="flex-1 min-w-0 flex flex-col">
          <div className="aw-editor-shell">
            {ui.sourceMode ? (
              <div className="aw-source-wrap">
                <textarea
                  className="aw-source"
                  value={sourceText}
                  spellCheck={false}
                  onChange={(e) => {
                    setSourceText(e.target.value)
                    if (activeDocId) store.updateDocument(activeDocId, e.target.value)
                    lastEditRef.current = Date.now()
                  }}
                  placeholder={lang === 'zh' ? '在这里写 Markdown…' : 'Write Markdown here…'}
                />
                {settings.editor.livePreview && <MarkdownPreview source={sourceText} settings={settings} />}
              </div>
            ) : (
              <div className="aw-paper"
                data-width={settings.appearance.editorWidth}
                data-texture={settings.appearance.paperTexture}>
                <EditorContent editor={editor} />
              </div>
            )}
          </div>
        </main>

        {ui.rightOpen && (
          <>
            <div className="absolute inset-0 z-20 lg:hidden" style={{ background: 'rgba(0,0,0,.45)' }}
              onClick={() => toggleRight()} />
            <div className="absolute inset-y-0 right-0 z-30 lg:relative lg:z-auto shadow-panel lg:shadow-none">
              <ChatSidebar
                messages={activeDocId ? (chats[activeDocId] || []) : []}
                settings={settings} lang={lang} t={t} busy={chatBusy}
                onSend={handleSendChat} onInsert={handleInsertChat}
                onClear={() => activeDocId && store.clearChat(activeDocId)}
                onClose={() => toggleRight()}
              />
            </div>
          </>
        )}
      </div>

      {/* 状态栏 */}
      <footer className="h-8 flex items-center gap-2 px-3 border-t flex-none text-[10.5px]"
        style={{ borderColor: 'var(--border)', background: 'var(--bg-1)', color: 'var(--fg-faint)' }}>
        <span className="flex items-center gap-1"><FileText size={11} />{wordCount} {t('status.words')}</span>
        <span className="aw-divider" />
        <span>{activeDoc?.content.replace(/\s/g, '').length || 0} {t('status.chars')}</span>
        <span className="aw-divider hidden sm:block" />
        <span className="hidden sm:inline">{t('status.reading')} {Math.max(1, Math.ceil(wordCount / 400))} min</span>
        <span className="aw-divider" />
        <span className="flex items-center gap-1">
          {checking ? <Loader2 size={11} className="animate-spin" style={{ color: 'var(--accent)' }} />
            : settings.check.enabled ? <Sparkles size={11} style={{ color: 'var(--accent)' }} />
              : <X size={11} />}
          {checking ? t('check.running') : settings.check.enabled ? `${t('check.issues')}: ${suggestionCount}` : t('check.disabled')}
        </span>
        {settings.check.enabled && !checking && lastCheckAt && (
          <span className="hidden md:inline flex items-center gap-1"><Clock size={11} />{Math.max(0, nextSec)}s</span>
        )}
        <div className="flex-1" />
        <div className="flex items-center gap-0.5">
          <button type="button" className="aw-btn aw-btn--sm" title={t('check.acceptCurrent')} onClick={acceptAtCursor}><Check size={12} /></button>
          <button type="button" className="aw-btn aw-btn--sm" title={t('check.rejectCurrent')} onClick={rejectAtCursor}><CircleX size={12} /></button>
          <button type="button" className="aw-btn aw-btn--sm" title={t('check.acceptAll')}
            onClick={() => doAccept(getSuggestions(editor).map((s) => s.id))}>F2</button>
          <button type="button" className="aw-btn aw-btn--sm" title={t('check.rejectAll')}
            onClick={() => doReject(getSuggestions(editor).map((s) => s.id))}>F4</button>
        </div>
        <span className="aw-divider hidden sm:block" />
        <span className="hidden sm:inline flex items-center gap-1"><Bot size={11} />{settings.ai.mode === 'local' ? 'Offline' : settings.ai.model}</span>
      </footer>

      {ui.settingsOpen && (
        <SettingsModal
          settings={settings} lang={lang} t={t}
          onPatch={(p) => store.setSettings(p)}
          onReset={() => store.resetSettings()}
          onClose={() => store.updateUISettings({ settingsOpen: false })}
          onExport={handleExport} onImport={handleImport}
          syncStatus={syncStatus} onSyncNow={syncNow} onTestSync={testConnection}
        />
      )}

      <SuggestionPopover t={t} lang={lang}
        onAccept={(id, text) => doAccept([id], text ? { [id]: text } : undefined)}
        onReject={(id) => doReject([id])} />

      {ui.toast && (
        <div className="aw-toast" style={{
          borderColor: ui.toast.kind === 'error' ? 'var(--error)' : ui.toast.kind === 'success' ? 'var(--success)' : 'var(--border)',
        }}>
          {ui.toast.text}
        </div>
      )}
    </div>
  )
}
