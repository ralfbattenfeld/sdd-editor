import { describe, expect, it } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { CouplingMap } from './CouplingMap'

/**
 * The coupling map of a big document outgrows the screen: the wheel has to
 * scroll (pan) the graph, and Ctrl/⌘+wheel has to zoom it — not the other
 * way round. React Flow wires that through panOnScroll / panOnScrollMode,
 * and the viewport transform shows the result.
 */
function renderMap() {
  localStorage.clear()
  render(<CouplingMap onClose={() => {}} onOpenCheck={() => {}} />)
  const renderer = document.querySelector('.react-flow__renderer')!
  const viewport = document.querySelector('.react-flow__viewport')!
  return { renderer, viewport }
}

describe('CouplingMap scrolling', () => {
  it('scrolls the map with the wheel', () => {
    const { renderer, viewport } = renderMap()
    const before = viewport.getAttribute('style')
    fireEvent.wheel(renderer, { deltaY: 120, deltaX: 0, bubbles: true, cancelable: true })
    const after = viewport.getAttribute('style')
    expect(after).not.toBe(before)
    // a pan moved the graph vertically, the zoom stayed untouched
    expect(after).toMatch(/translate\([^)]+,\s*[^0)]/)
    expect(after).toContain('scale(1)')
  })

  it('zooms with Ctrl+wheel', () => {
    const { renderer, viewport } = renderMap()
    fireEvent.wheel(renderer, { deltaY: -120, ctrlKey: true, bubbles: true, cancelable: true })
    const after = viewport.getAttribute('style') ?? ''
    expect(after).not.toContain('scale(1)')
  })
})
