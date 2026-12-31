import { describe, expect, it } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import type { Editor } from '@tiptap/react'
import { ChapterEditor } from './ChapterEditor'

describe('ChapterEditor', () => {
  it('renders the chapter content into an editable ProseMirror surface', async () => {
    const changes: string[] = []
    let editor: Editor | null = null
    render(
      <ChapterEditor
        html="<p>Order lifecycle</p>"
        onChange={html => changes.push(html)}
        onReady={e => { editor = e }}
      />,
    )

    await waitFor(() => expect(editor).not.toBeNull())
    const surface = document.querySelector('.ProseMirror')
    expect(surface).not.toBeNull()
    expect(surface?.textContent).toContain('Order lifecycle')
    expect(surface?.getAttribute('contenteditable')).toBe('true')
  })

  it('reports every edit through onChange (the store wiring)', async () => {
    const changes: string[] = []
    let editor: Editor | null = null
    render(
      <ChapterEditor
        html="<p>Actors</p>"
        onChange={html => changes.push(html)}
        onReady={e => { editor = e }}
      />,
    )

    await waitFor(() => expect(editor).not.toBeNull())
    const live = editor as Editor | null
    live!.commands.focus('end')
    live!.commands.insertContent(' — edited by the BA')

    await waitFor(() => expect(changes.some(h => h.includes('edited by the BA'))).toBe(true))
  })

  it('applies formatting commands (bold toggles the mark)', async () => {
    let editor: Editor | null = null
    render(
      <ChapterEditor
        html="<p>BR-01</p>"
        onChange={() => {}}
        onReady={e => { editor = e }}
      />,
    )

    await waitFor(() => expect(editor).not.toBeNull())
    const live = editor as Editor | null
    live!.commands.selectAll()
    live!.commands.toggleBold()
    expect(live!.isActive('bold')).toBe(true)
  })
})