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

/**
 * A render request the server refused. `status` carries the HTTP status (or
 * stays undefined for network failures) so callers can tell a transient
 * refusal — 429/5xx, the free server throttles bursts — from a bad diagram
 * source (400), which no retry will fix.
 */
export class KrokiRenderError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
    this.name = 'KrokiRenderError'
  }
}

/** Worth retrying: the server throttled, broke or the network failed — not a bad source. */
export function isTransientRenderError(err: unknown): boolean {
  return !(err instanceof KrokiRenderError)
    || err.status === undefined
    || err.status === 429
    || err.status >= 500
}

export async function renderKroki(type: KrokiDiagramType, source: string, signal?: AbortSignal): Promise<string> {
  const response = await fetch(`${KROKI_URL}/${type}/svg`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: source,
    signal,
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new KrokiRenderError(
      `render server responded ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`,
      response.status,
    )
  }
  const blob = await response.blob()
  return URL.createObjectURL(blob)
}

/** PlantUML rendering — the common case; see renderKroki for the full set. */
export async function renderPlantUml(source: string, signal?: AbortSignal): Promise<string> {
  return renderKroki('plantuml', source, signal)
}