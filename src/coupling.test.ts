import { describe, expect, it } from 'vitest'
import { buildCouplingGraph } from './coupling'
import { validateDocument } from './crosscheck'
import { sampleDocument } from './sample'
import type { CouplingGraph, CouplingNode } from './coupling'
import type { DocumentModel } from './types'

/** The seeded sample, coupled exactly as the document check sees it. */
function sampleGraph(): CouplingGraph {
  const doc: DocumentModel = structuredClone(sampleDocument())
  return buildCouplingGraph(doc, validateDocument(doc))
}

function byId(nodes: CouplingNode[], id: string): CouplingNode {
  const node = nodes.find(n => n.id === id)
  if (!node) throw new Error(`no node ${id}`)
  return node
}

describe('buildCouplingGraph — the seeded sample', () => {
  it('carries one node per coupled entity plus the column headers', () => {
    const { nodes } = sampleGraph()
    const headers = nodes.filter(n => n.kind === 'header')
    expect(headers.map(h => h.label)).toEqual([
      '6 · Functional rules',
      '3 · Use cases',
      '4 · Sequence diagrams',
      '5 · State machine transitions',
    ])
    // 3 use cases + 4 rules + 2 diagrams + 7 transitions, nothing missing.
    expect(nodes.length).toBe(16 + headers.length)
    expect(nodes.some(n => n.kind === 'missing')).toBe(false)
  })

  it('wires every reference of the sample — all valid, nothing dangling', () => {
    const { edges } = sampleGraph()
    expect(edges.every(e => e.status === 'valid')).toBe(true)
    // 2 UC→rule wires + 7 transition→UC wires + 2 diagram→UC wires.
    expect(edges.length).toBe(11)
  })

  it('keeps the sample green — no error/warning on any node', () => {
    const { nodes } = sampleGraph()
    const entities = nodes.filter(n => n.kind !== 'header' && n.kind !== 'missing')
    expect(entities.every(n => n.severity === null)).toBe(true)
    // The info notes still surface as chips: UC-03 has no diagram, the NFRs
    // are not exercised, UC-03 triggers transitions but the diagrams check
    // only notes UC-03.
    expect(byId(nodes, 'uc-uc-03').notes).toContain('no diagram')
    expect(byId(nodes, 'rule-rule-03').notes).toContain('not exercised')
    expect(byId(nodes, 'rule-rule-03').severity).toBeNull() // info ≠ warning
  })

  it('groups each transition under the use case it triggers', () => {
    const { nodes } = sampleGraph()
    // UC-01 triggers T-01, T-02, T-03 — same band row, centered under the UC column.
    const t01 = byId(nodes, 'tr-t-01')
    const t02 = byId(nodes, 'tr-t-02')
    const t03 = byId(nodes, 'tr-t-03')
    expect(t01.position.y).toBe(t02.position.y)
    expect(t02.position.y).toBe(t03.position.y)
    expect(t01.position.y).toBeGreaterThan(0) // below the columns
    // UC-02's transitions sit on their own row below.
    expect(byId(nodes, 'tr-t-04').position.y).toBeGreaterThan(t01.position.y)
  })
})

describe('dangling references', () => {
  it('turns a transition into a missing use case into a red stub', () => {
    const doc = structuredClone(sampleDocument())
    doc.machine.transitions[0].useCase = 'UC-99'
    const { nodes, edges } = buildCouplingGraph(doc, validateDocument(doc))

    const stub = nodes.find(n => n.kind === 'missing')
    expect(stub?.label).toBe('UC-99')
    expect(stub?.title).toBe('missing use case')
    const dangling = edges.find(e => e.status === 'dangling')
    expect(dangling?.source).toBe('tr-t-01')
    expect(dangling?.target).toBe(stub?.id)
    // The wire from T-01 to (the nonexistent) UC-01 is gone.
    expect(edges.some(e => e.source === 'tr-t-01' && e.status === 'valid')).toBe(false)
  })

  it('turns an unknown rule reference into a stub, deduplicated', () => {
    const doc = structuredClone(sampleDocument())
    doc.useCases[0].ruleRefs = ['BR-99']
    doc.useCases[1].ruleRefs = ['BR-99', 'BR-02']
    const { nodes, edges } = buildCouplingGraph(doc, validateDocument(doc))

    const stubs = nodes.filter(n => n.kind === 'missing')
    expect(stubs.length).toBe(1) // both UCs reference the same missing rule
    expect(stubs[0].label).toBe('BR-99')
    expect(edges.filter(e => e.status === 'dangling').length).toBe(2)
  })

  it('marks the referencing use case with an error', () => {
    const doc = structuredClone(sampleDocument())
    doc.useCases[0].ruleRefs = ['BR-99']
    const { nodes } = buildCouplingGraph(doc, validateDocument(doc))
    expect(byId(nodes, 'uc-uc-01').severity).toBe('error')
  })
})

describe('status propagation from the verification', () => {
  it('colors a warning rule amber', () => {
    const doc = structuredClone(sampleDocument())
    doc.useCases.forEach(uc => { uc.ruleRefs = uc.ruleRefs.filter(r => r !== 'BR-01') })
    const { nodes } = buildCouplingGraph(doc, validateDocument(doc))
    expect(byId(nodes, 'rule-rule-01').severity).toBe('warning')
    expect(byId(nodes, 'rule-rule-01').notes).toContain('not exercised')
  })

  it('colors a transition red when a machine check fails on it', () => {
    const doc = structuredClone(sampleDocument())
    doc.machine.transitions[0].source = 'st-nonexistent' // unknown-source error
    const { nodes } = buildCouplingGraph(doc, validateDocument(doc))
    expect(byId(nodes, 'tr-t-01').severity).toBe('error')
  })

  it('flags a diagram whose use-case link dangles', () => {
    const doc = structuredClone(sampleDocument())
    doc.diagrams[0].useCase = 'UC-77'
    const { nodes } = buildCouplingGraph(doc, validateDocument(doc))
    expect(byId(nodes, 'diag-seq-01').severity).toBe('error')
    expect(byId(nodes, 'diag-seq-01').sub).toBe('→ UC-77')
    expect(nodes.some(n => n.kind === 'missing' && n.label === 'UC-77')).toBe(true)
  })
})

describe('layout and edge cases', () => {
  it('places every node at a finite position', () => {
    const { nodes } = sampleGraph()
    for (const node of nodes) {
      expect(Number.isFinite(node.position.x)).toBe(true)
      expect(Number.isFinite(node.position.y)).toBe(true)
    }
    // Headers sit above the columns; columns are distinct x positions.
    expect(byId(nodes, 'header-rules').position.y).toBeLessThan(0)
    expect(byId(nodes, 'header-rules').position.x).toBeLessThan(byId(nodes, 'header-usecases').position.x)
    expect(byId(nodes, 'header-usecases').position.x).toBeLessThan(byId(nodes, 'header-sequences').position.x)
  })

  it('handles an empty document — headers only, no wires', () => {
    const doc: DocumentModel = {
      title: 'Empty',
      intro: '',
      datamodel: { name: '', entities: [], relationships: [] },
      useCases: [],
      diagrams: [],
      rules: [],
      machine: { name: 'M', states: [], transitions: [] },
      petri: { name: '', places: [], transitions: [] },
    }
    const { nodes, edges } = buildCouplingGraph(doc, validateDocument(doc))
    expect(nodes.every(n => n.kind === 'header')).toBe(true)
    expect(edges).toEqual([])
  })

  it('puts unlinked transitions in their own band row', () => {
    const doc = structuredClone(sampleDocument())
    doc.machine.transitions.forEach(t => { t.useCase = '' })
    const { nodes, edges } = buildCouplingGraph(doc, validateDocument(doc))
    expect(edges.length).toBe(4) // only the UC→rule and diagram→UC wires remain
    const rows = new Set(nodes.filter(n => n.kind === 'transition').map(n => n.position.y))
    expect(rows.size).toBe(1) // all in one row
  })
})
