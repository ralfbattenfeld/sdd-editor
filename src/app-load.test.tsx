import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, waitFor } from '@testing-library/react'
import App from './App'
import { useSdd } from './store'

/**
 * Repro: after Load… replaces the document, the rendered diagrams must
 * re-render from the new source — no browser refresh may be needed.
 */

const krokiSources: string[] = []

function stubKroki() {
  krokiSources.length = 0
  vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => {
    krokiSources.push(String(init.body))
    return Promise.resolve({
      ok: true,
      blob: () => Promise.resolve(new Blob([`<svg data-n="${krokiSources.length}"/>`], { type: 'image/svg+xml' })),
    })
  }))
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:fake-${Math.random()}`)
}

const SECOND_DOC = JSON.stringify({
  title: 'Second document',
  intro: '<p>second</p>',
  datamodel: { name: 'dm', entities: [], relationships: [] },
  useCases: [{ id: 'uc-b', ref: 'UC-B', title: 'Second use case', actors: [], mainFlow: [], extensions: [], ruleRefs: [], includes: [], extends: [], preconditions: [], postconditions: [] }],
  diagrams: [{ id: 'seq-b', title: 'Second diagram', participants: [], messages: [], fragments: [] }],
  machine: { name: 'm', states: [], transitions: [] },
  rules: [],
  petri: { name: 'p', places: [], transitions: [] },
})

describe('Load… re-renders diagrams automatically', () => {
  it('re-renders the sequence diagrams after loading a new file', async () => {
    stubKroki()
    localStorage.clear()
    const { container } = render(<App />)
    // chapter 4, Rendered view — the sample's diagrams fetch and render
    fireEvent.click(Array.from(container.querySelectorAll('.sidebar button')).find(b => b.textContent?.includes('4 · Sequence Diagrams'))!)
    fireEvent.click(Array.from(container.querySelectorAll('.chapter-view-toggle button')).find(b => b.textContent === 'Rendered')!)
    await waitFor(() => {
      expect(container.querySelectorAll('img.diagram-svg').length).toBeGreaterThan(0)
    }, { timeout: 3000 })
    const firstTitle = useSdd.getState().doc.diagrams[0]?.title
    expect(krokiSources.some(s => s.includes('@startuml'))).toBe(true)
    const fetchesBefore = krokiSources.length

    // now load a second document through the real file-input path
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!
    const file = new File([SECOND_DOC], 'second.sdd.json', { type: 'application/json' })
    Object.defineProperty(input, 'files', { value: [file] })
    fireEvent.change(input)
    await waitFor(() => {
      expect(useSdd.getState().doc.title).toBe('Second document')
    })

    // the chapter must now render the new diagram and re-fetch its source
    await waitFor(() => {
      expect(container.querySelectorAll('img.diagram-svg').length).toBe(1)
      expect(container.textContent).toContain('Second diagram')
    }, { timeout: 3000 })
    await waitFor(() => {
      expect(krokiSources.length).toBeGreaterThan(fetchesBefore)
      expect(krokiSources.some(s => s.includes('Second'))).toBe(true)
    }, { timeout: 3000 })
    // and the old document's diagrams must be gone from the DOM
    expect(container.textContent).not.toContain(firstTitle ?? '')
  })
})
