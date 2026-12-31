/**
 * Renders PlantUML source to SVG via a Kroki server.
 *
 * Kroki (https://kroki.io) accepts the diagram source as a plain-text POST
 * body and returns the rendered image — no client-side PlantUML encoding
 * needed. It also speaks Mermaid, so the same server can render both.
 *
 * Privacy / intranet note: by default the diagram source is sent to the
 * public kroki.io server. For anything confidential, self-host Kroki
 * (https://docs.kroki.io/kroki/setup/) or a PlantUML server and point
 * KROKI_URL at it — nothing else needs to change.
 */
const KROKI_URL = 'https://kroki.io'

export async function renderPlantUml(source: string, signal?: AbortSignal): Promise<string> {
  const response = await fetch(`${KROKI_URL}/plantuml/svg`, {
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