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
