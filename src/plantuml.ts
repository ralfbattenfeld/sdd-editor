/**
 * Renders diagram source to SVG via a Kroki server.
 *
 * Kroki (https://kroki.io) accepts the diagram source as a plain-text POST
 * body and returns the rendered image — no client-side PlantUML encoding
 * needed. It speaks several diagram languages (PlantUML, Mermaid, DBML, …),
 * so the same server renders them all — `type` picks the endpoint.
 *
 * Privacy / intranet note: by default the diagram source is sent to the
 * public kroki.io server. For anything confidential, self-host Kroki
 * (https://docs.kroki.io/kroki/setup/) or a PlantUML server and point
 * KROKI_URL at it — nothing else needs to change.
 */
const KROKI_URL = 'https://kroki.io'

/** Diagram languages Kroki renders (the endpoints this app uses). */
export type KrokiDiagramType = 'plantuml' | 'dbml'

export async function renderKroki(type: KrokiDiagramType, source: string, signal?: AbortSignal): Promise<string> {
  const response = await fetch(`${KROKI_URL}/${type}/svg`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: source,
    signal,
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(`render server responded ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`)
  }
  const blob = await response.blob()
  return URL.createObjectURL(blob)
}

/** PlantUML rendering — the common case; see renderKroki for the full set. */
export async function renderPlantUml(source: string, signal?: AbortSignal): Promise<string> {
  return renderKroki('plantuml', source, signal)
}