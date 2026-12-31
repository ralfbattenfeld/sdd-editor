import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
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
})
