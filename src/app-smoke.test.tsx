import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import App from './App'
import { useSdd } from './store'

// Smoke test: the whole app must render without throwing (catches blank pages).
describe('App smoke', () => {
  it('renders all seven chapters', () => {
    localStorage.clear()
    const { container } = render(<App />)
    expect(container.textContent).toContain('SDD chapters')
    expect(container.textContent).toContain('1 · Introduction')
    expect(container.textContent).toContain('2 · Data Model')
    expect(container.textContent).toContain('4 · Sequence Diagrams')
  })

  it('opens the document check from the top bar and groups issues by chapter', () => {
    localStorage.clear()
    const { container } = render(<App />)
    // The seeded sample only carries info notes → the summary stays green.
    const summary = container.querySelector('.issue-summary')
    expect(summary?.textContent).toBe('✓ document consistent')

    fireEvent.click(summary!)
    const dialog = container.querySelector('[role="dialog"][aria-label="Document check"]')
    expect(dialog).not.toBeNull()
    expect(dialog!.textContent).toContain('Document check')
    // Info notes of the sample: UC-03 has no diagram (chapter 4 group),
    // the NFRs are not linked from any use case (chapter 6 group).
    expect(dialog!.textContent).toContain('Sequence Diagrams')
    expect(dialog!.textContent).toContain('Functional Rules')
    expect(dialog!.textContent).toContain('is not illustrated by any sequence diagram')
  })

  it('opens the coupling map from the top bar', () => {
    localStorage.clear()
    const { container } = render(<App />)
    const button = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('Coupling map'))
    expect(button).toBeDefined()
    fireEvent.click(button!)
    const overlay = container.querySelector('[role="dialog"][aria-label="Coupling map"]')
    expect(overlay).not.toBeNull()
    // The graph carries the sample's entities. (React Flow does not render
    // edges under jsdom's zero dimensions — wire construction is covered by
    // coupling.test.ts.)
    expect(overlay!.querySelectorAll('.react-flow__node').length).toBeGreaterThan(10)
    expect(overlay!.textContent).toContain('valid reference')
    // Closing works (Escape or the button).
    fireEvent.click(overlay!.querySelector('button[aria-label="Close coupling map"]')!)
    expect(container.querySelector('[role="dialog"][aria-label="Coupling map"]')).toBeNull()
  })

  it('switches chapter 5 to the derived Petri view', () => {
    localStorage.clear()
    const { container } = render(<App />)
    // Open chapter 5 …
    fireEvent.click(Array.from(container.querySelectorAll('.sidebar button')).find(b => b.textContent?.includes('5 · State Machine'))!)
    // … and toggle the main view.
    fireEvent.click(Array.from(container.querySelectorAll('.sm-view-toggle button')).find(b => b.textContent === 'Petri view')!)

    const view = container.querySelector('.petri-view')
    expect(view).not.toBeNull()
    // The sample derives 5 places and 7 transition bars …
    expect(view!.querySelectorAll('.petri-place').length).toBe(5)
    expect(view!.querySelectorAll('.petri-trans').length).toBe(7)
    // … and the initial-marking token sits on Created (st-created is initial).
    expect(view!.querySelectorAll('.petri-token').length).toBe(1)
    expect(view!.textContent).toContain('initial marking')
    // The legend explains the notation.
    expect(view!.textContent).toContain('place = state')
  })

  it('switches samples from the top-bar picker', () => {
    localStorage.clear()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const { container } = render(<App />)
    const select = container.querySelector<HTMLSelectElement>('select[aria-label="Load a sample document"]')
    expect(select).not.toBeNull()
    expect(Array.from(select!.options).map(o => o.textContent)).toEqual(['Sample…', 'Order lifecycle', 'Kitchensink member registry'])

    // … switch to the kitchensink sample …
    fireEvent.change(select!, { target: { value: 'kitchensink' } })
    expect(container.querySelector<HTMLInputElement>('.title-input')?.value)
      .toBe('Functional Specification: Kitchensink Member Registry')
    // … which is consistent too (info notes only — the summary stays green).
    expect(container.querySelector('.issue-summary')?.textContent).toBe('✓ document consistent')

    // A cancelled confirmation keeps the current document.
    confirm.mockReturnValue(false)
    fireEvent.change(select!, { target: { value: 'order' } })
    expect(container.querySelector<HTMLInputElement>('.title-input')?.value)
      .toBe('Functional Specification: Kitchensink Member Registry')
    confirm.mockRestore()
  })

  it('switches the appearance theme from the top bar', () => {
    localStorage.clear()
    const { container } = render(<App />)
    const select = container.querySelector<HTMLSelectElement>('select[aria-label="Appearance"]')
    expect(select).not.toBeNull()
    expect(Array.from(select!.options).map(o => o.textContent)).toEqual(['Light', 'Dark', 'Darcula Light', 'Darcula Dark'])
    // the fresh app runs Light, on <html> …
    expect(document.documentElement.dataset.theme).toBe('light')
    // … and picking a palette moves the attribute and persists the choice.
    fireEvent.change(select!, { target: { value: 'darcula-dark' } })
    expect(document.documentElement.dataset.theme).toBe('darcula-dark')
    expect(localStorage.getItem('sdd-editor-prototype:theme')).toBe('darcula-dark')
    // back to Light, so the other tests in this file start clean
    fireEvent.change(select!, { target: { value: 'light' } })
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('shows a status dot per sidebar chapter', () => {
    localStorage.clear()
    useSdd.getState().loadSample('order')
    const { container } = render(<App />)
    const dots = container.querySelectorAll('.sidebar-dot')
    expect(dots).toHaveLength(7)
    // the sample is consistent (info notes only) and every chapter carries
    // content — all dots green
    expect(Array.from(dots).every(d => d.classList.contains('done'))).toBe(true)
    // the status travels in the button's title
    const firstButton = container.querySelector('.sidebar button')
    expect(firstButton?.getAttribute('title')).toContain('no open issues')
  })

  it('suggests the next step in the document check', () => {
    localStorage.clear()
    useSdd.getState().loadSample('order')
    const { container } = render(<App />)
    fireEvent.click(container.querySelector('.issue-summary')!)
    const box = container.querySelector('.check-next-step')
    expect(box).not.toBeNull()
    // the order sample is consistent, but UC-03 has no sequence diagram yet
    expect(box!.textContent).toContain('Next step')
    expect(box!.textContent).toContain('UC-03')
    // the Go button jumps to chapter 4 and closes the modal
    const go = Array.from(box!.querySelectorAll('button')).find(b => b.textContent?.includes('Go to'))
    expect(go).toBeDefined()
    fireEvent.click(go!)
    expect(container.querySelector('[role="dialog"][aria-label="Document check"]')).toBeNull()
    expect(container.querySelector('.sidebar button.active')?.textContent).toContain('4 · Sequence Diagrams')
  })
})
