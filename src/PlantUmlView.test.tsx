import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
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
    expect(img.style.width).toBe('100%')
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
    expect(img.style.width).toBe('100%')
  })

  it('zooms the diagram with the +/− control and resets from the percentage', async () => {
    const { img, frame, container } = await renderDiagram()
    setGeometry(frame, img, 900, 600)
    fireEvent.load(img)
    expect(img.style.width).toBe('100%')
    const zoomIn = container.querySelector<HTMLButtonElement>('[aria-label="Zoom in"]')!
    const zoomOut = container.querySelector<HTMLButtonElement>('[aria-label="Zoom out"]')!
    const reset = container.querySelector<HTMLButtonElement>('[aria-label="Reset the zoom to 100 %"]')!
    fireEvent.click(zoomIn)
    expect(img.style.width).toBe('125%')
    fireEvent.click(zoomIn)
    expect(img.style.width).toBe('150%')
    fireEvent.click(zoomOut)
    expect(img.style.width).toBe('125%')
    // the percentage is the way back to the base size
    expect(reset.disabled).toBe(false)
    fireEvent.click(reset)
    expect(img.style.width).toBe('100%')
    expect(reset.disabled).toBe(true)
  })

  it('scales the intrinsic-width takeover with the zoom too', async () => {
    const { img, frame, container } = await renderDiagram()
    setGeometry(frame, img, 900, 2000)
    fireEvent.load(img)
    expect(img.style.width).toBe('2000px')
    fireEvent.click(container.querySelector<HTMLButtonElement>('[aria-label="Zoom in"]')!)
    expect(img.style.width).toBe('2500px')
    fireEvent.click(container.querySelector<HTMLButtonElement>('[aria-label="Zoom out"]')!)
    expect(img.style.width).toBe('2000px')
  })

  it('retries a throttled render automatically instead of staying blank', async () => {
    vi.useFakeTimers()
    try {
      let calls = 0
      vi.stubGlobal('fetch', vi.fn(() => {
        calls += 1
        if (calls <= 2) {
          // The public Kroki server throttles bursts of diagram requests.
          return Promise.resolve({ ok: false, status: 429, text: () => Promise.resolve('slow down') })
        }
        return Promise.resolve({ ok: true, blob: () => Promise.resolve(new Blob(['<svg/>'], { type: 'image/svg+xml' })) })
      }))
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:fake-diagram')
      const { container } = render(<PlantUmlView source="@startuml A -> B @enduml" title="Diagram" alt="the diagram" />)
      expect(container.querySelector('img')).toBeNull()
      // debounce → attempt 1 → 429 → backoff → attempt 2 → 429 → backoff → attempt 3 succeeds
      await act(() => vi.advanceTimersByTimeAsync(600))
      expect(calls).toBe(1)
      await act(() => vi.advanceTimersByTimeAsync(1000))
      expect(calls).toBe(2)
      await act(() => vi.advanceTimersByTimeAsync(2500))
      expect(calls).toBe(3)
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      expect(container.querySelector('img')).not.toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not retry a source the server refuses — the error surfaces', async () => {
    vi.useFakeTimers()
    try {
      let calls = 0
      vi.stubGlobal('fetch', vi.fn(() => {
        calls += 1
        return Promise.resolve({ ok: false, status: 400, text: () => Promise.resolve('bad source') })
      }))
      const { container } = render(<PlantUmlView source="@startuml ??? @enduml" title="Diagram" alt="the diagram" />)
      await act(() => vi.advanceTimersByTimeAsync(600))
      expect(calls).toBe(1)
      // No retry scheduled — waiting longer must not trigger another attempt.
      await act(() => vi.advanceTimersByTimeAsync(20000))
      expect(calls).toBe(1)
      expect(container.textContent).toContain('Could not render the diagram')
    } finally {
      vi.useRealTimers()
    }
  })
})
