import { describe, expect, it } from 'vitest'
import { validateCrossReferences, validateDocument } from './crosscheck'
import { validateDataModel, validateMachine } from './validation'
import { analyzePetri } from './petrianalysis'
import { sampleDocument } from './sample'
import type { DocumentModel, Issue } from './types'

/** Fresh, mutable copy of the sample document. */
function doc(): DocumentModel {
  return structuredClone(sampleDocument())
}

function codes(issues: Issue[]): string[] {
  return issues.map(i => i.code).sort()
}

describe('validateCrossReferences — the seeded sample', () => {
  it('has no errors or warnings', () => {
    const issues = validateCrossReferences(doc())
    expect(issues.filter(i => i.severity === 'error' || i.severity === 'warning')).toEqual([])
  })

  it('notes the coverage gaps the sample intentionally carries', () => {
    const infos = validateCrossReferences(doc()).filter(i => i.severity === 'info')
    // UC-03 (Ship order) has no sequence diagram; the NFRs are not linked
    // from any use case — review notes, not failures.
    expect(codes(infos)).toEqual(['rule-not-exercised', 'rule-not-exercised', 'uc-no-diagram'])
  })

  it('tags every issue with the chapter to fix', () => {
    for (const issue of validateCrossReferences(doc())) {
      expect(['usecases', 'sequences', 'statemachine', 'rules', 'petri']).toContain(issue.chapter)
    }
  })
})

describe('use cases (chapter 3)', () => {
  it('flags a use case without a reference', () => {
    const d = doc()
    d.useCases[0].ref = ''
    const issues = validateCrossReferences(d)
    expect(issues.some(i => i.code === 'uc-no-ref' && i.severity === 'error' && i.targetIds?.includes(d.useCases[0].id))).toBe(true)
  })

  it('flags duplicate use case refs', () => {
    const d = doc()
    d.useCases[1].ref = 'UC-01'
    const issues = validateCrossReferences(d)
    const dup = issues.find(i => i.code === 'uc-duplicate-ref')
    expect(dup?.severity).toBe('error')
    expect(dup?.targetIds).toEqual(expect.arrayContaining([d.useCases[0].id, d.useCases[1].id]))
  })

  it('flags a rule reference that names no functional rule', () => {
    const d = doc()
    d.useCases[0].ruleRefs = ['BR-99']
    const issues = validateCrossReferences(d)
    const unknown = issues.find(i => i.code === 'uc-unknown-rule')
    expect(unknown?.severity).toBe('error')
    expect(unknown?.message).toContain('BR-99')
  })

  it('flags «include»/«extend» relations that name no use case', () => {
    const d = doc()
    d.useCases[0].includes = ['UC-99']
    d.useCases[1].extends = 'UC-88'
    const issues = validateCrossReferences(d)
    const unknownInclude = issues.find(i => i.code === 'uc-unknown-include')
    expect(unknownInclude?.severity).toBe('error')
    expect(unknownInclude?.message).toContain('UC-99')
    const unknownExtend = issues.find(i => i.code === 'uc-unknown-extend')
    expect(unknownExtend?.severity).toBe('error')
    expect(unknownExtend?.message).toContain('UC-88')
  })

  it('flags a use case that includes or extends itself', () => {
    const d = doc()
    d.useCases[0].includes = ['UC-01']
    d.useCases[0].extends = 'UC-01'
    const issues = validateCrossReferences(d)
    expect(issues.some(i => i.code === 'uc-self-include' && i.severity === 'error')).toBe(true)
    expect(issues.some(i => i.code === 'uc-self-extend' && i.severity === 'error')).toBe(true)
  })

  it('accepts relations to existing use cases and ignores empty refs', () => {
    const d = doc()
    d.useCases[0].includes = ['UC-02', '']
    d.useCases[1].extends = 'UC-01'
    const relationCodes = new Set(['uc-unknown-include', 'uc-unknown-extend', 'uc-self-include', 'uc-self-extend'])
    expect(validateCrossReferences(d).filter(i => relationCodes.has(i.code))).toEqual([])
  })

  it('flags a use case without a title', () => {
    const d = doc()
    d.useCases[0].title = '   '
    expect(validateCrossReferences(d).some(i => i.code === 'uc-no-title')).toBe(true)
  })

  it('notes a use case that triggers no transition (only when the machine has some)', () => {
    const d = doc()
    // Drop every transition that references UC-03.
    d.machine.transitions = d.machine.transitions.filter(t => t.useCase !== 'UC-03')
    expect(validateCrossReferences(d).some(i => i.code === 'uc-no-transitions' && i.targetIds?.includes(d.useCases[2].id))).toBe(true)

    // With an empty transition table the note is suppressed (nothing to trace to yet).
    d.machine.transitions = []
    expect(validateCrossReferences(d).some(i => i.code === 'uc-no-transitions')).toBe(false)
  })
})

describe('functional rules (chapter 6)', () => {
  it('flags a business rule that no use case exercises', () => {
    const d = doc()
    d.useCases[0].ruleRefs = []
    const issues = validateCrossReferences(d)
    const br = issues.find(i => i.code === 'rule-not-exercised' && i.message.includes('BR-01'))
    expect(br?.severity).toBe('warning')
  })

  it('keeps non-functional rules at info level', () => {
    const d = doc()
    d.rules = d.rules.filter(r => !r.ref.startsWith('NFR'))
    d.rules.push({ id: 'rule-x', ref: 'NFR-09', description: 'Audit log retention.', source: 'Compliance' })
    const nfr = validateCrossReferences(d).find(i => i.code === 'rule-not-exercised' && i.message.includes('NFR-09'))
    expect(nfr?.severity).toBe('info')
  })

  it('flags rules without a reference or description, and duplicate refs', () => {
    const d = doc()
    d.rules[0].ref = '' // no reference
    d.rules[1].description = '' // no description
    d.rules.push({ id: 'rule-dup', ref: 'BR-02', description: 'Duplicate of BR-02.', source: '' })
    const issues = validateCrossReferences(d)
    expect(issues.some(i => i.code === 'rule-no-ref')).toBe(true)
    expect(issues.some(i => i.code === 'rule-duplicate-ref')).toBe(true)
    expect(issues.some(i => i.code === 'rule-no-description')).toBe(true)
  })
})

describe('state machine → use cases (chapter 5)', () => {
  it('flags a transition whose Use case column names no use case', () => {
    const d = doc()
    d.machine.transitions[0].useCase = 'UC-99'
    const issues = validateCrossReferences(d)
    const unknown = issues.find(i => i.code === 'transition-unknown-uc')
    expect(unknown?.severity).toBe('error')
    expect(unknown?.transitionIds).toEqual([d.machine.transitions[0].id])
  })

  it('accepts an empty Use case column (traceability is a hint, not a failure)', () => {
    const d = doc()
    d.machine.transitions[0].useCase = ''
    expect(validateCrossReferences(d).some(i => i.code === 'transition-unknown-uc')).toBe(false)
  })
})

describe('sequence diagrams (chapter 4)', () => {
  it('flags a diagram whose use case link names no use case', () => {
    const d = doc()
    d.diagrams[0].useCase = 'UC-77'
    const issues = validateCrossReferences(d)
    const unknown = issues.find(i => i.code === 'diagram-unknown-uc')
    expect(unknown?.severity).toBe('error')
    expect(unknown?.targetIds).toEqual([d.diagrams[0].id])
  })

  it('flags empty diagrams and dangling messages', () => {
    const d = doc()
    d.diagrams[0].participants = []
    d.diagrams[0].messages = []
    d.diagrams[1].messages[0].to = 'seq-02-p99' // participant that does not exist
    const issues = validateCrossReferences(d)
    expect(issues.some(i => i.code === 'diagram-no-participants' && i.severity === 'warning')).toBe(true)
    expect(issues.some(i => i.code === 'diagram-dangling-message' && i.severity === 'error')).toBe(true)
  })

  it('accepts well-formed fragments', () => {
    const d = doc()
    const diagram = d.diagrams[0]
    diagram.fragments = [{ id: 'frag-1', kind: 'alt', conditions: ['Payment ok', 'Payment declined'] }]
    diagram.messages[2].fragment = 'frag-1'
    diagram.messages[2].branch = 0
    diagram.messages[3].fragment = 'frag-1'
    diagram.messages[3].branch = 1
    const issues = validateCrossReferences(d)
    expect(issues.filter(i => i.chapter === 'sequences' && i.severity !== 'info')).toEqual([])
  })

  it('flags a message that references a fragment the diagram does not have', () => {
    const d = doc()
    d.diagrams[0].messages[0].fragment = 'frag-99'
    const unknown = validateCrossReferences(d).find(i => i.code === 'diagram-unknown-fragment')
    expect(unknown?.severity).toBe('error')
    expect(unknown?.targetIds).toEqual([d.diagrams[0].id])
  })

  it('flags fragment messages that are not consecutive', () => {
    const d = doc()
    const diagram = d.diagrams[0]
    diagram.fragments = [{ id: 'frag-1', kind: 'opt', conditions: ['mail enabled'] }]
    diagram.messages[0].fragment = 'frag-1'
    diagram.messages[2].fragment = 'frag-1' // the messages in between stay ungrouped
    const gap = validateCrossReferences(d).find(i => i.code === 'diagram-fragment-gap')
    expect(gap?.severity).toBe('error')
    expect(gap?.message).toContain('opt')
  })

  it('flags an alt branch the fragment does not have', () => {
    const d = doc()
    const diagram = d.diagrams[0]
    diagram.fragments = [{ id: 'frag-1', kind: 'alt', conditions: ['Payment ok'] }]
    diagram.messages[0].fragment = 'frag-1'
    diagram.messages[0].branch = 1 // only one branch exists
    const stray = validateCrossReferences(d).find(i => i.code === 'diagram-fragment-branch')
    expect(stray?.severity).toBe('warning')
  })

  it('notes a fragment with no messages', () => {
    const d = doc()
    d.diagrams[0].fragments = [{ id: 'frag-1', kind: 'loop', conditions: ['3 times'] }]
    const empty = validateCrossReferences(d).find(i => i.code === 'diagram-empty-fragment')
    expect(empty?.severity).toBe('info')
  })

  it('notes a diagram that lacks its linked use case’s primary actor', () => {
    const d = doc()
    // UC-01's primary actor is "Customer" — remove that lifeline.
    d.diagrams[0].participants = d.diagrams[0].participants.filter(p => p.name !== 'Customer')
    const missing = validateCrossReferences(d).find(i => i.code === 'diagram-actor-missing')
    expect(missing?.severity).toBe('info')
    expect(missing?.message).toContain('Customer')
  })

  it('notes a use case that no diagram illustrates', () => {
    const d = doc()
    d.diagrams = []
    expect(validateCrossReferences(d).some(i => i.code === 'uc-no-diagram')).toBe(false)

    d.diagrams = [structuredClone(sampleDocument().diagrams[0])]
    d.diagrams[0].useCase = 'UC-01'
    const issues = validateCrossReferences(d)
    const noDiagram = issues.filter(i => i.code === 'uc-no-diagram')
    expect(noDiagram.map(i => i.targetIds)).toEqual([[d.useCases[1].id], [d.useCases[2].id]])
  })
})

describe('functional rules → data model references', () => {
  it('accepts references to real tables and columns', () => {
    const d = doc()
    d.rules[0].dataModelRefs = ['order', 'order.status']
    const issues = validateCrossReferences(d)
    expect(issues.some(i => i.code === 'rule-unknown-entity' || i.code === 'rule-unknown-attribute')).toBe(false)
  })

  it('flags a reference to a table that does not exist', () => {
    const d = doc()
    d.rules[0].dataModelRefs = ['nonexistent_table']
    const issue = validateCrossReferences(d).find(i => i.code === 'rule-unknown-entity')
    expect(issue?.severity).toBe('error')
    expect(issue?.message).toContain('nonexistent_table')
    expect(issue?.targetIds).toEqual([d.rules[0].id])
  })

  it('flags a reference to a column that does not exist', () => {
    const d = doc()
    d.rules[0].dataModelRefs = ['order.nonexistent_column']
    const issue = validateCrossReferences(d).find(i => i.code === 'rule-unknown-attribute')
    expect(issue?.severity).toBe('error')
    expect(issue?.message).toContain('order.nonexistent_column')
  })

  it('flags a column reference whose table does not exist', () => {
    const d = doc()
    d.rules[0].dataModelRefs = ['nonexistent_table.col']
    expect(validateCrossReferences(d).some(i => i.code === 'rule-unknown-entity')).toBe(true)
  })

  it('resolves references against the base data model', () => {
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
    d.rules[0].dataModelRefs = ['platform_user', 'platform_user.email']
    expect(validateCrossReferences(d).some(i => i.code === 'rule-unknown-entity' || i.code === 'rule-unknown-attribute')).toBe(false)
  })

  it('ignores empty references', () => {
    const d = doc()
    d.rules[0].dataModelRefs = ['', '  ']
    expect(validateCrossReferences(d).some(i => i.code === 'rule-unknown-entity' || i.code === 'rule-unknown-attribute')).toBe(false)
  })

  it('accepts references to enum values', () => {
    const d = doc()
    d.datamodel.enums = [{
      id: 'enum-01', name: 'order_status',
      values: [{ id: 'ev-01', name: 'paid', note: '' }],
    }]
    d.rules[0].dataModelRefs = ['order_status.paid']
    expect(validateCrossReferences(d).some(i => i.code.startsWith('rule-unknown'))).toBe(false)
  })

  it('flags an enum value the enum does not have', () => {
    const d = doc()
    d.datamodel.enums = [{
      id: 'enum-01', name: 'order_status',
      values: [{ id: 'ev-01', name: 'paid', note: '' }],
    }]
    d.rules[0].dataModelRefs = ['order_status.shipped']
    const issue = validateCrossReferences(d).find(i => i.code === 'rule-unknown-enum-value')
    expect(issue?.severity).toBe('error')
    expect(issue?.message).toContain('order_status')
    expect(issue?.message).toContain('shipped')
    expect(issue?.targetIds).toEqual([d.rules[0].id])
  })

  it('flags an enum-value reference whose enum does not exist', () => {
    const d = doc()
    d.rules[0].dataModelRefs = ['no_such_enum.paid']
    expect(validateCrossReferences(d).some(i => i.code === 'rule-unknown-entity')).toBe(true)
  })

  it('resolves enum values against the base data model', () => {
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
    d.rules[0].dataModelRefs = ['platform_role.admin']
    expect(validateCrossReferences(d).some(i => i.code.startsWith('rule-unknown'))).toBe(false)
  })
})

describe('base foundations (optional embedded layers)', () => {
  /** A document carrying both base layers — data model "platform_user", rule BR-90. */
  function withBase(): DocumentModel {
    const d = doc()
    d.base = {
      dataModel: {
        title: 'Platform core',
        version: 'dm-v3',
        content: {
          name: 'Platform core (data)',
          entities: [{ id: 'base-ent', name: 'platform_user', note: '', attributes: [], position: { x: 0, y: 0 } }],
          relationships: [],
        },
      },
      rules: {
        title: 'Platform core',
        version: 'rules-v7',
        content: [{ id: 'base-rule', ref: 'BR-90', description: 'Every platform user has a verified email.', source: 'Compliance' }],
      },
    }
    return d
  }

  it('resolves a use case rule reference against the base rules', () => {
    const d = withBase()
    d.useCases[0].ruleRefs = ['BR-90'] // a base rule, not a local one
    expect(validateCrossReferences(d).some(i => i.code === 'uc-unknown-rule' && i.message.includes('BR-90'))).toBe(false)
  })

  it('still flags a rule reference that exists in neither layer', () => {
    const d = withBase()
    d.useCases[0].ruleRefs = ['BR-99']
    expect(validateCrossReferences(d).some(i => i.code === 'uc-unknown-rule' && i.message.includes('BR-99'))).toBe(true)
  })

  it('flags a local rule that reuses a base reference', () => {
    const d = withBase()
    d.rules.push({ id: 'local-dup', ref: 'BR-90', description: 'Collides with the base rule.', source: '' })
    const dup = validateCrossReferences(d).find(i => i.code === 'base-rule-duplicate-ref')
    expect(dup?.severity).toBe('error')
    expect(dup?.message).toContain('BR-90')
    expect(dup?.targetIds).toEqual(['local-dup'])
  })

  it('exempts base rules from the "not exercised" note', () => {
    const d = withBase()
    // No use case references BR-90 — the base spec owns it; other business parts may exercise it.
    expect(validateCrossReferences(d).some(i => i.code === 'rule-not-exercised' && i.message.includes('BR-90'))).toBe(false)
  })

  it('flags a local entity that redefines a base table (case-insensitive)', () => {
    const d = withBase()
    d.datamodel.entities.push({ id: 'local-ent', name: 'Platform_User', note: '', attributes: [], position: { x: 0, y: 0 } })
    const dup = validateCrossReferences(d).find(i => i.code === 'base-dm-duplicate-name')
    expect(dup?.severity).toBe('error')
    expect(dup?.message).toContain('Platform_User')
    expect(dup?.chapter).toBe('datamodel')
  })

  it('flags a local enum that collides with a base table (references resolve entity-first)', () => {
    const d = withBase()
    d.datamodel.enums = [{ id: 'local-enum', name: 'platform_user', values: [{ id: 'lv', name: 'active', note: '' }] }]
    const collision = validateCrossReferences(d).find(i => i.code === 'base-enum-name-collision')
    expect(collision?.severity).toBe('error')
    expect(collision?.message).toContain('platform_user')
    expect(collision?.targetIds).toEqual(['local-enum'])
  })

  it('flags a local entity that collides with a base enum', () => {
    const d = withBase()
    d.base!.dataModel!.content.enums = [{ id: 'base-enum', name: 'platform_user', values: [{ id: 'bv', name: 'active', note: '' }] }]
    d.datamodel.entities.push({ id: 'local-ent', name: 'Platform_User', note: '', attributes: [], position: { x: 0, y: 0 } })
    const collisions = validateCrossReferences(d).filter(i => i.code === 'base-enum-name-collision')
    // the entity-vs-base-enum collision fires (the entity-vs-base-table one is its own check)
    expect(collisions.some(i => i.targetIds?.includes('local-ent'))).toBe(true)
  })

  it('leaves a document without a base untouched', () => {
    const issues = validateCrossReferences(doc())
    expect(issues.some(i => i.code === 'base-rule-duplicate-ref' || i.code === 'base-dm-duplicate-name')).toBe(false)
  })
})

describe('validateDocument', () => {
  it('runs the data model, machine and petri checks and the cross-chapter checks together', () => {
    const d = doc()
    const combined = validateDocument(d)
    expect(codes(combined)).toEqual(codes([
      ...validateDataModel(d.datamodel),
      ...validateMachine(d.machine),
      ...analyzePetri(d.petri),
      ...validateCrossReferences(d),
    ]))
  })

  it('the seeded sample passes everything except the intentional notes', () => {
    const issues = validateDocument(doc())
    expect(issues.filter(i => i.severity !== 'info')).toEqual([])
  })
})
