import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type {
  ChatMessage, CheckLog, Document, Settings, Suggestion, UISettings, Version,
} from '../types'
import { defaultSettings, mergeSettings } from './defaults'

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

/**
 * 桌面端状态存储。
 * Electron 静态服务使用随机端口，localStorage 按 origin(协议+主机+端口) 隔离，
 * 每次启动端口不同 → 配置/文档全部丢失。因此桌面端把状态持久化到 userData 文件。
 * 使用同步缓存 + 异步落盘，满足 zustand persist 的同步 storage 接口。
 */
const STATE_KEY = 'auto-writing-storage-v1'
/** 桌面端启动前由 main.tsx 异步灌入；store 创建时同步读取 */
let desktopCache: string | null = null
let desktopReady = false

/** 桌面端：启动前读取 userData 文件；为空时迁移旧的 localStorage 数据 */
export async function prepareDesktopState(): Promise<void> {
  const api = typeof window !== 'undefined' ? window.awDesktop : undefined
  if (!api || !api.storeRead || !api.storeWrite) { desktopReady = true; return }
  try {
    let raw = await api.storeRead()
    if (!raw || !raw.trim()) {
      // 首次升级：把旧 localStorage（当前 origin）里的数据迁移到文件
      try {
        const legacy = localStorage.getItem(STATE_KEY)
        if (legacy) { raw = legacy; await api.storeWrite(legacy) }
      } catch {}
    }
    desktopCache = raw && raw.trim() ? raw : null
  } catch { desktopCache = null }
  desktopReady = true
}

function desktopStateStorage() {
  const api = typeof window !== 'undefined' ? window.awDesktop : undefined
  if (!api || !api.storeWrite) return createJSONStorage(() => localStorage)
  let writeTimer: number | null = null
  const flush = () => {
    writeTimer = null
    if (desktopCache !== null) api.storeWrite(desktopCache).catch(() => {})
  }
  const backend = {
    getItem: (_name: string): string | null => {
      // 启动竞态：尚未读取完成时用 localStorage 兜底（通常为空，随后 rehydrate 会覆盖）
      return desktopReady ? desktopCache : (() => { try { return localStorage.getItem(STATE_KEY) } catch { return null } })()
    },
    setItem: (_name: string, value: string): void => {
      desktopCache = value
      if (writeTimer !== null) window.clearTimeout(writeTimer)
      writeTimer = window.setTimeout(flush, 150)
    },
    removeItem: (_name: string): void => {
      desktopCache = null
      api.storeWrite('').catch(() => {})
    },
  }
  return createJSONStorage(() => backend)
}

export function countWords(text: string): number {
  const cn = (text.match(/[\u4e00-\u9fa5]/g) || []).length
  const en = (text.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length
  return cn + en
}

const WELCOME_MD = `# 欢迎使用 Auto Writing

这是一个为长文写作设计的智能工作台。左边是**历史版本**，右边是 **AI 对话**，中间就是你的稿纸。

## 它是怎么工作的？

1. 你正常写作，每 **10 秒**（可在设置中修改）系统会把**新增的文本**交给 AI 检查。
2. 发现的问题会以 <span style="color:#f87171">红色标记</span>，紧随其后给出 <span style="color:#4ade80">绿色建议</span>。
3. 用 **F1** 接受光标下的建议，**F3** 忽略；**F2** 接受全部，**F4** 忽略全部。快捷键都可以在设置里改。

## 试试这些

- 输入 \`的的\`、\`非常非常\`、\`teh\` 等错误，看看离线检查器的效果。
- 输入数学公式：行内 $E = mc^2$，块级：

$$
\\int_0^1 x^2\\,dx = \\frac{1}{3}
$$

- 右侧对话框中让我「续写下一段」或「润色全文」。

> 在设置 → AI 服务中配置你自己的接口（OpenAI 兼容格式），即可获得真正的智能检查与对话。不配置也能使用内置离线检查器。

---

开始写吧。`

function seedDocument(): Document {
  const now = Date.now()
  return {
    id: 'welcome-doc',
    title: '欢迎使用 Auto Writing',
    content: WELCOME_MD,
    createdAt: now,
    updatedAt: now,
    wordCount: countWords(WELCOME_MD),
  }
}

interface AppState {
  settings: Settings
  documents: Document[]
  versions: Version[]
  chats: Record<string, ChatMessage[]>
  checkLogs: CheckLog[]
  suggestions: Suggestion[]
  ui: UISettings
  lastCheckedPrefix: string
  lastCheckAt: number | null
  saveStatus: 'saved' | 'saving'
  /** 每次从同步/导入应用远端数据后递增，编辑器据此重载内容 */
  remoteRevision: number

  setSettings: (patch: Partial<Settings>) => void
  resetSettings: () => void
  updateUISettings: (patch: Partial<UISettings>) => void
  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void

  createDocument: (title?: string, content?: string) => string
  updateDocument: (id: string, content: string) => void
  renameDocument: (id: string, title: string) => void
  deleteDocument: (id: string) => void
  setActiveDocument: (id: string) => void

  createVersion: (docId: string, content: string, reason: Version['reason'], title?: string) => void
  deleteVersion: (id: string) => void
  restoreVersion: (id: string) => string | null

  addChatMessage: (docId: string, msg: Omit<ChatMessage, 'id' | 'createdAt'>) => string
  updateChatMessage: (docId: string, id: string, patch: Partial<ChatMessage>) => void
  clearChat: (docId: string) => void

  setSuggestions: (s: Suggestion[]) => void
  removeSuggestions: (ids: string[]) => void
  setCheckState: (prefix: string, at: number, log?: CheckLog) => void
  addCheckLog: (log: CheckLog) => void
  setSaveStatus: (s: 'saved' | 'saving') => void

  exportData: () => string
  importData: (json: string) => boolean

  getSyncPayload: () => { settings: unknown; documents: unknown[]; versions: unknown[]; checkLogs: unknown[]; chats: Record<string, unknown[]> }
  applySyncPayload: (payload: { settings?: unknown; documents?: unknown[]; versions?: unknown[]; checkLogs?: unknown[]; chats?: Record<string, unknown[]> }) => void
}

const seed = seedDocument()

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      settings: defaultSettings(),
      documents: [seed],
      versions: [],
      chats: {},
      checkLogs: [],
      suggestions: [],
      ui: {
        leftOpen: typeof window === 'undefined' ? true : window.innerWidth >= 1024,
        rightOpen: typeof window === 'undefined' ? true : window.innerWidth >= 1024,
        settingsOpen: false,
        sourceMode: false,
        focusMode: false,
        activeDocId: seed.id,
        activeTab: 'versions',
        toast: null,
      },
      lastCheckedPrefix: '',
      lastCheckAt: null,
      saveStatus: 'saved',
      remoteRevision: 0,

      setSettings: (patch) => set((s) => ({
        settings: {
          ...s.settings,
          ...patch,
          ai: patch.ai ? { ...s.settings.ai, ...patch.ai } : s.settings.ai,
          check: patch.check ? { ...s.settings.check, ...patch.check } : s.settings.check,
          shortcuts: patch.shortcuts ? { ...s.settings.shortcuts, ...patch.shortcuts } : s.settings.shortcuts,
          appearance: patch.appearance ? { ...s.settings.appearance, ...patch.appearance } : s.settings.appearance,
          editor: patch.editor ? { ...s.settings.editor, ...patch.editor } : s.settings.editor,
          history: patch.history ? { ...s.settings.history, ...patch.history } : s.settings.history,
          chat: patch.chat ? { ...s.settings.chat, ...patch.chat } : s.settings.chat,
          sync: patch.sync ? { ...s.settings.sync, ...patch.sync } : s.settings.sync,
          advanced: patch.advanced ? { ...s.settings.advanced, ...patch.advanced } : s.settings.advanced,
          update: patch.update ? { ...s.settings.update, ...patch.update } : s.settings.update,
        },
      })),

      resetSettings: () => set({ settings: defaultSettings() }),

      updateUISettings: (patch) => set((s) => ({ ui: { ...s.ui, ...patch } })),

      showToast: (text, kind = 'info') => {
        const id = uid()
        set((s) => ({ ui: { ...s.ui, toast: { id, text, kind } } }))
        setTimeout(() => {
          const cur = get().ui.toast
          if (cur?.id === id) set((s) => ({ ui: { ...s.ui, toast: null } }))
        }, 2600)
      },

      createDocument: (title, content = '') => {
        const now = Date.now()
        const doc: Document = {
          id: uid(),
          title: title || '未命名文档',
          content,
          createdAt: now,
          updatedAt: now,
          wordCount: countWords(content),
        }
        set((s) => ({
          documents: [doc, ...s.documents],
          ui: { ...s.ui, activeDocId: doc.id, toast: { id: uid(), text: '文档已创建', kind: 'success' } },
          lastCheckedPrefix: '',
          suggestions: [],
        }))
        return doc.id
      },

      updateDocument: (id, content) => set((s) => ({
        documents: s.documents.map((d) => d.id === id
          ? { ...d, content, updatedAt: Date.now(), wordCount: countWords(content) }
          : d),
        saveStatus: 'saving',
      })),

      renameDocument: (id, title) => set((s) => ({
        documents: s.documents.map((d) => d.id === id ? { ...d, title, updatedAt: Date.now() } : d),
      })),

      deleteDocument: (id) => set((s) => {
        const docs = s.documents.filter((d) => d.id !== id)
        const nextId = docs[0]?.id ?? null
        return {
          documents: docs,
          versions: s.versions.filter((v) => v.docId !== id),
          chats: { ...s.chats, [id]: undefined } as Record<string, ChatMessage[]>,
          suggestions: [],
          lastCheckedPrefix: '',
          ui: { ...s.ui, activeDocId: nextId },
        }
      }),

      setActiveDocument: (id) => set((s) => ({
        ui: { ...s.ui, activeDocId: id },
        suggestions: [],
        lastCheckedPrefix: '',
        lastCheckAt: null,
      })),

      createVersion: (docId, content, reason, title) => {
        const max = get().settings.history.maxSnapshots
        set((s) => {
          const mine = s.versions.filter((v) => v.docId === docId)
          const version: Version = {
            id: uid(), docId,
            title: title || s.documents.find((d) => d.id === docId)?.title || '未命名文档',
            content, createdAt: Date.now(), reason,
            wordCount: countWords(content),
          }
          const keep = [...mine, version].sort((a, b) => b.createdAt - a.createdAt).slice(0, max)
          const keepIds = new Set(keep.map((v) => v.id))
          return { versions: [...s.versions.filter((v) => v.docId !== docId), ...keep].filter((v) => keepIds.has(v.id)) }
        })
      },

      deleteVersion: (id) => set((s) => ({ versions: s.versions.filter((v) => v.id !== id) })),

      restoreVersion: (id) => {
        const v = get().versions.find((x) => x.id === id)
        if (!v) return null
        get().createVersion(v.docId, get().documents.find((d) => d.id === v.docId)?.content || '', 'before-restore')
        set((s) => ({
          documents: s.documents.map((d) => d.id === v.docId
            ? { ...d, content: v.content, updatedAt: Date.now(), wordCount: countWords(v.content) }
            : d),
          suggestions: [],
          lastCheckedPrefix: '',
        }))
        return v.content
      },

      addChatMessage: (docId, msg) => {
        const id = uid()
        set((s) => ({
          chats: {
            ...s.chats,
            [docId]: [...(s.chats[docId] || []), { ...msg, id, createdAt: Date.now() }],
          },
        }))
        return id
      },

      updateChatMessage: (docId, id, patch) => set((s) => ({
        chats: {
          ...s.chats,
          [docId]: (s.chats[docId] || []).map((m) => m.id === id ? { ...m, ...patch } : m),
        },
      })),

      clearChat: (docId) => set((s) => ({ chats: { ...s.chats, [docId]: [] } })),

      setSuggestions: (suggestions) => set({ suggestions }),
      removeSuggestions: (ids) => set((s) => ({ suggestions: s.suggestions.filter((x) => !ids.includes(x.id)) })),

      setCheckState: (prefix, at, log) => set((s) => ({
        lastCheckedPrefix: prefix,
        lastCheckAt: at,
        checkLogs: log ? [log, ...s.checkLogs].slice(0, 100) : s.checkLogs,
      })),

      addCheckLog: (log) => set((s) => ({ checkLogs: [log, ...s.checkLogs].slice(0, 100) })),
      setSaveStatus: (saveStatus) => set({ saveStatus }),

      exportData: () => {
        const s = get()
        return JSON.stringify({
          app: 'auto-writing', version: 1, exportedAt: Date.now(),
          settings: s.settings, documents: s.documents, versions: s.versions,
          chats: s.chats, checkLogs: s.checkLogs,
        }, null, 2)
      },

      importData: (json) => {
        try {
          const data = JSON.parse(json)
          if (data.app !== 'auto-writing' || !Array.isArray(data.documents)) return false
          set((s) => ({
            settings: mergeSettings(data.settings),
            documents: data.documents,
            versions: Array.isArray(data.versions) ? data.versions : [],
            chats: data.chats && typeof data.chats === 'object' ? data.chats : {},
            checkLogs: Array.isArray(data.checkLogs) ? data.checkLogs : [],
            suggestions: [],
            lastCheckedPrefix: '',
            remoteRevision: s.remoteRevision + 1,
            ui: { ...s.ui, activeDocId: data.documents[0]?.id ?? null },
          }))
          return true
        } catch {
          return false
        }
      },

      getSyncPayload: () => {
        const s = get()
        // API 密钥属设备本地配置，不跨端同步；时间戳取最近一次同步时间，避免每次 push 都覆盖对方设置
        const safe = {
          ...s.settings,
          ai: { ...s.settings.ai, apiKey: '' },
          sync: { ...s.settings.sync, apiKey: '' },
        }
        return {
          settings: { ...safe, __syncedAt: s.settings.sync.lastSyncAt || 0 },
          documents: s.documents,
          versions: s.versions,
          checkLogs: s.checkLogs,
          chats: s.chats,
        }
      },

      applySyncPayload: (p) => set((s) => {
        const docs = Array.isArray(p.documents) && p.documents.length ? p.documents as typeof s.documents : s.documents
        const fromRemote = p.settings ? mergeSettings(p.settings) : s.settings
        const settings = {
          ...fromRemote,
          ai: { ...fromRemote.ai, apiKey: fromRemote.ai.apiKey || s.settings.ai.apiKey },
          sync: { ...fromRemote.sync, apiKey: fromRemote.sync.apiKey || s.settings.sync.apiKey, lastSyncAt: Date.now() },
        }
        return {
          settings,
          documents: docs,
          versions: Array.isArray(p.versions) ? p.versions as typeof s.versions : s.versions,
          checkLogs: Array.isArray(p.checkLogs) ? p.checkLogs as typeof s.checkLogs : s.checkLogs,
          chats: p.chats && typeof p.chats === 'object' ? p.chats as typeof s.chats : s.chats,
          suggestions: [],
          lastCheckedPrefix: '',
          remoteRevision: s.remoteRevision + 1,
          ui: { ...s.ui, activeDocId: docs.some((d) => d.id === s.ui.activeDocId) ? s.ui.activeDocId : docs[0]?.id ?? null },
        }
      }),
    }),
    {
      name: 'auto-writing-storage-v1',
      storage: desktopStateStorage(),
      // 桌面端需等 prepareDesktopState 异步读完文件后再水合，避免用默认值覆盖
      skipHydration: typeof window !== 'undefined' && !!window.awDesktop?.storeRead,
      partialize: (s) => ({
        settings: s.settings,
        documents: s.documents,
        versions: s.versions,
        chats: s.chats,
        checkLogs: s.checkLogs,
        ui: {
          ...s.ui,
          toast: null,
        },
      }),
      merge: (persisted, current) => {
        const p = (persisted || {}) as Partial<AppState>
        return {
          ...current,
          ...p,
          settings: mergeSettings(p.settings),
          ui: {
            ...current.ui, ...(p.ui || {}), toast: null, settingsOpen: false,
            leftOpen: window.innerWidth >= 1024 ? (p.ui?.leftOpen ?? true) : false,
            rightOpen: window.innerWidth >= 1024 ? (p.ui?.rightOpen ?? true) : false,
          },
          documents: p.documents?.length ? p.documents : current.documents,
        }
      },
    },
  ),
)
