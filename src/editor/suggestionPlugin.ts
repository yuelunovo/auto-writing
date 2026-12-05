import { Extension, type Editor } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { Suggestion } from '../types'

declare module '@tiptap/core' {
  interface Storage {
    autoWritingSuggestion?: { skipProtected: { code: boolean; math: boolean } }
  }
}

export interface SuggestionState {
  suggestions: Suggestion[]
}

export const suggestionPluginKey = new PluginKey<SuggestionState>('autoWritingSuggestions')

type Meta =
  | { type: 'set'; suggestions: Suggestion[] }
  | { type: 'remove'; ids: string[] }
  | { type: 'clear' }

function buildDecorations(suggestions: Suggestion[], doc: PMNode): DecorationSet {
  const docSize = doc.content.size
  const decorations: Decoration[] = []
  for (const s of suggestions) {
    if (s.from < 0 || s.to > docSize || s.from >= s.to) continue
    decorations.push(Decoration.inline(s.from, s.to, {
      class: `aw-suggestion aw-suggestion--${s.severity} aw-suggestion--cat-${s.category}`,
      'data-suggestion-id': s.id,
      'data-suggestion-kind': 'original',
      title: s.message,
    }))
    if (s.replacement !== s.original) {
      const widget = Decoration.widget(s.to, () => {
        const span = document.createElement('span')
        span.className = 'aw-suggestion-fix'
        span.setAttribute('data-suggestion-id', s.id)
        span.setAttribute('data-suggestion-kind', 'replacement')
        span.setAttribute('title', s.message)
        span.contentEditable = 'false'
        const arrow = document.createElement('span')
        arrow.className = 'aw-suggestion-arrow'
        arrow.textContent = '→'
        const text = document.createElement('span')
        text.className = 'aw-suggestion-fix-text'
        text.textContent = s.replacement
        span.append(arrow, text)
        return span
      }, { side: 1, key: `fix-${s.id}`, ignoreSelection: true })
      decorations.push(widget)
    }
  }
  return DecorationSet.create(doc, decorations)
}

export const SuggestionExtension = Extension.create({
  name: 'autoWritingSuggestion',

  addProseMirrorPlugins() {
    return [
      new Plugin<SuggestionState>({
        key: suggestionPluginKey,
        state: {
          init: () => ({ suggestions: [] }),
          apply(tr, prev, _oldState, newState) {
            let suggestions = prev.suggestions
            if (tr.docChanged && suggestions.length) {
              suggestions = suggestions.map((s) => ({
                ...s,
                from: tr.mapping.map(s.from),
                to: tr.mapping.map(s.to),
              }))
            }
            const meta = tr.getMeta(suggestionPluginKey) as Meta | undefined
            if (meta?.type === 'set') suggestions = meta.suggestions
            else if (meta?.type === 'remove') {
              const ids = new Set(meta.ids)
              suggestions = suggestions.filter((s) => !ids.has(s.id))
            } else if (meta?.type === 'clear') suggestions = []

            const size = newState.doc.content.size
            return {
              suggestions: suggestions.filter((s) => s.from >= 0 && s.to <= size && s.from < s.to),
            }
          },
        },
        props: {
          decorations(state) {
            const st = suggestionPluginKey.getState(state)
            if (!st || !st.suggestions.length) return DecorationSet.empty
            return buildDecorations(st.suggestions, state.doc)
          },
          handleClick(_view, pos, event) {
            const st = suggestionPluginKey.getState(_view.state)
            if (!st) return false
            const hit = st.suggestions.find((s) => pos >= s.from - 1 && pos <= s.to + 1)
            if (hit) {
              const custom = new CustomEvent('aw:suggestion-click', { detail: hit })
              ;(custom as CustomEvent & { sourceEvent?: MouseEvent }).sourceEvent = event as MouseEvent
              window.dispatchEvent(custom)
            }
            return false
          },
        },
      }),
    ]
  },
})

export function getSuggestions(editor: Editor | null): Suggestion[] {
  if (!editor) return []
  return suggestionPluginKey.getState(editor.state)?.suggestions ?? []
}

export function setEditorSuggestions(editor: Editor | null, suggestions: Suggestion[]): void {
  if (!editor) return
  editor.view.dispatch(
    editor.state.tr.setMeta(suggestionPluginKey, { type: 'set', suggestions } as Meta),
  )
}

export function clearEditorSuggestions(editor: Editor | null): void {
  if (!editor) return
  editor.view.dispatch(editor.state.tr.setMeta(suggestionPluginKey, { type: 'clear' } as Meta))
}

export function findSuggestionAt(editor: Editor | null, pos: number): Suggestion | null {
  if (!editor) return null
  const list = getSuggestions(editor)
  if (!list.length) return null
  const exact = list.find((s) => pos >= s.from && pos <= s.to)
  if (exact) return exact
  let best: Suggestion | null = null
  let bestDist = Infinity
  for (const s of list) {
    const d = pos < s.from ? s.from - pos : pos - s.to
    if (d < bestDist) { bestDist = d; best = s }
  }
  return bestDist <= 3 ? best : null
}

export function acceptSuggestions(
  editor: Editor | null,
  ids: string[],
  /** 按建议 id 指定要应用的改写方案；未指定的用 s.replacement */
  picks?: Record<string, string>,
): number {
  if (!editor || !ids.length) return 0
  const all = getSuggestions(editor)
  const targets = all.filter((s) => ids.includes(s.id))
  if (!targets.length) return 0
  const tr = editor.state.tr
  // 从后往前替换，避免位置漂移
  for (const s of [...targets].sort((a, b) => b.from - a.from)) {
    const text = picks?.[s.id] ?? s.replacement
    if (text === s.original) continue
    const from = Math.min(s.from, tr.doc.content.size)
    const to = Math.min(s.to, tr.doc.content.size)
    if (from < to) tr.insertText(text, from, to)
  }
  tr.setMeta(suggestionPluginKey, { type: 'remove', ids } as Meta)
  editor.view.dispatch(tr)
  return targets.length
}

export function rejectSuggestions(editor: Editor | null, ids: string[]): number {
  if (!editor || !ids.length) return 0
  const existing = new Set(getSuggestions(editor).map((s) => s.id))
  const valid = ids.filter((id) => existing.has(id))
  if (!valid.length) return 0
  editor.view.dispatch(
    editor.state.tr.setMeta(suggestionPluginKey, { type: 'remove', ids: valid } as Meta),
  )
  return valid.length
}

/** 正文纯文本 + 每个字符对应的 ProseMirror 位置 */
export interface TextMap {
  text: string
  positions: number[]
  /** 地图中每个字符是否属于可检查区域（代码块/公式已屏蔽） */
  mask: string
}

export function buildTextMap(editor: Editor | null): TextMap {
  if (!editor) return { text: '', positions: [], mask: '' }
  const positions: number[] = []
  let text = ''

  const walk = (node: { type: { name: string }; isText: boolean; text?: string | null; isTextblock: boolean; nodeSize: number; forEach: (cb: (n: any, offset: number) => void) => void }, pos: number): void => {
    if (node.isText) {
      const t = node.text ?? ''
      for (let i = 0; i < t.length; i++) positions.push(pos + i)
      text += t
      return
    }
    if (node.type.name === 'hardBreak') {
      positions.push(pos)
      text += '\n'
      return
    }
    if (node.isTextblock) {
      node.forEach((child, off) => walk(child, pos + 1 + off))
      positions.push(pos + node.nodeSize - 1)
      text += '\n'
      return
    }
    node.forEach((child, off) => walk(child, pos + 1 + off))
  }

  editor.state.doc.forEach((child, offset) => walk(child as any, offset))
  // 末尾块级换行不作为正文字符，避免续写时导致增量前缀失配
  while (text.endsWith('\n')) {
    text = text.slice(0, -1)
    positions.pop()
  }
  let mask = text
  const skip = editor.storage?.autoWritingSuggestion?.skipProtected as { code: boolean; math: boolean } | undefined
  if (skip?.code || skip?.math) {
    const chars = text.split('')
    const blank = (from: number, to: number) => {
      for (let i = from; i < to && i < chars.length; i++) if (chars[i] !== '\n') chars[i] = ' '
    }
    if (skip.code) {
      const re = /```[\s\S]*?```|`[^`\n]*`/g
      let m: RegExpExecArray | null
      while ((m = re.exec(text))) blank(m.index, m.index + m[0].length)
    }
    if (skip.math) {
      const re = /\$\$[\s\S]*?\$\$|\$[^$\n]*\$/g
      let m: RegExpExecArray | null
      while ((m = re.exec(text))) blank(m.index, m.index + m[0].length)
    }
    mask = chars.join('')
  }
  return { text, positions, mask }
}

export function setProtectedRanges(editor: Editor | null, code: boolean, math: boolean): void {
  if (!editor) return
  editor.storage.autoWritingSuggestion = { skipProtected: { code, math } }
}
