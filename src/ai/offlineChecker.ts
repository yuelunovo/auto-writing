import type { CheckCategory, CheckSettings, Lang, Severity } from '../types'

export interface RawIssue {
  start: number
  end: number
  original: string
  replacement: string
  category: CheckCategory
  severity: Severity
  message: string
  /** 详细说明：为什么要改、改后好在哪里 */
  reason?: string
  /** 其他可选改写方案，不含 replacement 本身 */
  alternatives?: string[]
}

type Rule = {
  pattern: RegExp
  category: CheckCategory
  severity: Severity
  replacement: string | ((m: RegExpExecArray) => string)
  message: { zh: string; en: string }
}

const ZH_RULES: Rule[] = [
  { pattern: /的的|了了|是是|在在|和和|把把|被被|对对|与与/g, category: 'wording', severity: 'medium', replacement: (m) => m[0][0], message: { zh: '助词重复，删去一个即可', en: 'Repeated particle — remove one' } },
  { pattern: /非常非常|特别特别|十分十分|极其极其|很很|更加更加|稍微稍微/g, category: 'wording', severity: 'medium', replacement: (m) => m[0].slice(0, 2), message: { zh: '程度副词重复，保留一个', en: 'Repeated adverb — keep one' } },
  { pattern: /帐号/g, category: 'wording', severity: 'low', replacement: '账号', message: { zh: '规范写法为「账号」', en: 'Use the standard form「账号」' } },
  { pattern: /按装/g, category: 'wording', severity: 'medium', replacement: '安装', message: { zh: '错别字：应为「安装」', en: 'Typo: should be「安装」' } },
  { pattern: /松驰/g, category: 'wording', severity: 'medium', replacement: '松弛', message: { zh: '错别字：应为「松弛」', en: 'Typo: should be「松弛」' } },
  { pattern: /甘败下风/g, category: 'wording', severity: 'medium', replacement: '甘拜下风', message: { zh: '成语误写：应为「甘拜下风」', en: 'Idiom typo: should be「甘拜下风」' } },
  { pattern: /一愁莫展/g, category: 'wording', severity: 'medium', replacement: '一筹莫展', message: { zh: '成语误写：应为「一筹莫展」', en: 'Idiom typo: should be「一筹莫展」' } },
  { pattern: /再接再励/g, category: 'wording', severity: 'medium', replacement: '再接再厉', message: { zh: '成语误写：应为「再接再厉」', en: 'Idiom typo: should be「再接再厉」' } },
  { pattern: /迫不急待/g, category: 'wording', severity: 'medium', replacement: '迫不及待', message: { zh: '成语误写：应为「迫不及待」', en: 'Idiom typo: should be「迫不及待」' } },
  { pattern: /一如继往/g, category: 'wording', severity: 'medium', replacement: '一如既往', message: { zh: '成语误写：应为「一如既往」', en: 'Idiom typo: should be「一如既往」' } },
  { pattern: /凯旋归来|凯旋而归/g, category: 'wording', severity: 'medium', replacement: '凯旋', message: { zh: '「凯旋」已含归来之意，语义重复', en: '「凯旋」already means returning in triumph' } },
  { pattern: /亲眼目睹/g, category: 'wording', severity: 'low', replacement: '目睹', message: { zh: '「目睹」已含亲眼之意', en: '「目睹」already implies seeing in person' } },
  { pattern: /免费赠送/g, category: 'wording', severity: 'low', replacement: '赠送', message: { zh: '「赠送」本身即免费', en: '「赠送」already means free' } },
  { pattern: /大约(\d|[一二三四五六七八九十百千万两])[^\n，。；]{0,8}左右/g, category: 'wording', severity: 'medium', replacement: (m) => m[0].replace('大约', '').replace('左右', ''), message: { zh: '「大约」与「左右」语义重复', en: '「大约」and「左右」are redundant together' } },
  { pattern: /[,]/g, category: 'punctuation', severity: 'low', replacement: '，', message: { zh: '中文语境建议使用全角逗号', en: 'Use a full-width comma in Chinese' } },
  { pattern: /[;]/g, category: 'punctuation', severity: 'low', replacement: '；', message: { zh: '中文语境建议使用全角分号', en: 'Use a full-width semicolon in Chinese' } },
  { pattern: /[!]/g, category: 'punctuation', severity: 'low', replacement: '！', message: { zh: '中文语境建议使用全角感叹号', en: 'Use a full-width exclamation mark in Chinese' } },
  { pattern: /[?]/g, category: 'punctuation', severity: 'low', replacement: '？', message: { zh: '中文语境建议使用全角问号', en: 'Use a full-width question mark in Chinese' } },
  { pattern: /，，|。。|；；|！！|？？/g, category: 'punctuation', severity: 'medium', replacement: (m) => m[0][0], message: { zh: '标点重复', en: 'Repeated punctuation' } },
  { pattern: /的地得/g, category: 'grammar', severity: 'medium', replacement: '的', message: { zh: '「的地得」连用，请按语法区分', en: 'Three structural particles in a row — check usage' } },
  { pattern: /\[([^\]\n]{1,80})\]\(\)/g, category: 'grammar', severity: 'medium', replacement: (m) => m[1], message: { zh: 'Markdown 链接地址为空', en: 'Empty Markdown link target' } },
]

const EN_RULES: Rule[] = [
  { pattern: /\bteh\b/gi, category: 'grammar', severity: 'high', replacement: 'the', message: { zh: '拼写错误：应为 the', en: 'Typo: should be "the"' } },
  { pattern: /\brecieve\b/gi, category: 'grammar', severity: 'high', replacement: 'receive', message: { zh: '拼写错误：应为 receive', en: 'Typo: should be "receive"' } },
  { pattern: /\boccured\b/gi, category: 'grammar', severity: 'high', replacement: 'occurred', message: { zh: '拼写错误：应为 occurred', en: 'Typo: should be "occurred"' } },
  { pattern: /\bdefinately\b/gi, category: 'grammar', severity: 'high', replacement: 'definitely', message: { zh: '拼写错误：应为 definitely', en: 'Typo: should be "definitely"' } },
  { pattern: /\bseperate\b/gi, category: 'grammar', severity: 'high', replacement: 'separate', message: { zh: '拼写错误：应为 separate', en: 'Typo: should be "separate"' } },
  { pattern: /\badress\b/gi, category: 'grammar', severity: 'high', replacement: 'address', message: { zh: '拼写错误：应为 address', en: 'Typo: should be "address"' } },
  { pattern: /\bbecuase\b/gi, category: 'grammar', severity: 'high', replacement: 'because', message: { zh: '拼写错误：应为 because', en: 'Typo: should be "because"' } },
  { pattern: /\buntill\b/gi, category: 'grammar', severity: 'high', replacement: 'until', message: { zh: '拼写错误：应为 until', en: 'Typo: should be "until"' } },
  { pattern: /\bwich\b/gi, category: 'grammar', severity: 'high', replacement: 'which', message: { zh: '拼写错误：应为 which', en: 'Typo: should be "which"' } },
  { pattern: /\bthier\b/gi, category: 'grammar', severity: 'high', replacement: 'their', message: { zh: '拼写错误：应为 their', en: 'Typo: should be "their"' } },
  { pattern: /\bfreind\b/gi, category: 'grammar', severity: 'high', replacement: 'friend', message: { zh: '拼写错误：应为 friend', en: 'Typo: should be "friend"' } },
  { pattern: /\benviroment\b/gi, category: 'grammar', severity: 'high', replacement: 'environment', message: { zh: '拼写错误：应为 environment', en: 'Typo: should be "environment"' } },
  { pattern: /\bgovement\b/gi, category: 'grammar', severity: 'high', replacement: 'government', message: { zh: '拼写错误：应为 government', en: 'Typo: should be "government"' } },
  { pattern: /\bsuccesful\b/gi, category: 'grammar', severity: 'high', replacement: 'successful', message: { zh: '拼写错误：应为 successful', en: 'Typo: should be "successful"' } },
  { pattern: /\btommorow\b/gi, category: 'grammar', severity: 'high', replacement: 'tomorrow', message: { zh: '拼写错误：应为 tomorrow', en: 'Typo: should be "tomorrow"' } },
  { pattern: /\btruely\b/gi, category: 'grammar', severity: 'high', replacement: 'truly', message: { zh: '拼写错误：应为 truly', en: 'Typo: should be "truly"' } },
  { pattern: /\bwritting\b/gi, category: 'grammar', severity: 'high', replacement: 'writing', message: { zh: '拼写错误：应为 writing', en: 'Typo: should be "writing"' } },
  { pattern: /\balot\b/gi, category: 'wording', severity: 'medium', replacement: 'a lot', message: { zh: '应写作 a lot', en: 'Write as two words: "a lot"' } },
  { pattern: /\b(could|should|would) of\b/gi, category: 'grammar', severity: 'high', replacement: (m) => `${m[1]} have`, message: { zh: '应为 have，而非 of', en: 'Use "have", not "of"' } },
  { pattern: /\ba ([aeiouAEIOU])/g, category: 'grammar', severity: 'medium', replacement: (m) => `an ${m[1]}`, message: { zh: '元音前应使用 an', en: 'Use "an" before a vowel sound' } },
  { pattern: /\b(\w+)\s+\1\b/gi, category: 'wording', severity: 'medium', replacement: (m) => m[1], message: { zh: '重复单词', en: 'Repeated word' } },
  { pattern: / {2,}/g, category: 'style', severity: 'low', replacement: ' ', message: { zh: '存在多余空格', en: 'Extra spaces' } },
  { pattern: /\s+([,.!?;:])/g, category: 'punctuation', severity: 'low', replacement: (m) => m[1], message: { zh: '标点前不应有空格', en: 'No space before punctuation' } },
  { pattern: /,,|!!|\?\?|\.\.\.\./g, category: 'punctuation', severity: 'medium', replacement: (m) => m[0].slice(0, m[0].length === 4 ? 3 : 1), message: { zh: '标点重复', en: 'Repeated punctuation' } },
]

function maskProtected(text: string, settings: CheckSettings): string {
  if (!settings.skipCodeBlocks && !settings.skipMath) return text
  const chars = text.split('')
  const blank = (from: number, to: number) => {
    for (let i = from; i < to; i++) if (chars[i] !== '\n') chars[i] = ' '
  }
  if (settings.skipCodeBlocks) {
    const re = /```[\s\S]*?```|`[^`\n]*`/g
    let m: RegExpExecArray | null
    while ((m = re.exec(text))) blank(m.index, m.index + m[0].length)
  }
  if (settings.skipMath) {
    const re = /\$\$[\s\S]*?\$\$|\$[^$\n]*\$/g
    let m: RegExpExecArray | null
    while ((m = re.exec(text))) blank(m.index, m.index + m[0].length)
  }
  return chars.join('')
}

const SEV_RANK: Record<Severity, number> = { low: 0, medium: 1, high: 2 }

export function offlineCheck(text: string, check: CheckSettings, lang: Lang): RawIssue[] {
  const masked = maskProtected(text, check)
  const rules = [...ZH_RULES, ...EN_RULES]
  const issues: RawIssue[] = []

  for (const rule of rules) {
    if (!check.categories[rule.category]) continue
    if (SEV_RANK[rule.severity] < SEV_RANK[check.severityThreshold]) continue
    rule.pattern.lastIndex = 0
    let m: RegExpExecArray | null
    let guard = 0
    while ((m = rule.pattern.exec(masked)) !== null && guard++ < 200) {
      const original = text.slice(m.index, m.index + m[0].length)
      if (original.trim() === '') { rule.pattern.lastIndex++; continue }
      const replacement = typeof rule.replacement === 'function' ? rule.replacement(m) : rule.replacement
      if (!replacement || replacement === original) { rule.pattern.lastIndex++; continue }
      issues.push({
        start: m.index,
        end: m.index + m[0].length,
        original,
        replacement,
        category: rule.category,
        severity: rule.severity,
        message: rule.message[lang],
      })
    }
  }

  // 超长句检测（流畅度）
  if (check.categories.fluency && SEV_RANK.medium >= SEV_RANK[check.severityThreshold]) {
    const limit = check.strictness === 'strict' ? 80 : check.strictness === 'lenient' ? 160 : 120
    const segments = masked.split(/(?<=[。！？.!?\n])/)
    let cursor = 0
    for (const seg of segments) {
      if (seg.replace(/\s/g, '').length > limit) {
        const at = cursor + seg.search(/\S/)
        issues.push({
          start: at,
          end: cursor + seg.trimEnd().length,
          original: text.slice(at, cursor + seg.trimEnd().length),
          replacement: text.slice(at, cursor + seg.trimEnd().length),
          category: 'fluency',
          severity: 'low',
          message: lang === 'zh' ? '句子过长，建议拆分为两句' : 'Long sentence — consider splitting it',
        })
      }
      cursor += seg.length
    }
  }

  // 去除重叠，保留更严重的一个
  issues.sort((a, b) => a.start - b.start || SEV_RANK[b.severity] - SEV_RANK[a.severity])
  const kept: RawIssue[] = []
  for (const issue of issues) {
    if (kept.some((k) => issue.start < k.end && k.start < issue.end)) continue
    kept.push(issue)
  }
  // 超长句的 replacement 与原文相同，标记为仅提示（无法一键替换）
  return kept.slice(0, check.maxIssuesPerCheck)
}

export function isAdvisory(issue: RawIssue): boolean {
  return issue.replacement === issue.original
}
