import { describe, expect, it } from 'vitest'
import { chapterStatuses, hasContent, nextStep } from './workflow'
import { sampleDocument } from './sample'
import type { DocumentModel, Issue } from './types'

/**
 * The guided workflow — sidebar chapter statuses and the document check's
 * next-step suggestion. Both are pure derivations of (document, issues).
 */

/** The sample document with every chapter emptied — the "fresh analyst" doc. */
function emptyDoc(over: Partial<DocumentModel> = {}): DocumentModel {
  return {
    ...sampleDocument(),
    intro: '',
    datamodel: { name: '', entities: [], relationships: [] },
    useCases: [],
    diagrams: [],
    rules: [],
    machine: { name: '', states: [], transitions: [] },
    petri: { name: '', places: [], transitions: [] },
    ...over,
  }
}

function issue(over: Partial<Issue> & Pick<Issue, 'chapter'>): Issue {
  return { id: 'i-1', severity: 'error', code: 'test', message: 'test issue', stateIds: [], transitionIds: [], ...over }
}

describe('hasContent', () => {
  it('is false for every emptied chapter', () => {
    const doc = emptyDoc()
    for (const chapter of ['intro', 'datamodel', 'usecases', 'sequences', 'statemachine', 'rules', 'petri'] as const) {
      expect(hasContent(chapter, doc), chapter).toBe(false)
    }
  })

  it('is true for every chapter of the sample document', () => {
    const doc = sampleDocument()
    for (const chapter of ['intro', 'datamodel', 'usecases', 'sequences', 'statemachine', 'rules', 'petri'] as const) {
      expect(hasContent(chapter, doc), chapter).toBe(true)
    }
  })

  it('treats an empty rich-text paragraph as no intro content', () => {
    expect(hasContent('intro', emptyDoc({ intro: '<p><br></p>' }))).toBe(false)
    expect(hasContent('intro', emptyDoc({ intro: '<p>Actors: Customer</p>' }))).toBe(true)
  })
})

describe('chapterStatuses', () => {
  it('marks an emptied document as empty everywhere', () => {
    const statuses = chapterStatuses(emptyDoc(), [])
    expect(Object.values(statuses).every(s => s === 'empty')).toBe(true)
  })

  it('marks a consistent sample document as done everywhere', () => {
    const statuses = chapterStatuses(sampleDocument(), [])
    expect(Object.values(statuses).every(s => s === 'done')).toBe(true)
  })

  it('flags the chapter an open error or warning belongs to', () => {
    const statuses = chapterStatuses(sampleDocument(), [
      issue({ chapter: 'rules', severity: 'error' }),
      issue({ chapter: 'usecases', severity: 'warning' }),
    ])
    expect(statuses.rules).toBe('attention')
    expect(statuses.usecases).toBe('attention')
    expect(statuses.sequences).toBe('done')
  })

  it('lets info notes (coverage hints) keep a chapter done', () => {
    const statuses = chapterStatuses(sampleDocument(), [issue({ chapter: 'sequences', severity: 'info' })])
    expect(statuses.sequences).toBe('done')
  })
})

describe('nextStep', () => {
  it('starts at the introduction for an empty document', () => {
    expect(nextStep(emptyDoc(), [])?.chapter).toBe('intro')
  })

  it('follows the recommended order: intro → use cases → rules → data model → diagrams', () => {
    const sample = sampleDocument()
    const [uc, rule] = [sample.useCases[0], sample.rules[0]]

    expect(nextStep(emptyDoc({ intro: '<p>Overview</p>' }), [])?.chapter).toBe('usecases')
    expect(nextStep(emptyDoc({ intro: '<p>x</p>', useCases: [uc] }), [])?.chapter).toBe('rules')
    expect(nextStep(emptyDoc({ intro: '<p>x</p>', useCases: [uc], rules: [rule] }), [])?.chapter).toBe('datamodel')
    // data model present, but the use cases have no diagrams yet
    const step = nextStep(emptyDoc({ intro: '<p>x</p>', useCases: [uc], rules: [rule], datamodel: sample.datamodel }), [])
    expect(step?.chapter).toBe('sequences')
    expect(step?.text).toContain('UC-01')
  })

  it('names every use case that still misses a diagram', () => {
    const sample = sampleDocument()
    const doc = emptyDoc({
      intro: sample.intro,
      useCases: sample.useCases,
      rules: sample.rules,
      datamodel: sample.datamodel,
      // only UC-01 is diagrammed — UC-02 and UC-03 are still missing
      diagrams: sample.diagrams.filter(d => d.useCase === 'UC-01'),
    })
    const step = nextStep(doc, [])
    expect(step?.chapter).toBe('sequences')
    expect(step?.text).toContain('2 use cases')
    expect(step?.text).toContain('UC-02')
    expect(step?.text).toContain('UC-03')
  })

  it('suggests nothing once every chapter carries content and all UCs are diagrammed', () => {
    const sample = sampleDocument()
    const doc: DocumentModel = {
      ...sample,
      diagrams: [
        ...sample.diagrams,
        { id: 'seq-x', title: 'Ship order', useCase: 'UC-03', participants: [], messages: [], fragments: [] },
      ],
    }
    expect(nextStep(doc, [])).toBeNull()
  })

  it('puts open errors and warnings before any coverage suggestion', () => {
    const step = nextStep(emptyDoc(), [
      issue({ chapter: 'datamodel', severity: 'error' }),
      issue({ chapter: 'statemachine', severity: 'warning' }),
    ])
    expect(step?.chapter).toBe('datamodel')
    expect(step?.text).toContain('1 error')
    expect(step?.text).toContain('1 warning')
  })
})