import type { DataModel, DocumentModel, FunctionalRule, PetriModel, SequenceDiagram, StateMachine, UseCase } from './types'
import { derivePetriFromMachine } from './petri'

/** Does this value have the full current document shape? */
export function isDocument(value: unknown): value is DocumentModel {
  const doc = value as DocumentModel | null
  return !!doc
    && typeof doc.intro === 'string'
    && Array.isArray(doc.useCases)
    && Array.isArray(doc.diagrams)
    && Array.isArray(doc.rules)
    && !!doc.machine
    && Array.isArray(doc.machine.states)
    && Array.isArray(doc.machine.transitions)
}

/** A fresh, empty logical data model — the starting point of chapter 2. */
export function emptyDataModel(name = 'Data model'): DataModel {
  return { name, entities: [], relationships: [] }
}

/**
 * v3 documents predate chapter 2 (the data model) — fill the gap in place.
 * v2 documents predate chapter 4 (sequence diagrams) — fill that in too.
 * Older stored documents keep loading while the checks run.
 */
function ensureDiagrams(doc: DocumentModel): DocumentModel {
  if (!Array.isArray((doc as { diagrams?: unknown }).diagrams)) {
    doc.diagrams = [] as SequenceDiagram[]
  }
  doc.diagrams = doc.diagrams.map(diagram =>
    typeof diagram.useCase === 'string' ? diagram : { ...diagram, useCase: '' },
  )
  return doc
}

/**
 * Documents predating the UML use-case relations (chapter 3) and the sequence
 * fragments (chapter 4) — fill the new fields in place so older stored
 * documents keep loading.
 */
function ensureRelations(doc: DocumentModel): DocumentModel {
  doc.useCases = doc.useCases.map(uc => ({
    ...uc,
    includes: Array.isArray((uc as { includes?: unknown }).includes) ? uc.includes : [],
    extends: typeof (uc as { extends?: unknown }).extends === 'string' ? uc.extends : '',
  }))
  doc.diagrams = doc.diagrams.map(diagram => ({
    ...diagram,
    fragments: Array.isArray((diagram as { fragments?: unknown }).fragments) ? diagram.fragments : [],
  }))
  return doc
}

/**
 * First-class enums are optional content — documents predating them carry no
 * `enums` key and stay valid. A present-but-malformed list is dropped so no
 * chapter ever meets a half-built enum set.
 */
function sanitizeEnums(datamodel: DataModel | undefined): void {
  if (datamodel && datamodel.enums !== undefined && !Array.isArray(datamodel.enums)) {
    delete datamodel.enums
  }
}

/**
 * Documents predating chapter 2 get an empty data model — unlike the Petri
 * model there is nothing to derive it from; the analyst builds it (or imports
 * a `.dbml` / SQL file) in the chapter.
 */
function ensureDataModel(doc: DocumentModel): DocumentModel {
  const datamodel = (doc as { datamodel?: DataModel }).datamodel
  if (!datamodel || !Array.isArray(datamodel.entities) || !Array.isArray(datamodel.relationships)) {
    doc.datamodel = emptyDataModel()
  } else {
    sanitizeEnums(datamodel)
  }
  return doc
}

/**
 * Documents predating chapter 7 get an independent Petri model *derived from
 * their state machine* (the standard FSM → 1-safe-net embedding) — the new
 * chapter is immediately usable, and from then on lives its own life.
 */
function ensurePetri(doc: DocumentModel): DocumentModel {
  const petri = (doc as { petri?: PetriModel }).petri
  if (!petri || !Array.isArray(petri.places) || !Array.isArray(petri.transitions)) {
    doc.petri = derivePetriFromMachine(doc.machine)
  }
  return doc
}

/**
 * The `base` section (embedded base data model / base functional rules) is
 * optional and newer than most stored documents — older documents simply lack
 * it and stay standalone specs. When present, a layer whose content is not a
 * usable model / rule list is dropped so no chapter ever meets a half-built
 * base; a `base` left empty is removed entirely.
 */
function ensureBase(doc: DocumentModel): DocumentModel {
  const base = doc.base
  if (!base || typeof base !== 'object') return doc

  const dm = base.dataModel
  const dmOk = !!dm && !!dm.content
    && Array.isArray(dm.content.entities) && Array.isArray(dm.content.relationships)
  if (dm && dmOk) sanitizeEnums(dm.content)
  const rules = base.rules
  const rulesOk = !!rules && Array.isArray(rules.content)

  if (dmOk && rulesOk) return doc
  if (!dmOk && !rulesOk) {
    delete doc.base
  } else {
    if (!dmOk) delete base.dataModel
    if (!rulesOk) delete base.rules
  }
  return doc
}

/**
 * Migration of documents stored under the old v1 layout, where chapters 3
 * (use cases) and 6 (rules) were free-form HTML.
 *
 * The parser is intentionally best-effort: it understands the shape the
 * sample document produces (h3 per use case with "UC-NN · Title", paragraphs
 * for actor/trigger, main flow, extensions; list items for "BR-NN — rule
 * (Source: …)"). Anything else is dropped — the untouched v1 entry stays in
 * localStorage as a backup, so no content is ever truly lost.
 */
export function migrateDocument(raw: unknown): DocumentModel | null {
  if (!raw || typeof raw !== 'object') return null
  const doc = raw as Record<string, unknown>

  // Already the current shape? (older documents lack `diagrams` / `datamodel`
  // / `petri` — filled in below.)
  if (
    typeof doc.intro === 'string' &&
    Array.isArray(doc.useCases) &&
    Array.isArray(doc.rules) &&
    doc.machine &&
    typeof doc.machine === 'object' &&
    Array.isArray((doc.machine as StateMachine).states)
  ) {
    return ensureBase(ensureRelations(ensurePetri(ensureDataModel(ensureDiagrams(doc as unknown as DocumentModel)))))
  }

  // v1 shape: { title, chapters: { intro, usecases, rules }, machine }
  const chapters = doc.chapters as Record<string, unknown> | undefined
  const machine = doc.machine as StateMachine | undefined
  if (!chapters || typeof chapters.intro !== 'string' || !machine || !Array.isArray(machine.states)) {
    return null
  }

  return ensureRelations({
    title: typeof doc.title === 'string' ? doc.title : '',
    intro: chapters.intro,
    datamodel: emptyDataModel(),
    useCases: parseUseCasesHtml(typeof chapters.usecases === 'string' ? chapters.usecases : ''),
    diagrams: [],
    rules: parseRulesHtml(typeof chapters.rules === 'string' ? chapters.rules : ''),
    machine,
    petri: derivePetriFromMachine(machine),
  })
}

let legacyCounter = 0
function legacyId(prefix: string): string {
  legacyCounter += 1
  return `${prefix}-legacy-${legacyCounter}`
}

function emptyUseCase(ref: string, title: string): UseCase {
  return {
    id: legacyId('uc'),
    ref,
    title,
    primaryActor: '',
    secondaryActors: '',
    trigger: '',
    goal: '',
    preconditions: [],
    mainFlow: [],
    postcondition: '',
    extensions: [],
    ruleRefs: [],
    includes: [],
    extends: '',
  }
}

function parseUseCasesHtml(html: string): UseCase[] {
  if (!html.trim()) return []
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  const cases: UseCase[] = []
  let current: UseCase | null = null

  for (const node of Array.from(parsed.body.children)) {
    const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (!text) continue

    if (node.tagName === 'H3') {
      const match = text.match(/^(UC-\d+)\s*·\s*(.+)$/)
      current = emptyUseCase(match ? match[1] : '', match ? match[2] : text)
      cases.push(current)
    } else if (node.tagName === 'P' && current) {
      if (/^Actor:/i.test(text)) {
        const match = text.match(/^Actor:\s*(.*?)\s*·\s*Trigger:\s*(.*)$/i)
        if (match) {
          current.primaryActor = match[1].trim()
          current.trigger = match[2].trim()
        }
      } else if (/^Main flow:/i.test(text)) {
        current.mainFlow = [{
          id: legacyId('step'),
          actor: '',
          action: text.replace(/^Main flow:\s*/i, ''),
          systemResponse: '',
        }]
      } else if (/^Extensions:/i.test(text)) {
        current.extensions = [{
          id: legacyId('ext'),
          step: 'a',
          condition: '',
          behavior: text.replace(/^Extensions:\s*/i, ''),
          backTo: '— (end)',
        }]
      }
    }
  }
  return cases
}

function parseRulesHtml(html: string): FunctionalRule[] {
  if (!html.trim()) return []
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  const rules: FunctionalRule[] = []

  for (const li of Array.from(parsed.body.querySelectorAll('li'))) {
    const text = (li.textContent ?? '').replace(/\s+/g, ' ').trim()
    const match = text.match(/^((?:BR|NFR)-\d+)\s*[—–-]\s*(.+?)(?:\s*\(Source:\s*(.+?)\))?$/)
    if (match) {
      rules.push({
        id: legacyId('rule'),
        ref: match[1],
        description: match[2].trim(),
        source: match[3]?.trim() ?? '',
      })
    }
  }
  return rules
}