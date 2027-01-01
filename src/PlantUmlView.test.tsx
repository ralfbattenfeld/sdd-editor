import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { PlantUmlView } from './PlantUmlView'

/**
 * The diagram frame scrolls when the rendered SVG is wider than the available
 * space: PlantUmlView then forces the image to its intrinsic (readable) size
 * instead of shrinking it to the width. jsdom has no layout engine, so the
 * test supplies the frame's width and the image's intrinsic size and fires
 * the load event itself.
 */

/** A fake Kroki server: every render request succeeds with an SVG blob. */
function stubKroki() {
  vi.stubGlobal('fetch', vi.fn(() =>
    Promise.resolve({
      ok: true,
      blob: () => Promise.resolve(new Blob(['<svg/>'], { type: 'image/svg+xml' })),
    }),
  ))
  // jsdom's createObjectURL cannot read vitest's cross-realm Blob — the test
  // only cares that the image gets a src, not that the blob is readable.
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:fake-diagram')
}

async function renderDiagram() {
  stubKroki()
  const utils = render(<PlantUmlView source="@startuml A -> B @enduml" title="Diagram" alt="the diagram" />)
  // The fetch is debounced by 600 ms — wait for the image to land.
  const img = await waitFor(() => {
    const found = utils.container.querySelector('img')
    expect(found, 'the rendered image').not.toBeNull()
    return found!
  }, { timeout: 3000 })
  const frame = img.parentElement!
  return { ...utils, img, frame }
}

/** jsdom has no layout: give the frame its width and the image its intrinsic one. */
function setGeometry(frame: Element, img: HTMLImageElement, frameWidth: number, naturalWidth: number) {
  Object.defineProperty(frame, 'clientWidth', { value: frameWidth, configurable: true })
  Object.defineProperty(img, 'naturalWidth', { value: naturalWidth, configurable: true })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('PlantUmlView', () => {
  it('wraps the diagram in a scrollable frame', async () => {
    const { frame, img } = await renderDiagram()
    expect(frame.className).toBe('diagram-scroll')
    expect(img.className).toBe('diagram-svg')
  })

  it('shows a diagram wider than the frame at its intrinsic size — the frame scrolls', async () => {
    const { img, frame } = await renderDiagram()
    setGeometry(frame, img, 900, 2000)
    fireEvent.load(img)
    await waitFor(() => {
      expect(img.style.width).toBe('2000px')
    })
  })

  it('keeps a diagram that fits scaled to the width — no scroll takeover', async () => {
    const { img, frame } = await renderDiagram()
    setGeometry(frame, img, 900, 600)
    fireEvent.load(img)
    // Give a (wrongly) scheduled update a chance to surface, then assert.
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(img.style.width).toBe('')
  })

  it('drops the previous sizing decision when a new diagram arrives', async () => {
    const { img, frame, rerender } = await renderDiagram()
    setGeometry(frame, img, 900, 2000)
    fireEvent.load(img)
    await waitFor(() => {
      expect(img.style.width).toBe('2000px')
    })
    // A different diagram must not inherit the old forced width.
    await rerender(<PlantUmlView source="@startuml C -> D @enduml" title="Diagram" alt="the diagram" />)
    expect(img.style.width).toBe('')
  })
})
