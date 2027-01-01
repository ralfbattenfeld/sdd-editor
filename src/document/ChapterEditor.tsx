import { useEffect, useRef } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
import type { Editor } from '@tiptap/react'
import { StarterKit } from '@tiptap/starter-kit'
import { Placeholder } from '@tiptap/extensions'

interface Props {
  /** Initial HTML — the parent remounts this component (key) per chapter. */
  html: string
  onChange: (html: string) => void
  /** Test hook: called once with the live editor instance. */
  onReady?: (editor: Editor) => void
}

interface Tool {
  label: string
  title: string
  run: (editor: Editor) => void
  isActive: (editor: Editor) => boolean
}

const TOOLS: Tool[] = [
  { label: 'B', title: 'Bold', run: e => e.chain().focus().toggleBold().run(), isActive: e => e.isActive('bold') },
  { label: 'I', title: 'Italic', run: e => e.chain().focus().toggleItalic().run(), isActive: e => e.isActive('italic') },
  { label: 'H2', title: 'Heading 2', run: e => e.chain().focus().toggleHeading({ level: 2 }).run(), isActive: e => e.isActive('heading', { level: 2 }) },
  { label: 'H3', title: 'Heading 3', run: e => e.chain().focus().toggleHeading({ level: 3 }).run(), isActive: e => e.isActive('heading', { level: 3 }) },
  { label: '• List', title: 'Bullet list', run: e => e.chain().focus().toggleBulletList().run(), isActive: e => e.isActive('bulletList') },
  { label: '1. List', title: 'Numbered list', run: e => e.chain().focus().toggleOrderedList().run(), isActive: e => e.isActive('orderedList') },
  { label: '↺', title: 'Undo', run: e => { if (e.can().undo()) e.chain().focus().undo().run() }, isActive: () => false },
  { label: '↻', title: 'Redo', run: e => { if (e.can().redo()) e.chain().focus().redo().run() }, isActive: () => false },
]

/**
 * Rich-text editor for the prose chapter (introduction). Chapters 3, 4 and 6
 * are structured editors (use cases, sequence diagrams, rules); chapter 2 has
 * the data-model workspace, chapter 5 the state-machine workspace and
 * chapter 7 the Petri workspace.
 * TipTap with the starter kit: headings, lists, bold/italic — enough for a
 * business-analyst spec.
 */
export function ChapterEditor({ html, onChange, onReady }: Props) {
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const onReadyRef = useRef(onReady)
  onReadyRef.current = onReady

  const editor = useEditor({
    extensions: [
      StarterKit,
      Placeholder.configure({ placeholder: 'Write the chapter…', showOnlyWhenEditable: true }),
    ],
    content: html,
    onUpdate: ({ editor }) => onChangeRef.current(editor.getHTML()),
    editorProps: {
      attributes: {
        class: 'chapter-editor',
        'aria-label': 'Chapter content',
      },
    },
  })

  useEffect(() => {
    if (editor) onReadyRef.current?.(editor)
  }, [editor])

  // A document load (Load…, a sample, a migration) swaps the whole document
  // under this component — the editor must follow, or the old chapter stays
  // on screen and the next keystroke would write the old text into the new
  // document. emitUpdate: false keeps the sync from bouncing back into the
  // store as an edit.
  useEffect(() => {
    if (editor && editor.getHTML() !== html) {
      editor.commands.setContent(html, { emitUpdate: false })
    }
  }, [editor, html])

  if (!editor) return <div className="hint">Loading editor…</div>

  return (
    <div className="chapter-editor-wrap">
      <div className="chapter-toolbar" role="toolbar" aria-label="Formatting">
        {TOOLS.map(tool => (
          <button
            key={tool.title}
            type="button"
            title={tool.title}
            className={tool.isActive(editor) ? 'active' : ''}
            // keep the editor selection when clicking a toolbar button
            onMouseDown={e => e.preventDefault()}
            onClick={() => tool.run(editor)}
          >
            {tool.label}
          </button>
        ))}
      </div>
      <EditorContent editor={editor} />
    </div>
  )
}