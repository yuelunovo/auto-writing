/** 全局类型定义 */

export type Lang = 'zh' | 'en'
export type Theme = 'dark' | 'light' | 'system'
export type CheckCategory =
  | 'grammar'
  | 'sentence'
  | 'wording'
  | 'punctuation'
  | 'style'
  | 'fluency'
  | 'consistency'
  | 'logic'
  | 'academic'

export type Severity = 'low' | 'medium' | 'high'

export interface AIProvider {
  id: string
  name: string
  baseUrl: string
  defaultModel: string
}

export interface AISettings {
  /** local = 内置离线检查器；custom = 用户自配 OpenAI 兼容接口 */
  mode: 'local' | 'custom'
  providerId: string
  baseUrl: string
  apiKey: string
  model: string
  temperature: number
  maxTokens: number
  topP: number
  timeoutSec: number
  checkSystemPrompt: string
  chatSystemPrompt: string
  streamResponses: boolean
  retryOnError: number
}

export interface CheckSettings {
  enabled: boolean
  intervalSec: number
  /** 只检查新增内容 / 检查全文 */
  scope: 'delta' | 'full'
  minChars: number
  maxIssuesPerCheck: number
  categories: Record<CheckCategory, boolean>
  severityThreshold: Severity
  strictness: 'lenient' | 'normal' | 'strict'
  autoCheckOnPause: boolean
  pauseWhileTypingMs: number
  skipCodeBlocks: boolean
  skipMath: boolean
  cooldownSec: number
  keepResolvedHistory: boolean
}

export interface ShortcutSettings {
  acceptCurrent: string
  rejectCurrent: string
  acceptAll: string
  rejectAll: string
  toggleLeft: string
  toggleRight: string
  saveVersion: string
  focusChat: string
  /** 立即发起一次 AI 检查（忽略自动检查开关与冷却，按全文检查） */
  runCheck: string
}

export interface AppearanceSettings {
  theme: Theme
  language: Lang
  fontFamily: 'sans' | 'serif' | 'mono'
  fontSize: number
  lineHeight: number
  editorWidth: 'narrow' | 'normal' | 'wide' | 'full'
  showToolbarLabels: boolean
  compactToolbar: boolean
  accentColor: 'indigo' | 'violet' | 'emerald' | 'rose' | 'amber'
  paperTexture: boolean
  focusMode: boolean
}

export interface EditorSettings {
  spellcheck: boolean
  autoPairMarkdown: boolean
  showWordCount: boolean
  showLineNumbers: boolean
  tabSize: number
  smartQuotes: boolean
  autoSaveSec: number
  defaultMode: 'wysiwyg' | 'source'
  livePreview: boolean
  mathEnabled: boolean
  tableEnabled: boolean
  taskListEnabled: boolean
  highlightEnabled: boolean
}

export interface HistorySettings {
  autoSnapshot: boolean
  snapshotIntervalMin: number
  maxSnapshots: number
  snapshotOnManualSave: boolean
  showDiffPreview: boolean
}

export interface ChatSettings {
  sendWithEnter: boolean
  includeDocContext: boolean
  contextCharLimit: number
  showQuickActions: boolean
  saveChatHistory: boolean
  insertWithSource: boolean
}

export interface SyncSettings {
  enabled: boolean
  endpoint: string
  apiKey: string
  deviceId: string
  autoPullSec: number
  lastSyncAt: number | null
}

export interface AdvancedSettings {
  debugMode: boolean
  devTools: boolean
  exportIncludeMeta: boolean
  confirmBeforeDelete: boolean
  decreaseMotion: boolean
  localeFallback: boolean
}

export interface UpdateSettings {
  /** 启动时和每隔一段时间自动检查 GitHub Release */
  autoCheck: boolean
  checkIntervalH: number
  /** 发现新版本后自动下载并静默安装，全程无需用户操作 */
  autoInstall: boolean
}

export interface OTAAsset {
  name: string
  size: number
  url: string
}

export interface OTACheckResult {
  ok: boolean
  available: boolean
  version: string
  current: string
  notes?: string
  pageUrl?: string
  publishedAt?: string | null
  asset?: OTAAsset | null
  reason?: string
  error?: string
}

export interface OTADownloadResult {
  ok: boolean
  file?: { path: string; size: number; name: string }
  error?: string
}

export interface OTAProgress {
  received: number
  total: number
  percent: number
}

export interface DesktopAPI {
  isElectron: boolean
  platform: () => Promise<string>
  version: () => Promise<string>
  openExternal: (url: string) => Promise<void>
  selectFile: () => Promise<string | null>
  storeRead: () => Promise<string | null>
  storeWrite: (value: string) => Promise<boolean>
  ota: {
    check: () => Promise<OTACheckResult>
    download: (info: OTACheckResult) => Promise<OTADownloadResult>
    install: (file: { path: string }) => Promise<{ ok: boolean; error?: string; external?: boolean }>
    reveal: (filePath: string) => Promise<{ ok: boolean }>
    onProgress: (cb: (p: OTAProgress) => void) => () => void
  }
}

export interface Settings {
  ai: AISettings
  check: CheckSettings
  shortcuts: ShortcutSettings
  appearance: AppearanceSettings
  editor: EditorSettings
  history: HistorySettings
  chat: ChatSettings
  sync: SyncSettings
  advanced: AdvancedSettings
  update: UpdateSettings
}

export interface Suggestion {
  id: string
  from: number
  to: number
  original: string
  replacement: string
  category: CheckCategory
  severity: Severity
  /** 简短说明（气泡顶部的理由） */
  message: string
  /** 详细说明：为什么要改、改后好在哪里（可选） */
  reason?: string
  /** 其他可选改写方案，不含 replacement 本身；用户可在气泡里挑一个应用 */
  alternatives?: string[]
  createdAt: number
}

export interface Document {
  id: string
  title: string
  content: string
  createdAt: number
  updatedAt: number
  wordCount: number
}

export interface Version {
  id: string
  docId: string
  title: string
  content: string
  createdAt: number
  reason: 'auto' | 'manual' | 'before-restore'
  wordCount: number
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  createdAt: number
  pending?: boolean
  error?: boolean
}

export interface CheckLog {
  id: string
  docId: string
  at: number
  charCount: number
  issueCount: number
  provider: string
  durationMs: number
}

export interface UISettings {
  leftOpen: boolean
  rightOpen: boolean
  settingsOpen: boolean
  sourceMode: boolean
  focusMode: boolean
  activeDocId: string | null
  activeTab: 'versions' | 'documents'
  toast: { id: string; text: string; kind: 'info' | 'success' | 'error' } | null
}
