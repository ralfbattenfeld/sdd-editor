import { describe, expect, it } from 'vitest'
import { PNML_NET_TYPE, pnmlFilename, toPnml } from './pnml'
import { sampleDocument } from './sample'
import type { PetriModel } from './types'

/**
 * The PNML export (src/pnml.ts) — checked by parsing the XML back, so a
 * malformed document fails the test instead of only failing in Renew.
 */

function parsePnml(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  expect(doc.querySelector('parsererror')).toBeNull() // well-formed XML
  return doc
}

describe('toPnml', () => {
  it('exports the sample net with places, transitions, arcs and initial markers', () => {
    const net = sampleDocument().petri
    const doc = parsePnml(toPnml(net))

    const pnmlNet = doc.querySelector('net')
    expect(pnmlNet?.getAttribute('type')).toBe(PNML_NET_TYPE)
    expect(pnmlNet?.querySelector('name text')?.textContent).toBe(net.name)

    const places = doc.querySelectorAll('place')
    expect(places.length).toBe(net.places.length)
    for (const p of net.places) {
      const xml = doc.querySelector(`place[id="${p.id}"]`)
      expect(xml?.querySelector('name text')?.textContent).toBe(p.name)
      const marker = xml?.querySelector('initialMarker tokens')
      if (p.tokens > 0) {
        expect(marker?.textContent).toBe(String(p.tokens))
      } else {
        expect(marker).toBeNull() // PNML's default marking is zero — no marker
      }
    }

    const transitions = doc.querySelectorAll('transition')
    expect(transitions.length).toBe(net.transitions.length)

    const expectedArcs = net.transitions.reduce((sum, t) => sum + t.input.length + t.output.length, 0)
    expect(doc.querySelectorAll('arc').length).toBe(expectedArcs)
    // every arc connects two ids that exist in the net
    const ids = new Set([...doc.querySelectorAll('place, transition')].map(n => n.getAttribute('id')))
    for (const arc of doc.querySelectorAll('arc')) {
      expect(ids.has(arc.getAttribute('source')!)).toBe(true)
      expect(ids.has(arc.getAttribute('target')!)).toBe(true)
    }
  })

  it('escapes XML-special characters in names', () => {
    const net: PetriModel = {
      name: 'A & B <test>',
      places: [{ id: 'p1', name: 'Stock & "goods" <in>', description: '', tokens: 1, final: false, position: { x: 0, y: 0 } }],
      transitions: [{ id: 't1', name: 'Pay & Deliver', input: ['p1'], output: [], useCase: '', testRef: '' }],
    }
    const xml = toPnml(net)
    expect(xml).toContain('Stock &amp; &quot;goods&quot; &lt;in&gt;')
    expect(xml).toContain('Pay &amp; Deliver')
    const doc = parsePnml(xml) // still well-formed
    expect(doc.querySelector('place name text')?.textContent).toBe('Stock & "goods" <in>')
  })

  it('names the file after the net', () => {
    expect(pnmlFilename({ name: 'Order Lifecycle (petri)', places: [], transitions: [] })).toBe('order-lifecycle-petri.pnml')
    expect(pnmlFilename({ name: '', places: [], transitions: [] })).toBe('petri-net.pnml')
  })
})
