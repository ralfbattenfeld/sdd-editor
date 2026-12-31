import { deriveTransitionPositions } from './petri'
import type { PetriModel } from './types'

/**
 * PNML export of the chapter-6 Petri model — the standard interchange format
 * (PNML 2.0, place/transition net grammar), so the net can be opened in
 * Renew, WoPeR, CPN Tools or any other PNML tool.
 *
 * Mapping:
 *   place        → <place> with name, graphics position and <initialMarker>
 *                  (only places that start with tokens carry a marker —
 *                  PNML's default marking is zero)
 *   transition   → <transition> with the derived bar position
 *   arcs         → unweighted <arc source=… target=…/> (place→bar, bar→place)
 *
 * PNML's ptnet grammar has no "final place" notion — the final flag stays an
 * editor annotation and does not travel. Pure function; unit-testable.
 */

export const PNML_NET_TYPE = 'http://www.pnml.org/version-2009/grammar/ptnet'

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function toPnml(net: PetriModel): string {
  const lines: string[] = []
  lines.push('<?xml version="1.0" encoding="UTF-8"?>')
  lines.push('<!-- Place/transition net exported by the SDD editor (unweighted arcs) -->')
  lines.push('<pnml>')
  lines.push(`  <net id="net-1" type="${PNML_NET_TYPE}">`)
  lines.push(`    <name><text>${esc(net.name.trim() || 'Petri model')}</text></name>`)

  for (const place of net.places) {
    lines.push(`    <place id="${esc(place.id)}">`)
    lines.push(`      <name><text>${esc(place.name.trim() || place.id)}</text></name>`)
    lines.push(
      `      <graphics type=""><position x="${Math.round(place.position.x)}" y="${Math.round(place.position.y)}" w="96" h="96"/></graphics>`,
    )
    if (place.tokens > 0) {
      lines.push(`      <initialMarker><tokens>${place.tokens}</tokens></initialMarker>`)
    }
    lines.push('    </place>')
  }

  const barPositions = deriveTransitionPositions(net)
  for (const transition of net.transitions) {
    const pos = barPositions[transition.id] ?? { x: 0, y: 0 }
    lines.push(`    <transition id="${esc(transition.id)}">`)
    lines.push(`      <name><text>${esc(transition.name.trim() || transition.id)}</text></name>`)
    lines.push(
      `      <graphics type=""><position x="${Math.round(pos.x)}" y="${Math.round(pos.y)}" w="18" h="84"/></graphics>`,
    )
    lines.push('    </transition>')
  }

  let arcN = 0
  for (const transition of net.transitions) {
    for (const source of transition.input) {
      lines.push(`    <arc id="arc-${arcN}" source="${esc(source)}" target="${esc(transition.id)}"/>`)
      arcN += 1
    }
    for (const target of transition.output) {
      lines.push(`    <arc id="arc-${arcN}" source="${esc(transition.id)}" target="${esc(target)}"/>`)
      arcN += 1
    }
  }

  lines.push('  </net>')
  lines.push('</pnml>')
  return lines.join('\n')
}

/** Filename for the export — the net name as a slug, e.g. `order-lifecycle.pnml`. */
export function pnmlFilename(net: PetriModel): string {
  const slug = net.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return `${slug || 'petri-net'}.pnml`
}

/** Browser-side download of the PNML file (DOM side effects — not unit-tested). */
export function downloadPnml(net: PetriModel): void {
  const blob = new Blob([toPnml(net)], { type: 'application/xml' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = pnmlFilename(net)
  link.click()
  URL.revokeObjectURL(url)
}
