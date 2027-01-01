import { describe, expect, it } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { CouplingMap, axisGeometry } from './CouplingMap'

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

  it('renders a scroll bar per axis, with a thumb while the graph overflows', () => {
    renderMap()
    const vertical = document.querySelector('.cpl-sb-v')
    const horizontal = document.querySelector('.cpl-sb-h')
    expect(vertical).not.toBeNull()
    expect(horizontal).not.toBeNull()
    // React Flow falls back to a 500×500 viewport in jsdom (no layout to
    // measure) — the sample graph overflows it, so the thumb shows and the
    // scroll bar is live.
    expect(vertical!.querySelector('.cpl-sb-thumb')).not.toBeNull()
  })
})

describe('axisGeometry', () => {
  it('maps content wider than the viewport onto the scroll range', () => {
    const g = axisGeometry(0, 2000, 0, 1, 800)
    expect(g.visible).toBe(true)
    expect(g.sizeFrac).toBeCloseTo(0.4) // 800 visible of 2000
    expect(g.u).toBe(0) // the translate shows the content's start edge
    expect(g.tMax).toBeCloseTo(0)
    expect(g.tMin).toBe(-1200) // end edge aligned with the viewport's end
  })

  it('places the thumb across the range', () => {
    expect(axisGeometry(0, 2000, -600, 1, 800).u).toBeCloseTo(0.5)
    expect(axisGeometry(0, 2000, -1200, 1, 800).u).toBeCloseTo(1)
  })

  it('clamps translates outside the range', () => {
    expect(axisGeometry(0, 2000, 100, 1, 800).u).toBe(0)
    expect(axisGeometry(0, 2000, -5000, 1, 800).u).toBe(1)
  })

  it('honours the content origin', () => {
    const g = axisGeometry(100, 2000, -100, 1, 800)
    expect(g.u).toBeCloseTo(0)
    expect(g.tMax).toBe(-100)
  })

  it('stays idle when the content fits or nothing is measured', () => {
    expect(axisGeometry(0, 500, 0, 1, 800).visible).toBe(false)
    expect(axisGeometry(0, 0, 0, 1, 800).visible).toBe(false)
    expect(axisGeometry(0, 2000, 0, 1, 0).visible).toBe(false)
  })
})
