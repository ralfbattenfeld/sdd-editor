import { describe, expect, it } from 'vitest'
import { validateDataModel } from './validation'
import { sampleDocument } from './sample'
import type { DataModel, DataModelAttribute, DataModelEntity } from './types'

/**
 * Verification of the chapter-2 data model — the within-chapter counterpart
 * of what the DBML parser checks on import. (The state machine's own checks
 * live in validation.ts too; they are covered by the state-machine tests.)
 */

function attr(name: string, patch: Partial<DataModelAttribute> = {}): DataModelAttribute {
  return {
    id: `attr-${name}`, name, type: 'integer', pk: false, notNull: false, unique: false,
    increment: false, default: '', note: '', ...patch,
  }
}

function entity(name: string, attributes: DataModelAttribute[], id = `ent-${name}`): DataModelEntity {
  return { id, name, note: '', attributes, position: { x: 0, y: 0 } }
}

function model(entities: DataModelEntity[], relationships: DataModel['relationships'] = []): DataModel {
  return { name: 'Test model', entities, relationships }
}

const codesOf = (issues: { code: string }[]) => issues.map(i => i.code)

describe('validateDataModel — the seeded sample', () => {
  it('has no issues at all', () => {
    expect(validateDataModel(sampleDocument().datamodel)).toEqual([])
  })
})

describe('entities', () => {
  it('flags a nameless entity (it cannot become a table)', () => {
    const issues = validateDataModel(model([entity('', [attr('id', { pk: true })], 'ent-a')]))
    expect(issues.some(i => i.code === 'dm-entity-no-name' && i.severity === 'error')).toBe(true)
  })

  it('flags duplicate entity names (case-insensitive — they become table names)', () => {
    const issues = validateDataModel(model([
      entity('order', [attr('id', { pk: true })], 'ent-1'),
      entity('Order', [attr('id', { pk: true })], 'ent-2'),
    ]))
    const dup = issues.find(i => i.code === 'dm-entity-duplicate')
    expect(dup?.severity).toBe('error')
    expect(dup?.targetIds).toEqual(['ent-1', 'ent-2'])
  })

  it('warns about entities without attributes and without a primary key', () => {
    const issues = validateDataModel(model([
      entity('empty', [], 'ent-1'),
      entity('keyless', [attr('name')], 'ent-2'),
    ]))
    expect(codesOf(issues)).toContain('dm-entity-no-attributes')
    expect(codesOf(issues)).toContain('dm-entity-no-pk')
  })

  it('notes an entity that no relationship touches (only when there is more than one)', () => {
    const two = model([
      entity('a', [attr('id', { pk: true })], 'ent-a'),
      entity('b', [attr('id', { pk: true })], 'ent-b'),
    ])
    expect(codesOf(validateDataModel(two))).toContain('dm-entity-orphan')
    // a single entity cannot be orphaned — there is nothing to connect to
    const one = model([entity('a', [attr('id', { pk: true })], 'ent-a')])
    expect(codesOf(validateDataModel(one))).not.toContain('dm-entity-orphan')
  })
})

describe('attributes', () => {
  it('flags nameless and typeless attributes, and duplicates within an entity', () => {
    const issues = validateDataModel(model([
      entity('t', [
        attr('', { pk: true }),
        attr('a', { type: '  ' }),
        attr('b'),
        attr('B'),
      ], 'ent-1'),
    ]))
    expect(codesOf(issues)).toContain('dm-attr-no-name')
    expect(codesOf(issues)).toContain('dm-attr-no-type')
    const dup = issues.find(i => i.code === 'dm-attr-duplicate')
    expect(dup?.severity).toBe('error')
    expect(dup?.message).toContain('2 attributes named')
    // both offending attributes are targets (plus their owning entity)
    expect(dup?.targetIds).toEqual(['attr-b', 'attr-B', 'ent-1'])
  })

  it('carries the owning entity in the targets so the canvas can highlight it', () => {
    const issues = validateDataModel(model([
      entity('t', [attr('id', { pk: true }), attr('x', { type: '' })], 'ent-1'),
    ]))
    const typeIssue = issues.find(i => i.code === 'dm-attr-no-type')
    expect(typeIssue?.targetIds).toEqual(['attr-x', 'ent-1'])
  })
})

describe('relationships', () => {
  it('flags dangling endpoints', () => {
    const issues = validateDataModel(model(
      [entity('a', [attr('id', { pk: true })], 'ent-a')],
      [{ id: 'rel-1', fromEntity: 'ent-a', fromAttr: 'id', toEntity: 'ent-gone', toAttr: 'id', cardinality: 'many-to-one' }],
    ))
    const dangling = issues.find(i => i.code === 'dm-rel-dangling')
    expect(dangling?.severity).toBe('error')
    expect(dangling?.targetIds).toContain('ent-gone')
  })

  it('flags a relationship that connects an attribute to itself', () => {
    const issues = validateDataModel(model(
      [entity('a', [attr('id', { pk: true })], 'ent-a')],
      [{ id: 'rel-1', fromEntity: 'ent-a', fromAttr: 'attr-id', toEntity: 'ent-a', toAttr: 'attr-id', cardinality: 'many-to-one' }],
    ))
    expect(codesOf(issues)).toContain('dm-rel-self-loop')
  })

  it('notes many-to-many relationships (junction table in the physical design)', () => {
    const issues = validateDataModel(model(
      [
        entity('a', [attr('id', { pk: true })], 'ent-a'),
        entity('b', [attr('id', { pk: true })], 'ent-b'),
      ],
      [{ id: 'rel-1', fromEntity: 'ent-a', fromAttr: 'attr-id', toEntity: 'ent-b', toAttr: 'attr-id', cardinality: 'many-to-many' }],
    ))
    const m2m = issues.find(i => i.code === 'dm-rel-many-to-many')
    expect(m2m?.severity).toBe('info')
    expect(m2m?.message).toContain('junction table')
  })

  it('an empty model is fine — the chapter is optional content', () => {
    expect(validateDataModel(model([]))).toEqual([])
  })
})
