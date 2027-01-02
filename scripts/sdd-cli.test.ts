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

/** The sample carrying a local enum and both base foundations. */
function withBaseAndEnums(): DocumentModel {
  const doc = sample('order-lifecycle.json')
  doc.datamodel.enums = [{
    id: 'enum-01',
    name: 'order_status',
    values: [
      { id: 'enumval-01', name: 'new', note: '' },
      { id: 'enumval-02', name: 'paid', note: '' },
    ],
  }]
  doc.base = {
    dataModel: {
      title: 'Platform core',
      version: 'dm-v3',
      source: 'platform-core.json',
      content: {
        name: 'Platform core (data)',
        entities: [{ id: 'be-01', name: 'platform_user', note: '', attributes: [], position: { x: 0, y: 0 } }],
        relationships: [],
      },
    },
    rules: {
      title: 'Platform core',
      version: 'rules-v7',
      content: [{ id: 'br-90', ref: 'BR-90', description: 'Every platform user has a verified email.', source: 'Compliance' }],
    },
  }
  return doc
}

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

  it('indexes the enums and the data-model references each rule constrains', () => {
    const report = inspectDocument(withBaseAndEnums())
    expect(report.chapters.enums).toBe(1)
    expect(report.index.enums).toEqual([
      { id: 'enum-01', name: 'order_status', values: ['new', 'paid'] },
    ])
    // every rule entry carries its (possibly empty) dataModelRefs
    expect(report.index.rules.every(rule => Array.isArray(rule.dataModelRefs))).toBe(true)
  })

  it('reports the base foundations with their independent versions', () => {
    const report = inspectDocument(withBaseAndEnums())
    expect(report.base?.dataModel).toMatchObject({
      title: 'Platform core',
      version: 'dm-v3',
      source: 'platform-core.json',
      entities: ['platform_user'],
    })
    expect(report.base?.rules).toMatchObject({ title: 'Platform core', version: 'rules-v7', refs: ['BR-90'] })
  })

  it('omits the base section and the enum index for a standalone document', () => {
    const report = inspectDocument(sample('order-lifecycle.json'))
    expect(report.base).toBeUndefined()
    expect(report.index.enums).toEqual([])
    expect(report.chapters.enums).toBe(0)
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

  it('reports an enum under its name — added, changed or removed', () => {
    const doc = sample('order-lifecycle.json')
    const withEnum = structuredClone(doc)
    withEnum.datamodel.enums = [{ id: 'enum-01', name: 'order_status', values: [{ id: 'ev-01', name: 'new', note: '' }] }]
    expect(diffDocuments(doc, withEnum, { from: 'a.json', to: 'b.json' }).added.enums).toEqual(['order_status'])

    const renamed = structuredClone(withEnum)
    renamed.datamodel.enums![0]!.name = 'shipment_status'
    const renameReport = diffDocuments(withEnum, renamed, { from: 'a.json', to: 'b.json' })
    expect(renameReport.removed.enums).toEqual(['order_status'])
    expect(renameReport.added.enums).toEqual(['shipment_status'])

    const valueEdited = structuredClone(withEnum)
    valueEdited.datamodel.enums![0]!.values.push({ id: 'ev-02', name: 'paid', note: '' })
    expect(diffDocuments(withEnum, valueEdited, { from: 'a.json', to: 'b.json' }).changed.enums)
      .toEqual([{ key: 'order_status', fields: ['values'] }])
  })

  it('reports a base re-sync with its version change', () => {
    const doc = withBaseAndEnums()
    const resynced = structuredClone(doc)
    resynced.base!.dataModel!.version = 'dm-v4'
    const report = diffDocuments(doc, resynced, { from: 'a.json', to: 'b.json' })
    expect(report.base?.dataModel).toEqual({ from: 'dm-v3', to: 'dm-v4', contentChanged: false })
    // the untouched rules layer reports nothing
    expect(report.base?.rules).toBeUndefined()
  })

  it('reports a base content change even when the version stayed', () => {
    const doc = withBaseAndEnums()
    const edited = structuredClone(doc)
    edited.base!.rules!.content[0]!.description = 'Every platform user has a verified email and a phone.'
    const report = diffDocuments(doc, edited, { from: 'a.json', to: 'b.json' })
    expect(report.base?.rules).toEqual({ from: 'rules-v7', to: 'rules-v7', contentChanged: true })
    expect(report.base?.dataModel).toBeUndefined()
  })

  it('reports a base layer added or removed', () => {
    const doc = withBaseAndEnums()
    const standalone = structuredClone(doc)
    delete standalone.base
    const report = diffDocuments(doc, standalone, { from: 'a.json', to: 'b.json' })
    expect(report.base?.dataModel).toEqual({ from: 'dm-v3', to: null, contentChanged: true })
    expect(report.base?.rules).toEqual({ from: 'rules-v7', to: null, contentChanged: true })
  })

  it('finds no base change when the base is untouched', () => {
    const doc = withBaseAndEnums()
    const report = diffDocuments(doc, structuredClone(doc), { from: 'a.json', to: 'b.json' })
    expect(report.base).toBeUndefined()
  })
})
