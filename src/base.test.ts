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

describe('resolveDataModelRef — enum values', () => {
  /** The document with a local enum `order_status` (new / paid / cancelled). */
  function withEnum(): DocumentModel {
    const d = doc()
    d.datamodel.enums = [{
      id: 'enum-01',
      name: 'order_status',
      values: [
        { id: 'enumval-01', name: 'new', note: '' },
        { id: 'enumval-02', name: 'paid', note: '' },
        { id: 'enumval-03', name: 'cancelled', note: '' },
      ],
    }]
    return d
  }

  it('resolves an enum value reference', () => {
    const d = withEnum()
    expect(resolveDataModelRef(d, 'order_status.paid')).toEqual({ ok: true, kind: 'enum-value' })
    expect(resolveDataModelRef(d, 'order_status.cancelled')).toEqual({ ok: true, kind: 'enum-value' })
  })

  it('flags a value the enum does not have', () => {
    expect(resolveDataModelRef(withEnum(), 'order_status.shipped')).toEqual({ ok: false, reason: 'unknown-enum-value' })
  })

  it('flags a prefix that is neither a table nor an enum', () => {
    expect(resolveDataModelRef(withEnum(), 'nonexistent.paid')).toEqual({ ok: false, reason: 'unknown-entity' })
  })

  it('matches enum names and values case-insensitively', () => {
    expect(resolveDataModelRef(withEnum(), 'Order_Status.PAID')).toEqual({ ok: true, kind: 'enum-value' })
  })

  it('resolves an entity first when a name is both — the checks forbid the collision', () => {
    const d = withEnum()
    // The sample has an entity `order` with a column `status`; rename the enum
    // to the entity's name to prove entity-first resolution.
    d.datamodel.enums![0].name = 'order'
    d.datamodel.enums![0].values = [{ id: 'ev', name: 'status', note: '' }]
    expect(resolveDataModelRef(d, 'order.status')).toEqual({ ok: true, kind: 'attribute' }) // the column wins
    expect(resolveDataModelRef(d, 'order.id')).toEqual({ ok: true, kind: 'attribute' })
  })

  it('resolves enum values from the base data model too', () => {
    const d = doc()
    d.base = {
      dataModel: {
        title: 'Platform', version: 'v1',
        content: {
          name: 'P',
          entities: [],
          relationships: [],
          enums: [{ id: 'be', name: 'platform_role', values: [{ id: 'bv', name: 'admin', note: '' }] }],
        },
      },
    }
    expect(resolveDataModelRef(d, 'platform_role.admin')).toEqual({ ok: true, kind: 'enum-value' })
    expect(resolveDataModelRef(d, 'platform_role.user')).toEqual({ ok: false, reason: 'unknown-enum-value' })
  })
})