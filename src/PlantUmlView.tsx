import { useEffect, useState } from 'react'
import type { SyntheticEvent } from 'react'
import { renderKroki } from './plantuml'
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
 */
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

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    // A new diagram must not inherit the previous one's sizing decision.
    setIntrinsicWidth(null)
    // Debounce: wait until the analyst stops editing before hitting the server.
    const timer = setTimeout(() => {
      renderKroki(diagramType, source, controller.signal)
        .then(url => setSvgUrl(prev => {
          if (prev) URL.revokeObjectURL(prev)
          return url
        }))
        .catch(err => {
          if (!controller.signal.aborted) {
            setError(err instanceof Error ? err.message : String(err))
            setSvgUrl(null)
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false)
        })
    }, 600)
    return () => {
      controller.abort()
      clearTimeout(timer)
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
      <h3>{title}</h3>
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
            style={intrinsicWidth !== null ? { width: intrinsicWidth } : undefined}
            onLoad={handleImageLoad}
          />
        </div>
      )}
    </div>
  )
}
