import { useEffect, useState } from 'react'
import type { SyntheticEvent } from 'react'
import { isTransientRenderError, renderKroki } from './plantuml'
import type { KrokiDiagramType } from './plantuml'

interface Props {
  /** Diagram source to render. */
  source: string
  /** Heading shown above the diagram. */
  title: string
  /** Alt text for the rendered image. */
  alt: string
  /** Kroki diagram language — PlantUML by default, DBML for the data model. */
  diagramType?: KrokiDiagramType
}

/**
 * Renders diagram source (PlantUML, DBML, …) to an SVG via a Kroki server —
 * live and debounced, with loading / error / retry states. Shared by the
 * state-machine Diagram tab, the use case diagram and the chapter-2 data
 * model's DBML preview. See src/plantuml.ts for the self-hosting note (the
 * public kroki.io is the default endpoint).
 *
 * A diagram whose intrinsic width exceeds the available space is shown at
 * that intrinsic size with the frame scrolling — shrinking it to the width
 * would render its text unreadable. Diagrams that fit keep scaling to the
 * width.
 *
 * Loading a new document swaps every diagram's source at once; the public
 * Kroki server throttles such bursts, so a transiently refused render is
 * retried with backoff instead of leaving the diagram unrendered until the
 * user refreshes.
 */
const RENDER_DEBOUNCE_MS = 600
/** Backoff waits for the automatic retries after a transient refusal. */
const RENDER_RETRY_DELAYS_MS = [1000, 2500, 5000]

/** Zoom bounds and step of the diagram's +/− control — 25 % … 400 %. */
const ZOOM_MIN = 0.25
const ZOOM_MAX = 4
const ZOOM_STEP = 0.25

export function PlantUmlView({ source, title, alt, diagramType = 'plantuml' }: Props) {
  const [svgUrl, setSvgUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [attempt, setAttempt] = useState(0)
  /**
   * Intrinsic pixel width to force on the image when the diagram is wider
   * than its frame; null = scale to the width (the CSS default).
   */
  const [intrinsicWidth, setIntrinsicWidth] = useState<number | null>(null)
  /** The +/− zoom factor on top of that base size; survives re-renders. */
  const [zoom, setZoom] = useState(1)

  useEffect(() => {
    const controller = new AbortController()
    // Set by the cleanup: a result that lands after the effect is gone (or
    // after the source changed) must not reach the state — it would show the
    // previous document's diagram under the new one.
    let disposed = false
    setLoading(true)
    setError(null)
    // A new diagram must not inherit the previous one's sizing decision.
    setIntrinsicWidth(null)

    const fetchDiagram = (retry: number) => {
      renderKroki(diagramType, source, controller.signal)
        .then(url => {
          if (disposed || controller.signal.aborted) {
            URL.revokeObjectURL(url) // stale result — don't leak the blob
            return
          }
          setSvgUrl(prev => {
            if (prev) URL.revokeObjectURL(prev)
            return url
          })
          setLoading(false)
        })
        .catch(err => {
          if (disposed || controller.signal.aborted) return
          // The public server throttles bursts of diagram requests (429/5xx)
          // and the network fails now and then — wait and try again rather
          // than leaving the diagram blank. A refused source (400) will not
          // fix itself; that one surfaces immediately.
          if (retry > 0 && isTransientRenderError(err)) {
            const delay = RENDER_RETRY_DELAYS_MS[RENDER_RETRY_DELAYS_MS.length - retry] ?? 5000
            window.setTimeout(() => {
              if (!disposed && !controller.signal.aborted) fetchDiagram(retry - 1)
            }, delay)
            return // keep showing "Rendering…" across the retries
          }
          setError(err instanceof Error ? err.message : String(err))
          setSvgUrl(null)
          setLoading(false)
        })
    }

    // Debounce: wait until the analyst stops editing before hitting the server.
    const timer = window.setTimeout(() => fetchDiagram(RENDER_RETRY_DELAYS_MS.length), RENDER_DEBOUNCE_MS)
    return () => {
      disposed = true
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [source, attempt, diagramType])

  /**
   * The Kroki SVGs carry intrinsic dimensions. When they exceed the frame's
   * width, show the image at that intrinsic size and let the frame scroll
   * (handleImageLoad); the CSS keeps diagrams that fit scaled to the width.
   */
  const handleImageLoad = (event: SyntheticEvent<HTMLImageElement>) => {
    const img = event.currentTarget
    const frame = img.parentElement
    if (img.naturalWidth > 0 && frame && img.naturalWidth > frame.clientWidth) {
      setIntrinsicWidth(img.naturalWidth)
    }
  }

  return (
    <div className="rendered-diagram">
      <div className="rendered-head">
        <h3>{title}</h3>
        <div className="diagram-zoom" role="group" aria-label="Diagram zoom">
          <button
            onClick={() => setZoom(z => Math.max(ZOOM_MIN, z - ZOOM_STEP))}
            disabled={zoom <= ZOOM_MIN}
            aria-label="Zoom out"
            title="Make the diagram smaller"
          >
            −
          </button>
          <button
            className="diagram-zoom-value"
            onClick={() => setZoom(1)}
            disabled={zoom === 1}
            aria-label="Reset the zoom to 100 %"
            title="Reset to 100 %"
          >
            {Math.round(zoom * 100)} %
          </button>
          <button
            onClick={() => setZoom(z => Math.min(ZOOM_MAX, z + ZOOM_STEP))}
            disabled={zoom >= ZOOM_MAX}
            aria-label="Zoom in"
            title="Make the diagram bigger"
          >
            +
          </button>
        </div>
      </div>
      {loading && !error && <p className="hint">Rendering…</p>}
      {error && (
        <div className="render-error">
          <p>Could not render the diagram: {error}</p>
          <button onClick={() => setAttempt(a => a + 1)}>Retry</button>
          <p className="hint">
            Rendering sends the diagram source to a Kroki server (public by default).
            For intranet use, self-host Kroki or PlantUML and adjust{' '}
            <code>KROKI_URL</code> in <code>src/plantuml.ts</code>. The export dialog
            always has the source, even offline.
          </p>
        </div>
      )}
      {svgUrl && !error && (
        <div className="diagram-scroll">
          <img
            className="diagram-svg"
            src={svgUrl}
            alt={alt}
            style={{ width: intrinsicWidth !== null ? intrinsicWidth * zoom : `${zoom * 100}%` }}
            onLoad={handleImageLoad}
          />
        </div>
      )}
    </div>
  )
}
