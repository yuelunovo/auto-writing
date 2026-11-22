import { useCallback } from 'react'
import type { Editor } from '@tiptap/react'
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, BookmarkPlus, ChevronDown,
  Code, Code2, Eraser, Eye, FileCode2, Highlighter, Image, Italic, Link2, List,
  ListChecks, ListOrdered, Minus, Quote, Redo2, Sigma, Strikethrough, Table2,
  Underline, Undo2, PanelLeft, PanelRight, Settings2,
} from 'lucide-react'
import type { Settings, UISettings } from '../types'

type TFunc = (key: string) => string

interface Props {
  editor: Editor | null
  settings: Settings
  ui: UISettings
  t: TFunc
  onToggleLeft: () => void
  onToggleRight: () => void
  onSettings: () => void
  onSaveVersion: () => void
}

export default function Toolbar({ editor, settings, ui, t, onToggleLeft, onToggleRight, onSettings, onSaveVersion }: Props) {
  const showLabel = settings.appearance.showToolbarLabels
  const compact = settings.appearance.compactToolbar

  const run = useCallback((fn: () => void) => { if (editor) fn() }, [editor])

  const Btn = ({
    icon: Icon, label, active, onClick, disabled,
  }: {
    icon: React.ComponentType<{ size?: number; strokeWidth?: number }>
    label: string
    active?: boolean
    onClick: () => void
    disabled?: boolean
  }) => (
    <button
      className={`aw-btn ${active ? 'active' : ''}`}
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled || !editor}
      type="button"
    >
      <Icon size={compact ? 14 : 16} strokeWidth={1.9} />
      {showLabel && <span className="text-[11px]">{label}</span>}
    </button>
  )

  const cmd = (name: string, args?: unknown[]) => run(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(editor as any)?.chain().focus()[name](...(args ?? [])).run()
  })

  const setLink = () => run(() => {
    const prev = editor?.getAttributes('link').href as string | undefined
    const url = window.prompt(t('toolbar.link'), prev || 'https://')
    if (url === null) return
    if (!url.trim()) {
      editor?.chain().focus().extendMarkRange('link').unsetLink().run()
    } else {
      editor?.chain().focus().extendMarkRange('link').setLink({ href: url.trim() }).run()
    }
  })

  const addImage = () => run(() => {
    const url = window.prompt(t('toolbar.image'), 'https://')
    if (url?.trim()) editor?.chain().focus().setImage({ src: url.trim() }).run()
  })

  return (
    <div className="flex items-center gap-0.5 h-11 px-2 sm:px-3 border-b overflow-x-auto overflow-y-hidden flex-none"
      style={{ borderColor: 'var(--border)', background: 'var(--bg-1)' }}>
      <Btn icon={Undo2} label={t('toolbar.undo')} onClick={() => cmd('undo')} disabled={!editor?.can().undo()} />
      <Btn icon={Redo2} label={t('toolbar.redo')} onClick={() => cmd('redo')} disabled={!editor?.can().redo()} />
      <span className="aw-divider" />

      <div className="relative group">
        <button className="aw-btn" title={t('toolbar.paragraph')} type="button" disabled={!editor}>
          <span className="text-[12px] w-9 text-left">
            {editor?.isActive('heading', { level: 1 }) ? 'H1'
              : editor?.isActive('heading', { level: 2 }) ? 'H2'
                : editor?.isActive('heading', { level: 3 }) ? 'H3'
                  : editor?.isActive('heading', { level: 4 }) ? 'H4' : 'P'}
          </span>
          <ChevronDown size={12} />
        </button>
        <div className="absolute left-0 top-full mt-1 z-40 hidden group-hover:block rounded-xl border p-1 min-w-[150px]"
          style={{ background: 'var(--bg-2)', borderColor: 'var(--border)', boxShadow: 'var(--shadow)' }}>
          {[0, 1, 2, 3, 4].map((level) => (
            <button key={level} type="button" className="aw-btn w-full justify-start"
              onClick={() => level === 0 ? cmd('setParagraph') : cmd('toggleHeading', [{ level }])}>
              <span className="text-xs">{level === 0 ? t('toolbar.paragraph') : `H${level}`}</span>
            </button>
          ))}
        </div>
      </div>
      <span className="aw-divider" />

      <Btn icon={Bold} label={t('toolbar.bold')} active={editor?.isActive('bold')} onClick={() => cmd('toggleBold')} />
      <Btn icon={Italic} label={t('toolbar.italic')} active={editor?.isActive('italic')} onClick={() => cmd('toggleItalic')} />
      <Btn icon={Underline} label={t('toolbar.underline')} active={editor?.isActive('underline')} onClick={() => cmd('toggleUnderline')} />
      <Btn icon={Strikethrough} label={t('toolbar.strike')} active={editor?.isActive('strike')} onClick={() => cmd('toggleStrike')} />
      {settings.editor.highlightEnabled && (
        <Btn icon={Highlighter} label={t('toolbar.highlight')} active={editor?.isActive('highlight')} onClick={() => cmd('toggleHighlight')} />
      )}
      <span className="aw-divider" />

      <Btn icon={AlignLeft} label={t('toolbar.alignLeft')} active={editor?.isActive({ textAlign: 'left' })} onClick={() => cmd('setTextAlign', ['left'])} />
      <Btn icon={AlignCenter} label={t('toolbar.alignCenter')} active={editor?.isActive({ textAlign: 'center' })} onClick={() => cmd('setTextAlign', ['center'])} />
      <Btn icon={AlignRight} label={t('toolbar.alignRight')} active={editor?.isActive({ textAlign: 'right' })} onClick={() => cmd('setTextAlign', ['right'])} />
      <Btn icon={AlignJustify} label={t('toolbar.alignJustify')} active={editor?.isActive({ textAlign: 'justify' })} onClick={() => cmd('setTextAlign', ['justify'])} />
      <span className="aw-divider" />

      <Btn icon={List} label={t('toolbar.bulletList')} active={editor?.isActive('bulletList')} onClick={() => cmd('toggleBulletList')} />
      <Btn icon={ListOrdered} label={t('toolbar.orderedList')} active={editor?.isActive('orderedList')} onClick={() => cmd('toggleOrderedList')} />
      {settings.editor.taskListEnabled && (
        <Btn icon={ListChecks} label={t('toolbar.taskList')} active={editor?.isActive('taskList')} onClick={() => cmd('toggleTaskList')} />
      )}
      <Btn icon={Quote} label={t('toolbar.blockquote')} active={editor?.isActive('blockquote')} onClick={() => cmd('toggleBlockquote')} />
      <span className="aw-divider" />

      <Btn icon={Code} label={t('toolbar.code')} active={editor?.isActive('code')} onClick={() => cmd('toggleCode')} />
      <Btn icon={Code2} label={t('toolbar.codeBlock')} active={editor?.isActive('codeBlock')} onClick={() => cmd('toggleCodeBlock')} />
      <Btn icon={Link2} label={t('toolbar.link')} active={editor?.isActive('link')} onClick={setLink} />
      {settings.editor.tableEnabled && (
        <Btn icon={Table2} label={t('toolbar.table')} active={editor?.isActive('table')} onClick={() => cmd('insertTable', [{ rows: 3, cols: 3, withHeaderRow: true }])} />
      )}
      <Btn icon={Image} label={t('toolbar.image')} onClick={addImage} />
      {settings.editor.mathEnabled && (
        <>
          <Btn icon={Sigma} label={t('toolbar.mathInline')} active={editor?.isActive('inlineMath')} onClick={() => cmd('insertInlineMath', [{ latex: 'x^2' }])} />
          <Btn icon={Minus} label={t('toolbar.mathBlock')} active={editor?.isActive('blockMath')} onClick={() => cmd('insertBlockMath', [{ latex: '\\int_0^1 x\\,dx' }])} />
        </>
      )}
      <Btn icon={Eraser} label={t('toolbar.clear')} onClick={() => cmd('clearNodes')} />
      <span className="aw-divider" />

      <Btn icon={ui.sourceMode ? Eye : FileCode2} label={ui.sourceMode ? t('toolbar.wysiwyg') : t('toolbar.source')}
        active={ui.sourceMode} onClick={() => useAppStoreToggleSource()} />
      <Btn icon={BookmarkPlus} label={t('toolbar.saveVersion')} onClick={onSaveVersion} />

      <div className="flex-1 min-w-2" />
      <Btn icon={PanelLeft} label={t('set.shortcut.toggleLeft')} active={ui.leftOpen} onClick={onToggleLeft} />
      <Btn icon={PanelRight} label={t('set.shortcut.toggleRight')} active={ui.rightOpen} onClick={onToggleRight} />
      <Btn icon={Settings2} label={t('toolbar.settings')} active={ui.settingsOpen} onClick={onSettings} />
    </div>
  )

  function useAppStoreToggleSource() {
    window.dispatchEvent(new CustomEvent('aw:toggle-source'))
  }
}
