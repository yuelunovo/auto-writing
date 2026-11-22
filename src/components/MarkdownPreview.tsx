import { useEffect } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import { buildExtensions } from '../editor/extensions'
import type { Settings } from '../types'

interface Props {
  source: string
  settings: Settings
}

export default function MarkdownPreview({ source, settings }: Props) {
  const editor = useEditor({
    extensions: buildExtensions(settings, ''),
    content: source || ' ',
    contentType: 'markdown',
    editable: false,
    editorProps: { attributes: { class: 'aw-preview-body' } },
  })

  useEffect(() => {
    if (!editor) return
    editor.commands.setContent(source || ' ', { contentType: 'markdown', emitUpdate: false })
  }, [source, editor])

  return (
    <div className="aw-preview-pane">
      <EditorContent editor={editor} />
    </div>
  )
}
