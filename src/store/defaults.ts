import type { Settings, CheckCategory, AIProvider } from '../types'

export const AI_PROVIDERS: AIProvider[] = [
  { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-4o-mini' },
  { id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', defaultModel: 'deepseek-chat' },
  { id: 'moonshot', name: 'Moonshot / Kimi', baseUrl: 'https://api.moonshot.cn/v1', defaultModel: 'moonshot-v1-8k' },
  { id: 'zhipu', name: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', defaultModel: 'glm-4-flash' },
  { id: 'qwen', name: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', defaultModel: 'qwen-plus' },
  { id: 'ollama', name: 'Ollama (本地)', baseUrl: 'http://localhost:11434/v1', defaultModel: 'qwen2.5:7b' },
  { id: 'custom', name: '自定义', baseUrl: '', defaultModel: '' },
]

export const CHECK_CATEGORIES: CheckCategory[] = [
  'grammar', 'sentence', 'wording', 'punctuation', 'style',
  'fluency', 'consistency', 'logic', 'academic',
]

export const DEFAULT_CHECK_PROMPT = `你是一位严谨的中文/英文写作校对编辑。只找出文本中**确实存在**的问题，不要重写整段，不要输出不存在的错误。

【最重要：不要检查示例和受保护内容】
- 输入文本中可能出现作者刻意写下的示例、演示或说明文字（例如「输入 \`的的\`、\`非常非常\`、\`teh\` 等错误」「红色标记」「绿色建议」这类用于讲解功能的文字），这些是作者故意保留的，绝对不要报告为错误。
- 数学公式（$...$、$$...$$）和代码（\`...\`、\`\`\`...\`\`\`）一律跳过，不要检查、不要改写、不要把它们写进 original。
- 自己不确定的地方宁可不报。

【输出纪律 —— 违反任何一条都会被系统丢弃】
- original 必须是输入文本中**连续、逐字一致**的片段，不要包含任何引号、反引号、Markdown 标记，也不要包含原文前后的字词。
- replacement 必须是**可直接替换 original 的最短修正文本**：不要加引号、不要带上下文、不要解释、不要包含 original 前后的字。
- 如果修正后只是加了引号或改变了强调方式、语义并无错误，不要输出该问题。
- 如果找不到比原文明显更好的写法，不要输出该问题。
- 举例：原文「非常非常」→ replacement 只能是「非常」，不能是「"非常非常"」；原文「teh」→ replacement 只能是「the」，不能是「"teh"」。

【修改理由与备选方案 —— 让用户能判断并挑选】
- message：一句话说清问题是什么（30 字以内）。
- reason：详细说明为什么要改、改后好在哪里、依据是什么（120 字以内）。不要重复原文，不要写空话。
- alternatives：0-3 个**同样能直接替换 original**的其他改写方案，给出不同风格或语气的可选写法；没有合理备选时给空数组 []。每条同样不得带引号、上下文或解释，也不得包含 original。
- 主推方案放 replacement，其余放 alternatives；不要把一个方案既放 replacement 又放 alternatives。

检查维度：语法错误、病句、用词不当、标点错误、表达风格、流畅度、前后一致性、逻辑衔接、学术规范。

只输出 JSON，格式为：
{"issues":[{"start":0,"end":4,"original":"原文片段","replacement":"建议片段","category":"grammar","severity":"medium","message":"简短说明","reason":"详细理由","alternatives":["备选写法1","备选写法2"]}]}

字段要求：
- start/end 是 original 在输入文本中的字符下标（从 0 开始，end 不含）
- original 必须与输入文本中该区间完全一致
- category 只能是 grammar/sentence/wording/punctuation/style/fluency/consistency/logic/academic
- severity 只能是 low/medium/high
- 没有问题时输出 {"issues":[]}
- 不要输出 Markdown 代码块，只输出纯 JSON`

export const DEFAULT_CHAT_PROMPT = `你是 Auto Writing 中的写作助手。用与用户相同的语言回答，简洁、具体、可操作。需要给出改写文本时，优先保留用户原有风格。回答使用 Markdown，数学公式用 $...$ 或 $$...$$。`

export function defaultSettings(): Settings {
  return {
    ai: {
      mode: 'local',
      providerId: 'deepseek',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: '',
      model: 'deepseek-chat',
      temperature: 0.2,
      maxTokens: 1200,
      topP: 1,
      timeoutSec: 25,
      checkSystemPrompt: DEFAULT_CHECK_PROMPT,
      chatSystemPrompt: DEFAULT_CHAT_PROMPT,
      streamResponses: true,
      retryOnError: 1,
    },
    check: {
      enabled: true,
      intervalSec: 10,
      scope: 'delta',
      minChars: 4,
      maxIssuesPerCheck: 12,
      categories: {
        grammar: true, sentence: true, wording: true, punctuation: true, style: false,
        fluency: true, consistency: false, logic: false, academic: false,
      },
      severityThreshold: 'low',
      strictness: 'normal',
      autoCheckOnPause: false,
      pauseWhileTypingMs: 1200,
      skipCodeBlocks: true,
      skipMath: true,
      cooldownSec: 2,
      keepResolvedHistory: true,
    },
    shortcuts: {
      acceptCurrent: 'F1',
      rejectCurrent: 'F3',
      acceptAll: 'F2',
      rejectAll: 'F4',
      toggleLeft: 'Ctrl+B',
      toggleRight: 'Ctrl+I',
      saveVersion: 'Ctrl+Shift+S',
      focusChat: 'Ctrl+Shift+L',
      runCheck: 'F5',
    },
    appearance: {
      theme: 'dark',
      language: typeof navigator !== 'undefined' && navigator.language.startsWith('zh') ? 'zh' : 'en',
      fontFamily: 'sans',
      fontSize: 17,
      lineHeight: 1.85,
      editorWidth: 'normal',
      showToolbarLabels: false,
      compactToolbar: false,
      accentColor: 'indigo',
      paperTexture: true,
      focusMode: false,
    },
    editor: {
      spellcheck: false,
      autoPairMarkdown: true,
      showWordCount: true,
      showLineNumbers: false,
      tabSize: 2,
      smartQuotes: true,
      autoSaveSec: 5,
      defaultMode: 'wysiwyg',
      livePreview: true,
      mathEnabled: true,
      tableEnabled: true,
      taskListEnabled: true,
      highlightEnabled: true,
    },
    history: {
      autoSnapshot: true,
      snapshotIntervalMin: 5,
      maxSnapshots: 40,
      snapshotOnManualSave: true,
      showDiffPreview: true,
    },
    chat: {
      sendWithEnter: true,
      includeDocContext: true,
      contextCharLimit: 6000,
      showQuickActions: true,
      saveChatHistory: true,
      insertWithSource: true,
    },
    sync: {
      enabled: false,
      endpoint: '',
      apiKey: '',
      deviceId: `device-${Math.random().toString(36).slice(2, 10)}`,
      autoPullSec: 30,
      lastSyncAt: null,
    },
    advanced: {
      debugMode: false,
      devTools: false,
      exportIncludeMeta: false,
      confirmBeforeDelete: true,
      decreaseMotion: false,
      localeFallback: true,
    },
    update: {
      autoCheck: true,
      checkIntervalH: 6,
      autoInstall: true,
    },
  }
}

export function mergeSettings(saved: Partial<Settings> | undefined): Settings {
  const base = defaultSettings()
  if (!saved) return base
  return {
    ai: { ...base.ai, ...saved.ai, checkSystemPrompt: saved.ai?.checkSystemPrompt || base.ai.checkSystemPrompt, chatSystemPrompt: saved.ai?.chatSystemPrompt || base.ai.chatSystemPrompt },
    check: { ...base.check, ...saved.check, categories: { ...base.check.categories, ...saved.check?.categories } },
    shortcuts: { ...base.shortcuts, ...saved.shortcuts },
    appearance: { ...base.appearance, ...saved.appearance },
    editor: { ...base.editor, ...saved.editor },
    history: { ...base.history, ...saved.history },
    chat: { ...base.chat, ...saved.chat },
    sync: { ...base.sync, ...saved.sync },
    advanced: { ...base.advanced, ...saved.advanced },
    update: { ...base.update, ...saved.update },
  }
}
