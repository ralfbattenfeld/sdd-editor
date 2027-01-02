import { describe, expect, it } from 'vitest'
import { allRuleRefs, baseDataModel, baseEntityNames, baseRuleRefs, baseRules, resolveDataModelRef } from './base'
import { sampleDocument } from './sample'
import type { DocumentModel } from './types'

/** Fresh, mutable copy of the sample document (a standalone spec — no base). */
function doc(): DocumentModel {
  return structuredClone(sampleDocument())
}

describe('base helpers', () => {
  it('report nothing for a standalone document', () => {
    const d = doc()
    expect(baseDataModel(d)).toBeUndefined()
    expect(baseRules(d)).toBeUndefined()
    expect(baseRuleRefs(d).size).toBe(0)
    expect(baseEntityNames(d).size).toBe(0)
  })

  it('expose the embedded base layers', () => {
    const d = doc()
    d.base = {
      dataModel: {
        title: 'Platform', version: 'v1',
        content: {
          name: 'P',
          entities: [{ id: 'e1', name: 'Customer', note: '', attributes: [], position: { x: 0, y: 0 } }],
          relationships: [],
        },
      },
      rules: { title: 'Platform', version: 'v2', content: [{ id: 'r1', ref: 'BR-90', description: '', source: '' }] },
    }
    expect(baseDataModel(d)?.entities).toHaveLength(1)
    expect(baseRules(d)).toHaveLength(1)
    expect(baseRuleRefs(d)).toEqual(new Set(['BR-90']))
    expect(baseEntityNames(d)).toEqual(new Set(['customer'])) // lowercased for table-name collisions
  })

  it('union base and local rule references', () => {
    const d = doc()
    d.base = { rules: { title: 'P', version: 'v1', content: [{ id: 'r1', ref: 'BR-90', description: '', source: '' }] } }
    const refs = allRuleRefs(d)
    expect(refs.has('BR-90')).toBe(true) // from the base layer
    expect(refs.has('BR-01')).toBe(true) // from the local sample rules
  })
})

describe('resolveDataModelRef — rule references into the data model', () => {
  it('resolves a table reference against the local data model', () => {
    const d = doc()
    expect(resolveDataModelRef(d, 'order')).toEqual({ ok: true, kind: 'entity' })
    expect(resolveDataModelRef(d, 'nonexistent')).toEqual({ ok: false, reason: 'unknown-entity' })
  })

  it('resolves a column reference, and its table, against the local data model', () => {
    const d = doc()
    expect(resolveDataModelRef(d, 'order.status')).toEqual({ ok: true, kind: 'attribute' })
    expect(resolveDataModelRef(d, 'order.nonexistent')).toEqual({ ok: false, reason: 'unknown-attribute' })
    expect(resolveDataModelRef(d, 'nonexistent.status')).toEqual({ ok: false, reason: 'unknown-entity' })
  })

  it('matches names case-insensitively', () => {
    const d = doc()
    expect(resolveDataModelRef(d, 'Order.Status')).toEqual({ ok: true, kind: 'attribute' })
  })

  it('resolves against the base data model too', () => {
    const d = doc()
    d.base = {
      dataModel: {
        title: 'Platform', version: 'v1',
        content: {
          name: 'P',
          entities: [{
            id: 'be', name: 'platform_user', note: '',
            attributes: [{ id: 'a', name: 'email', type: 'varchar', pk: false, notNull: false, unique: false, increment: false, default: '', note: '' }],
            position: { x: 0, y: 0 },
          }],
          relationships: [],
        },
      },
    }
    expect(resolveDataModelRef(d, 'platform_user')).toEqual({ ok: true, kind: 'entity' })
    expect(resolveDataModelRef(d, 'platform_user.email')).toEqual({ ok: true, kind: 'attribute' })
  })
})