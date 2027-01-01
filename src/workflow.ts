import type { ChapterId, DocumentModel, Issue } from './types'

/**
 * The guided workflow — the pure logic behind the authoring guidance:
 *
 *  - a status dot per sidebar chapter (no content yet / content, no open
 *    issues / open issues);
 *  - the "next step" suggestion in the document check: what a business
 *    analyst should write next, in the recommended order
 *    intro → use cases → rules → data model → sequence diagrams.
 *
 * Both are derived from the document and the live verification results —
 * nothing here is stateful, so it is trivially testable.
 */

export type ChapterStatus = 'empty' | 'attention' | 'done'

export const CHAPTER_IDS: ChapterId[] = [
  'intro', 'datamodel', 'usecases', 'sequences', 'statemachine', 'rules', 'petri',
]

/** Does the chapter carry authored content? */
export function hasContent(chapter: ChapterId, doc: DocumentModel): boolean {
  switch (chapter) {
    case 'intro':
      // the editor stores HTML — an empty paragraph is still "no content"
      return doc.intro.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim().length > 0
    case 'datamodel':
      return doc.datamodel.entities.length > 0
    case 'usecases':
      return doc.useCases.length > 0
    case 'sequences':
      return doc.diagrams.length > 0
    case 'statemachine':
      return doc.machine.states.length > 0 || doc.machine.transitions.length > 0
    case 'rules':
      return doc.rules.length > 0
    case 'petri':
      return doc.petri.places.length > 0 || doc.petri.transitions.length > 0
  }
}

/**
 * The sidebar status per chapter: a chapter without content is `empty`;
 * with content it is `attention` while open errors/warnings name it, and
 * `done` otherwise. Info notes (coverage hints like "UC-03 has no diagram")
 * never demote a chapter — they are the document check's suggestion list.
 */
export function chapterStatuses(doc: DocumentModel, issues: Issue[]): Record<ChapterId, ChapterStatus> {
  const result = {} as Record<ChapterId, ChapterStatus>
  for (const id of CHAPTER_IDS) {
    const blocking = issues.some(i => i.severity !== 'info' && i.chapter === id)
    result[id] = !hasContent(id, doc) ? 'empty' : blocking ? 'attention' : 'done'
  }
  return result
}

export interface NextStep {
  chapter: ChapterId
  text: string
}

/**
 * What should the analyst do next? Open errors/warnings come first (they mark
 * the document inconsistent), then the recommended authoring order:
 * introduction → use cases → business rules → data model → sequence diagrams.
 * The state machine and the Petri model are deliberately not suggested — the
 * lifecycle is optional per domain, and chapter 7 is derived, never authored.
 * `null` = nothing to suggest: every chapter carries content and nothing is
 * blocked.
 */
export function nextStep(doc: DocumentModel, issues: Issue[]): NextStep | null {
  const blocking = issues.filter(i => i.severity !== 'info')
  if (blocking.length > 0) {
    const errors = blocking.filter(i => i.severity === 'error').length
    const warnings = blocking.length - errors
    const what = [
      errors > 0 ? `${errors} error${errors > 1 ? 's' : ''}` : '',
      warnings > 0 ? `${warnings} warning${warnings > 1 ? 's' : ''}` : '',
    ].filter(Boolean).join(' and ')
    return {
      chapter: blocking[0].chapter,
      text: `Resolve the ${what} in the list below first — they mark the document inconsistent.`,
    }
  }

  if (!hasContent('intro', doc)) {
    return { chapter: 'intro', text: 'Start with the introduction: overview, scope and the actors — the vocabulary the other chapters reuse.' }
  }
  if (!hasContent('usecases', doc)) {
    return { chapter: 'usecases', text: 'Capture what users do: write the first use case — actor, trigger, goal, main flow (chapter 3).' }
  }
  if (!hasContent('rules', doc)) {
    return { chapter: 'rules', text: 'Extract the business rules behind the flows — one card per constraint (BR-/NFR-, chapter 6), then reference them from the use cases.' }
  }
  if (!hasContent('datamodel', doc)) {
    return { chapter: 'datamodel', text: 'Define the data model — every data rule becomes a column (chapter 2); or import an existing DBML/SQL schema with Import…' }
  }

  // Sequence diagrams: one per use case, linked by the UC ref.
  const diagrammed = new Set(
    doc.diagrams.map(d => d.useCase.trim().toUpperCase()).filter(ref => ref !== ''),
  )
  const missing = doc.useCases.filter(uc => uc.ref.trim() !== '' && !diagrammed.has(uc.ref.trim().toUpperCase()))
  if (missing.length > 0) {
    return {
      chapter: 'sequences',
      text: `${missing.length} use case${missing.length > 1 ? 's' : ''} still ${missing.length === 1 ? 'has' : 'have'} no sequence diagram` +
        ` (${missing.map(uc => uc.ref).join(', ')}) — scaffold ${missing.length === 1 ? 'it' : 'one'} from ${missing.length === 1 ? 'its' : 'their'} main flow (chapter 4).`,
    }
  }

  return null
}