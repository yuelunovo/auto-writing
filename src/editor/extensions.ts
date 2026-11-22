import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { Mathematics } from '@tiptap/extension-mathematics'
import Placeholder from '@tiptap/extension-placeholder'
import Highlight from '@tiptap/extension-highlight'
import TextAlign from '@tiptap/extension-text-align'
import Typography from '@tiptap/extension-typography'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import { TableKit } from '@tiptap/extension-table'
import Image from '@tiptap/extension-image'
import { SuggestionExtension } from './suggestionPlugin'
import type { Settings } from '../types'

export function buildExtensions(settings: Settings, placeholder: string) {
  const { editor: e } = settings
  const list = [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4] },
      link: { openOnClick: false, autolink: true, HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer' } },
      underline: {},
      codeBlock: { HTMLAttributes: { class: 'aw-code-block' } },
    }),
    Markdown.configure({
      indentation: { style: e.tabSize > 0 ? 'space' : 'tab', size: Math.max(1, e.tabSize) },
    }),
    Placeholder.configure({ placeholder, showOnlyCurrent: false }),
    SuggestionExtension,
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Typography.configure({ openDoubleQuote: false, closeDoubleQuote: false, openSingleQuote: false, closeSingleQuote: false }),
  ] as any[]

  if (e.mathEnabled) {
    list.push(Mathematics.configure({
      katexOptions: { throwOnError: false, strict: false, output: 'htmlAndMathml' },
    }))
  }
  if (e.highlightEnabled) list.push(Highlight.configure({ multicolor: false }))
  if (e.taskListEnabled) list.push(TaskList, TaskItem.configure({ nested: true }))
  if (e.tableEnabled) list.push(TableKit.configure({ table: { resizable: true } }))
  list.push(Image.configure({ inline: false, allowBase64: true }))
  return list
}
