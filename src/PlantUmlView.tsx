import { useEffect, useState } from 'react'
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
 */
export function PlantUmlView({ source, title, alt, diagramType = 'plantuml' }: Props) {
  const [svgUrl, setSvgUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(null)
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
        <img className="diagram-svg" src={svgUrl} alt={alt} />
      )}
    </div>
  )
}
