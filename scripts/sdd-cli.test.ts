/**
 * Tests for the contract CLI (scripts/sdd-cli.ts) — the tool the pipeline
 * agents run against the exported Document JSON. The samples in samples/ are
 * the worked examples: both validate cleanly, which is exactly what a BA
 * hand-off must guarantee before the technical process consumes them.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { diffDocuments, inspectDocument } from './sdd-cli'
import type { DocumentModel } from '../src/types'

// Vitest runs from the project root — the jsdom environment breaks
// import.meta.url-based resolution, cwd is the deterministic anchor.
const sample = (name: string): DocumentModel =>
  JSON.parse(readFileSync(resolve(process.cwd(), 'samples', name), 'utf8'))

describe('inspect', () => {
  it('reports a clean sample as consumable, with its chapter counts and index', () => {
    const report = inspectDocument(sample('order-lifecycle.json'), 'order-lifecycle.json')
    expect(report.ok).toBe(true)
    expect(report.counts.error).toBe(0)
    expect(report.title).toBe('Functional Specification: Order Lifecycle')
    // The current exports carry no version field yet — the report says so.
    expect(report.schemaVersion).toBeNull()
    expect(report.chapters).toMatchObject({ useCases: 3, diagrams: 2, rules: 4, states: 5, transitions: 7 })
    // The traceability anchors an agent cites.
    expect(report.index.useCases.map(uc => uc.ref)).toContain('UC-01')
    expect(report.index.rules.map(rule => rule.ref)).toContain('NFR-01')
    expect(report.index.states.some(s => s.initial)).toBe(true)
  })

  it('rejects a value that is not an SDD document', () => {
    expect(() => inspectDocument({}, 'broken.json')).toThrow(/not an SDD document/)
    expect(() => inspectDocument(null)).toThrow(/not an SDD document/)
    expect(() => inspectDocument({ title: 'x' })).toThrow(/not an SDD document/)
  })

  it('counts issues by severity — infos do not block consumption', () => {
    const report = inspectDocument(sample('order-lifecycle.json'))
    expect(report.issues).toHaveLength(report.counts.error + report.counts.warning + report.counts.info)
    // The sample's issues are review notes (choice conflicts, unlinked NFRs),
    // never errors — a document with errors must not report ok.
    expect(report.issues.every(issue => issue.severity !== 'error')).toBe(true)
  })
})

describe('diff', () => {
  it('diffing a document with itself finds nothing', () => {
    const doc = sample('order-lifecycle.json')
    const report = diffDocuments(doc, structuredClone(doc), { from: 'a.json', to: 'b.json' })
    expect(report.title).toBeNull()
    expect(report.added).toEqual({})
    expect(report.removed).toEqual({})
    expect(report.changed).toEqual({})
    expect(report.issues.from).toEqual(report.issues.to)
  })

  it('ignores layout coordinates — moving an entity is not a contract change', () => {
    const doc = sample('order-lifecycle.json')
    const moved = structuredClone(doc)
    moved.datamodel.entities[0]!.position = { x: 999, y: 888 }
    moved.machine.states[0]!.position = { x: 42, y: 42 }
    const report = diffDocuments(doc, moved, { from: 'a.json', to: 'b.json' })
    expect(report.changed).toEqual({})
  })

  it('reports a changed rule under its BA-facing reference, with the changed fields', () => {
    const doc = sample('order-lifecycle.json')
    const edited = structuredClone(doc)
    const rule = edited.rules.find(r => r.ref === 'BR-01')!
    rule.description = `${rule.description} (tightened by the BA)`
    const report = diffDocuments(doc, edited, { from: 'a.json', to: 'b.json' })
    expect(report.changed.rules).toEqual([{ key: 'BR-01', fields: ['description'] }])
  })

  it('treats a renamed reference as removed + added — a new reference, not an edit', () => {
    const doc = sample('order-lifecycle.json')
    const renamed = structuredClone(doc)
    renamed.rules[0]!.ref = 'BR-99'
    const report = diffDocuments(doc, renamed, { from: 'a.json', to: 'b.json' })
    expect(report.removed.rules).toContain('BR-01')
    expect(report.added.rules).toContain('BR-99')
  })

  it('separates two different documents into added, removed and changed', () => {
    const report = diffDocuments(sample('order-lifecycle.json'), sample('kitchensink-member-registry.json'), {
      from: 'order.json',
      to: 'kitchensink.json',
    })
    expect(report.title).not.toBeNull()
    expect(Object.keys(report.added).length).toBeGreaterThan(0)
    expect(Object.keys(report.removed).length).toBeGreaterThan(0)
  })
})
