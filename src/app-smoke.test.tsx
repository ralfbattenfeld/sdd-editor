import { describe, expect, it } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import App from './App'

// Smoke test: the whole app must render without throwing (catches blank pages).
describe('App smoke', () => {
  it('renders all five chapters', () => {
    localStorage.clear()
    const { container } = render(<App />)
    expect(container.textContent).toContain('SDD chapters')
    expect(container.textContent).toContain('1 · Introduction')
    expect(container.textContent).toContain('3 · Sequence Diagrams')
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
    // Info notes of the sample: UC-03 has no diagram (chapter 3 group),
    // the NFRs are not linked from any use case (chapter 5 group).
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
})
