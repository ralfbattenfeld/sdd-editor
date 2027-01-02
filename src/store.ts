import { create } from 'zustand'
import { START_ID } from './types'
import type {
  BaseLayer, ChapterId, DataModel, DataModelAttribute, DataModelCardinality, DataModelEntity,
  DataModelEnum, DataModelEnumValue, DataModelRelationship, DocumentModel, FunctionalRule, Issue,
  PetriModel, PetriPlace, PetriTransition, SeqFragment, SeqFragmentKind, SeqMessage, SeqParticipant,
  SequenceDiagram, SimLogEntry, SmState, SmTransition, StateMachine, UseCase,
} from './types'
import { emptyDataModel, isDocument, migrateDocument } from './migrate'
import { sampleDocument } from './sample'
import { kitchensinkDocument } from './sampleKitchensink'
import { validateDocument } from './crosscheck'
import { derivePetriFromMachine } from './petri'
import { fire, initialMarking } from './petrianalysis'
import type { Marking } from './petrianalysis'
import { scaffoldDiagramFromUseCase } from './sequenceScaffold'
import type { ParsedSequenceDiagram } from './seqimport'

const STORAGE_KEY = 'sdd-editor-prototype:v1'

/** The built-in demo documents the top-bar sample picker offers. */
export type SampleId = 'order' | 'kitchensink'

export const SAMPLES: { id: SampleId; label: string; build: () => DocumentModel }[] = [
  { id: 'order', label: 'Order lifecycle', build: sampleDocument },
  { id: 'kitchensink', label: 'Kitchensink member registry', build: kitchensinkDocument },
]

let counter = 0
export function uid(prefix: string): string {
  counter += 1
  return `${prefix}-${Date.now().toString(36)}-${counter}`
}

/** Grid slot of the data-model canvas — entities are laid out 3 per row. */
function dataModelGridPos(index: number): { x: number; y: number } {
  return { x: 60 + (index % 3) * 380, y: 60 + Math.floor(index / 3) * 320 }
}

/**
 * Grid slot of an enum's box — enums stand in a column to the right of the
 * entity grid (which ends at x ≈ 1072), so the two never overlap. Exported
 * because the canvas places enums without a stored position the same way.
 */
export function dataModelEnumGridPos(index: number): { x: number; y: number } {
  return { x: 1200 + (index % 2) * 280, y: 60 + Math.floor(index / 2) * 200 }
}

/**
 * Layout order of the entities: a breadth-first sweep of the relationship
 * graph starting at the hub — the entity with the most relationships (ties
 * broken by array order) — so FK-linked tables end up next to each other on
 * the grid instead of in raw array order. Disconnected components follow,
 * each swept from its highest-ranked remaining entity; the result is
 * deterministic for a given document.
 */
export function dataModelLayoutOrder(
  entities: DataModelEntity[],
  relationships: DataModelRelationship[],
): string[] {
  const ids = entities.map(e => e.id)
  const known = new Set(ids)
  const arrayIndex = new Map(ids.map((id, i) => [id, i]))
  const neighbors = new Map<string, string[]>(ids.map(id => [id, []]))
  for (const rel of relationships) {
    if (!known.has(rel.fromEntity) || !known.has(rel.toEntity)) continue
    if (rel.fromEntity === rel.toEntity) continue
    neighbors.get(rel.fromEntity)!.push(rel.toEntity)
    neighbors.get(rel.toEntity)!.push(rel.fromEntity)
  }
  // the hub leads: most relationships first, ties in array order
  const ranked = [...ids].sort((a, b) =>
    neighbors.get(b)!.length - neighbors.get(a)!.length
    || (arrayIndex.get(a)! - arrayIndex.get(b)!))
  const order: string[] = []
  const visited = new Set<string>()
  for (const seed of ranked) {
    if (visited.has(seed)) continue
    const queue = [seed]
    visited.add(seed)
    while (queue.length > 0) {
      const id = queue.shift()!
      order.push(id)
      for (const next of neighbors.get(id)!) {
        if (!visited.has(next)) {
          visited.add(next)
          queue.push(next)
        }
      }
    }
  }
  return order
}

/** The entities with their grid positions in relationship-first layout order. */
function layoutEntities(
  entities: DataModelEntity[],
  relationships: DataModelRelationship[],
): DataModelEntity[] {
  const order = dataModelLayoutOrder(entities, relationships)
  const slot = new Map(order.map((id, i) => [id, i]))
  return entities.map(e => ({ ...e, position: dataModelGridPos(slot.get(e.id)!) }))
}

/** `Order Item` → `order_item` — the FK column naming convention. */
function snakeCase(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
}

/** Next free reference of the form PREFIX-NN, e.g. UC-04 / BR-03. */
function nextRef(existing: string[], prefix: string): string {
  let max = 0
  for (const ref of existing) {
    const match = ref.match(new RegExp(`^${prefix}-(\\d+)$`, 'i'))
    if (match) max = Math.max(max, Number(match[1]))
  }
  return `${prefix}-${String(max + 1).padStart(2, '0')}`
}

/** Move the item with `id` by `delta` positions (-1 up, +1 down). */
function moveItem<T extends { id: string }>(items: T[], id: string, delta: number): T[] {
  const index = items.findIndex(item => item.id === id)
  const target = index + delta
  if (index < 0 || target < 0 || target >= items.length) return items
  const copy = [...items]
  const [item] = copy.splice(index, 1)
  copy.splice(target, 0, item)
  return copy
}

function loadInitialDoc(): DocumentModel {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      // migrateDocument understands both the current shape and older v1
      // documents (chapters 3/6 as free HTML) — nothing is lost.
      const migrated = migrateDocument(JSON.parse(raw))
      if (isDocument(migrated)) {
        // belt and braces: isDocument does not check the new chapters — a
        // document that slipped through without a Petri model gets the
        // derivation, one without a data model gets the empty model, so no
        // page can ever meet an undefined chapter.
        if (!migrated.petri) migrated.petri = derivePetriFromMachine(migrated.machine)
        if (!migrated.datamodel) migrated.datamodel = emptyDataModel()
        return migrated
      }
    }
  } catch {
    // corrupted storage — fall back to the sample
  }
  return sampleDocument()
}

function persist(doc: DocumentModel): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(doc))
  } catch {
    // storage full or blocked — the prototype keeps working in memory
  }
}

export type SideTab = 'inspector' | 'validation' | 'table' | 'simulate' | 'diagram'

/** Runtime state of the simulation — not part of the document model. */
export interface SimState {
  running: boolean
  currentStateId: string | null
  lastTransitionId: string | null
  log: SimLogEntry[]
}

const IDLE_SIM: SimState = { running: false, currentStateId: null, lastTransitionId: null, log: [] }

/**
 * Runtime state of the Petri firing simulation (chapter 7) — the current
 * marking plus the firing history for Undo. Not part of the document model.
 */
export interface PetriSimState {
  running: boolean
  marking: Marking
  /** Marking *before* each firing, oldest first — the Undo stack. */
  history: Array<{ marking: Marking; transitionId: string }>
  log: Array<{ id: string; transitionId: string; name: string }>
}

const IDLE_PETRI_SIM: PetriSimState = { running: false, marking: {}, history: [], log: [] }

export interface FocusRequest {
  kind: 'state' | 'transition'
  id: string
  ts: number
}

export interface SddStore {
  doc: DocumentModel
  chapter: ChapterId
  sideTab: SideTab
  selectedStateId: string | null
  selectedTransitionId: string | null
  issues: Issue[]
  focus: FocusRequest | null
  exportOpen: boolean

  setChapter(chapter: ChapterId): void
  setIntro(html: string): void
  setTitle(title: string): void
  setMachineName(name: string): void

  addUseCase(): void
  updateUseCase(id: string, patch: Partial<Omit<UseCase, 'id'>>): void
  removeUseCase(id: string): void
  moveUseCase(id: string, delta: number): void

  addDiagram(): void
  /** Chapter 4: pre-fill a new diagram from a use case's main flow (scaffolding). */
  addDiagramFromUseCase(useCaseId: string): void
  updateDiagram(id: string, patch: Partial<Omit<SequenceDiagram, 'id'>>): void
  removeDiagram(id: string): void
  moveDiagram(id: string, delta: number): void

  addParticipant(diagramId: string): void
  updateParticipant(diagramId: string, participantId: string, patch: Partial<Omit<SeqParticipant, 'id'>>): void
  removeParticipant(diagramId: string, participantId: string): void
  moveParticipant(diagramId: string, participantId: string, delta: number): void

  addMessage(diagramId: string): void
  updateMessage(diagramId: string, messageId: string, patch: Partial<Omit<SeqMessage, 'id'>>): void
  removeMessage(diagramId: string, messageId: string): void
  moveMessage(diagramId: string, messageId: string, delta: number): void

  /** Chapter 4 fragments: alt/opt/loop frames grouping consecutive messages. */
  addFragment(diagramId: string, kind: SeqFragmentKind): void
  updateFragment(diagramId: string, fragmentId: string, patch: Partial<Omit<SeqFragment, 'id'>>): void
  removeFragment(diagramId: string, fragmentId: string): void

  /** "Import PlantUML…" — append parsed diagrams (names), stamping fresh ids. */
  importSequences(diagrams: ParsedSequenceDiagram[]): void

  addRule(): void
  updateRule(id: string, patch: Partial<Omit<FunctionalRule, 'id'>>): void
  removeRule(id: string): void
  moveRule(id: string, delta: number): void

  selectState(id: string | null): void
  selectTransition(id: string | null): void
  setSideTab(tab: SideTab): void
  setExportOpen(open: boolean): void

  addState(): void
  updateState(id: string, patch: Partial<Omit<SmState, 'id' | 'position'>>): void
  removeState(id: string): void
  setPosition(id: string, position: { x: number; y: number }): void
  applyLayout(positions: Record<string, { x: number; y: number }>): void

  addTransition(partial?: Partial<SmTransition>): void
  updateTransition(id: string, patch: Partial<Omit<SmTransition, 'id'>>): void
  removeTransition(id: string): void

  sim: SimState
  startSimulation(stateId: string): void
  simFire(transitionId: string): void
  simIgnore(trigger: string): void
  simUndo(): void
  stopSimulation(): void

  // --- chapter 7: the independent Petri model -------------------------------
  selectedPetriPlaceId: string | null
  selectedPetriTransitionId: string | null
  petriSim: PetriSimState

  setPetriName(name: string): void
  selectPetriPlace(id: string | null): void
  selectPetriTransition(id: string | null): void
  addPetriPlace(): void
  updatePetriPlace(id: string, patch: Partial<Omit<PetriPlace, 'id' | 'position'>>): void
  removePetriPlace(id: string): void
  setPetriPlacePosition(id: string, position: { x: number; y: number }): void
  addPetriTransition(partial?: Partial<PetriTransition>): void
  updatePetriTransition(id: string, patch: Partial<Omit<PetriTransition, 'id'>>): void
  removePetriTransition(id: string): void
  autoLayoutPetri(): void
  /** One-shot: replace the model with the embedding of the current machine. */
  derivePetriFromStateMachine(): void

  startPetriSim(): void
  petriFire(transitionId: string): void
  petriSimUndo(): void
  stopPetriSim(): void

  // --- chapter 2: the logical data model ------------------------------------
  selectedEntityId: string | null
  selectedRelationshipId: string | null
  selectedEnumId: string | null

  setDatamodelName(name: string): void
  selectEntity(id: string | null): void
  selectRelationship(id: string | null): void
  selectEnum(id: string | null): void
  addEntity(): void
  updateEntity(id: string, patch: Partial<Omit<DataModelEntity, 'id' | 'position' | 'attributes'>>): void
  removeEntity(id: string): void
  setEntityPosition(id: string, position: { x: number; y: number }): void
  addAttribute(entityId: string): void
  updateAttribute(attrId: string, patch: Partial<Omit<DataModelAttribute, 'id'>>): void
  removeAttribute(attrId: string): void
  /** Reorder an attribute within its entity — `direction` is -1 (up) / +1 (down). */
  moveAttribute(entityId: string, attrId: string, direction: -1 | 1): void
  /**
   * Connect two entities. The FK column lands on the many side (the second
   * endpoint for one-to-one) — reusing an existing `<entity>_id` attribute or
   * creating it when the entity has none yet.
   */
  addRelationship(fromEntityId?: string, toEntityId?: string, cardinality?: DataModelCardinality): void
  updateRelationship(id: string, patch: Partial<Omit<DataModelRelationship, 'id'>>): void
  removeRelationship(id: string): void
  autoLayoutDataModel(): void
  /** Replace the whole model — the "Import DBML / SQL…" path. */
  replaceDataModel(model: DataModel): void

  // --- chapter 2: the enums (first-class value sets) --------------------------
  addEnum(): void
  updateEnum(id: string, patch: Partial<Omit<DataModelEnum, 'id' | 'values'>>): void
  removeEnum(id: string): void
  setEnumPosition(id: string, position: { x: number; y: number }): void
  addEnumValue(enumId: string): void
  updateEnumValue(enumId: string, valueId: string, patch: Partial<Omit<DataModelEnumValue, 'id'>>): void
  removeEnumValue(enumId: string, valueId: string): void

  // --- optional base foundations (embedded, read-only snapshots) ------------
  /** Embed (or replace) the base data-model snapshot — chapter 2's foundation. */
  setBaseDataModel(layer: BaseLayer<DataModel>): void
  /** Embed (or replace) the base functional-rules snapshot — chapter 6's foundation. */
  setBaseRules(layer: BaseLayer<FunctionalRule[]>): void
  /** Remove the base data-model layer (the spec becomes standalone again). */
  clearBaseDataModel(): void
  /** Remove the base functional-rules layer. */
  clearBaseRules(): void

  focusIssue(issue: Issue): void
  loadDoc(doc: DocumentModel): void
  /** Replace the document with one of the built-in samples (top-bar picker). */
  loadSample(id: SampleId): void
}

const initialDoc = loadInitialDoc()

export const useSdd = create<SddStore>()((set, get) => {
  /** Replace the document, re-run verification and persist. */
  const commit = (doc: DocumentModel) => {
    set({ doc, issues: validateDocument(doc) })
    persist(doc)
  }
  /** Convenience: apply a function to the current state machine. */
  const withMachine = (fn: (m: StateMachine) => StateMachine) => {
    commit({ ...get().doc, machine: fn(get().doc.machine) })
  }
  /** Convenience: apply a function to one sequence diagram of chapter 4. */
  const withDiagram = (diagramId: string, fn: (d: SequenceDiagram) => SequenceDiagram) => {
    commit({
      ...get().doc,
      diagrams: get().doc.diagrams.map(d => (d.id === diagramId ? fn(d) : d)),
    })
  }
  /** Convenience: apply a function to the data model of chapter 2. */
  const withDataModel = (fn: (dm: DataModel) => DataModel) => {
    commit({ ...get().doc, datamodel: fn(get().doc.datamodel) })
  }
  /** Convenience: apply a function to the Petri model of chapter 7. */
  const withPetri = (fn: (p: PetriModel) => PetriModel) => {
    commit({ ...get().doc, petri: fn(get().doc.petri) })
  }

  return {
    doc: initialDoc,
    chapter: 'intro',
    sideTab: 'inspector',
    selectedStateId: null,
    selectedTransitionId: null,
    selectedPetriPlaceId: null,
    selectedPetriTransitionId: null,
    petriSim: IDLE_PETRI_SIM,
    selectedEntityId: null,
    selectedRelationshipId: null,
    selectedEnumId: null,
    issues: validateDocument(initialDoc),
    focus: null,
    exportOpen: false,
    sim: IDLE_SIM,

    setChapter: chapter => set({ chapter }),
    setIntro: html => commit({ ...get().doc, intro: html }),
    setTitle: title => commit({ ...get().doc, title }),
    setMachineName: name => withMachine(m => ({ ...m, name })),

    addUseCase: () => {
      const cases = get().doc.useCases
      const useCase: UseCase = {
        id: uid('uc'),
        ref: nextRef(cases.map(c => c.ref), 'UC'),
        title: '',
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
      commit({ ...get().doc, useCases: [...cases, useCase] })
    },

    updateUseCase: (id, patch) =>
      commit({
        ...get().doc,
        useCases: get().doc.useCases.map(c => (c.id === id ? { ...c, ...patch } : c)),
      }),

    removeUseCase: id =>
      commit({ ...get().doc, useCases: get().doc.useCases.filter(c => c.id !== id) }),

    moveUseCase: (id, delta) =>
      commit({ ...get().doc, useCases: moveItem(get().doc.useCases, id, delta) }),

    addDiagram: () => {
      const diagrams = get().doc.diagrams
      const diagram: SequenceDiagram = {
        id: uid('seq'),
        title: `Sequence diagram ${diagrams.length + 1}`,
        useCase: '',
        participants: [],
        messages: [],
        fragments: [],
      }
      commit({ ...get().doc, diagrams: [...diagrams, diagram] })
    },

    // Scaffolding: the use case's main flow becomes lifelines and arrows the
    // analyst then refines (see sequenceScaffold.ts).
    addDiagramFromUseCase: useCaseId => {
      const uc = get().doc.useCases.find(u => u.id === useCaseId)
      if (!uc) return
      commit({
        ...get().doc,
        diagrams: [...get().doc.diagrams, scaffoldDiagramFromUseCase(uc, uid)],
      })
    },

    updateDiagram: (id, patch) =>
      commit({
        ...get().doc,
        diagrams: get().doc.diagrams.map(d => (d.id === id ? { ...d, ...patch } : d)),
      }),

    removeDiagram: id =>
      commit({ ...get().doc, diagrams: get().doc.diagrams.filter(d => d.id !== id) }),

    moveDiagram: (id, delta) =>
      commit({ ...get().doc, diagrams: moveItem(get().doc.diagrams, id, delta) }),

    addParticipant: diagramId =>
      withDiagram(diagramId, d => ({
        ...d,
        participants: [...d.participants, { id: uid('part'), name: '', kind: 'participant' }],
      })),

    updateParticipant: (diagramId, participantId, patch) =>
      withDiagram(diagramId, d => ({
        ...d,
        participants: d.participants.map(p => (p.id === participantId ? { ...p, ...patch } : p)),
      })),

    // Removing a lifeline also removes the messages it participates in.
    removeParticipant: (diagramId, participantId) =>
      withDiagram(diagramId, d => ({
        ...d,
        participants: d.participants.filter(p => p.id !== participantId),
        messages: d.messages.filter(m => m.from !== participantId && m.to !== participantId),
      })),

    moveParticipant: (diagramId, participantId, delta) =>
      withDiagram(diagramId, d => ({
        ...d,
        participants: moveItem(d.participants, participantId, delta),
      })),

    addMessage: diagramId =>
      withDiagram(diagramId, d => {
        const first = d.participants[0]?.id ?? ''
        const second = d.participants[1]?.id ?? first
        return {
          ...d,
          messages: [...d.messages, { id: uid('msg'), from: first, to: second, kind: 'sync', label: '' }],
        }
      }),

    updateMessage: (diagramId, messageId, patch) =>
      withDiagram(diagramId, d => ({
        ...d,
        messages: d.messages.map(m => (m.id === messageId ? { ...m, ...patch } : m)),
      })),

    removeMessage: (diagramId, messageId) =>
      withDiagram(diagramId, d => ({
        ...d,
        messages: d.messages.filter(m => m.id !== messageId),
      })),

    moveMessage: (diagramId, messageId, delta) =>
      withDiagram(diagramId, d => ({
        ...d,
        messages: moveItem(d.messages, messageId, delta),
      })),

    addFragment: (diagramId, kind) =>
      withDiagram(diagramId, d => ({
        ...d,
        fragments: [...d.fragments, { id: uid('frag'), kind, conditions: kind === 'alt' ? ['', ''] : [''] }],
      })),

    updateFragment: (diagramId, fragmentId, patch) =>
      withDiagram(diagramId, d => ({
        ...d,
        fragments: d.fragments.map(f => (f.id === fragmentId ? { ...f, ...patch } : f)),
      })),

    // Removing a frame releases its messages — they fall back to ungrouped.
    removeFragment: (diagramId, fragmentId) =>
      withDiagram(diagramId, d => ({
        ...d,
        fragments: d.fragments.filter(f => f.id !== fragmentId),
        messages: d.messages.map(m => {
          if (m.fragment !== fragmentId) return m
          const { fragment: _fragment, branch: _branch, ...rest } = m
          return rest
        }),
      })),

    // "Import PlantUML…" — the parser delivers names, the model stores ids:
    // stamp fresh ids and resolve every From/To against the diagram's own
    // participants (case-insensitive, like the Markdown/AsciiDoc importer).
    // Parsed fragments reference each other by index — remap to fresh ids.
    importSequences: parsed => {
      const diagrams = get().doc.diagrams
      const added = parsed.map((d, i) => {
        const id = uid('seq')
        const participants: SeqParticipant[] = d.participants.map(p => ({ id: uid('part'), name: p.name, kind: p.kind }))
        const idByName = new Map<string, string>()
        for (const p of participants) idByName.set(p.name.trim().toLowerCase(), p.id)
        const fragmentIds = d.fragments.map(() => uid('frag'))
        const messages: SeqMessage[] = d.messages.map(m => {
          const from = idByName.get(m.from.trim().toLowerCase()) ?? participants[0]?.id ?? ''
          const to = m.kind === 'self' ? from : (idByName.get(m.to.trim().toLowerCase()) ?? from)
          const message: SeqMessage = { id: uid('msg'), from, to, kind: m.kind, label: m.label }
          if (m.fragment !== undefined && fragmentIds[m.fragment] !== undefined) {
            message.fragment = fragmentIds[m.fragment]
            if (m.branch !== undefined) message.branch = m.branch
          }
          return message
        })
        return {
          id,
          title: d.title || `Sequence diagram ${diagrams.length + i + 1}`,
          useCase: '',
          participants,
          messages,
          fragments: d.fragments.map((f, j) => ({ id: fragmentIds[j], kind: f.kind, conditions: [...f.conditions] })),
        }
      })
      commit({ ...get().doc, diagrams: [...diagrams, ...added] })
    },

    addRule: () => {
      const rules = get().doc.rules
      const rule: FunctionalRule = {
        id: uid('rule'),
        ref: nextRef(rules.map(r => r.ref), 'BR'),
        description: '',
        source: '',
        dataModelRefs: [],
      }
      commit({ ...get().doc, rules: [...rules, rule] })
    },

    updateRule: (id, patch) =>
      commit({
        ...get().doc,
        rules: get().doc.rules.map(r => (r.id === id ? { ...r, ...patch } : r)),
      }),

    removeRule: id =>
      commit({ ...get().doc, rules: get().doc.rules.filter(r => r.id !== id) }),

    moveRule: (id, delta) =>
      commit({ ...get().doc, rules: moveItem(get().doc.rules, id, delta) }),

    selectState: id => set({ selectedStateId: id, selectedTransitionId: id ? null : get().selectedTransitionId }),
    selectTransition: id => set({ selectedTransitionId: id, selectedStateId: id ? null : get().selectedStateId }),
    setSideTab: tab => set({ sideTab: tab }),
    setExportOpen: open => set({ exportOpen: open }),

    addState: () => {
      const states = get().doc.machine.states
      const index = states.length
      const state: SmState = {
        id: uid('st'),
        name: `State ${index + 1}`,
        description: '',
        initial: index === 0,
        final: false,
        position: { x: 80 + (index % 4) * 280, y: 80 + Math.floor(index / 4) * 180 },
      }
      withMachine(m => ({ ...m, states: [...m.states, state] }))
      set({ selectedStateId: state.id, selectedTransitionId: null, sideTab: 'inspector' })
    },

    updateState: (id, patch) =>
      withMachine(m => ({
        ...m,
        states: m.states.map(s => {
          if (s.id === id) return { ...s, ...patch }
          // at most one initial state
          if (patch.initial && s.initial) return { ...s, initial: false }
          return s
        }),
      })),

    removeState: id => {
      withMachine(m => ({
        ...m,
        states: m.states.filter(s => s.id !== id),
        transitions: m.transitions.filter(t => t.source !== id && t.target !== id),
      }))
      // A running simulation would reference removed elements — reset it.
      set(s => ({
        selectedStateId: s.selectedStateId === id ? null : s.selectedStateId,
        selectedTransitionId: null,
        sim: IDLE_SIM,
      }))
    },

    setPosition: (id, position) =>
      withMachine(m => ({
        ...m,
        states: m.states.map(s => (s.id === id ? { ...s, position } : s)),
      })),

    applyLayout: positions =>
      withMachine(m => ({
        ...m,
        states: m.states.map(s => (positions[s.id] ? { ...s, position: positions[s.id] } : s)),
      })),

    addTransition: partial => {
      const states = get().doc.machine.states
      const transition: SmTransition = {
        id: uid('t'),
        source: partial?.source ?? states[0]?.id ?? START_ID,
        target: partial?.target ?? states[0]?.id ?? START_ID,
        trigger: '',
        guard: '',
        action: '',
        useCase: '',
        testRef: '',
        ...partial,
      }
      withMachine(m => ({ ...m, transitions: [...m.transitions, transition] }))
      set({ selectedTransitionId: transition.id, selectedStateId: null, sideTab: 'inspector' })
    },

    updateTransition: (id, patch) =>
      withMachine(m => ({
        ...m,
        transitions: m.transitions.map(t => (t.id === id ? { ...t, ...patch } : t)),
      })),

    removeTransition: id => {
      withMachine(m => ({ ...m, transitions: m.transitions.filter(t => t.id !== id) }))
      set(s => ({
        selectedTransitionId: s.selectedTransitionId === id ? null : s.selectedTransitionId,
        sim: s.sim.running && s.sim.lastTransitionId === id ? IDLE_SIM : s.sim,
      }))
    },

    startSimulation: stateId => set({
      sim: {
        running: true,
        currentStateId: stateId,
        lastTransitionId: null,
        log: [{ id: uid('sim'), kind: 'start', trigger: '', toId: stateId }],
      },
    }),

    simFire: transitionId => set(s => {
      if (!s.sim.running) return s
      const transition = s.doc.machine.transitions.find(t => t.id === transitionId)
      if (!transition || transition.source !== s.sim.currentStateId) return s
      return {
        sim: {
          running: true,
          currentStateId: transition.target,
          lastTransitionId: transition.id,
          log: [...s.sim.log, {
            id: uid('sim'),
            kind: 'fire',
            trigger: transition.trigger,
            guard: transition.guard,
            action: transition.action,
            fromId: transition.source,
            toId: transition.target,
            transitionId: transition.id,
          }],
        },
      }
    }),

    simIgnore: trigger => set(s => {
      if (!s.sim.running) return s
      return {
        sim: {
          ...s.sim,
          lastTransitionId: null,
          log: [...s.sim.log, {
            id: uid('sim'),
            kind: 'ignored',
            trigger,
            fromId: s.sim.currentStateId ?? undefined,
          }],
        },
      }
    }),

    simUndo: () => set(s => {
      const log = s.sim.log
      if (log.length <= 1) {
        // back to the start state
        return { sim: { ...s.sim, currentStateId: log[0]?.toId ?? null, lastTransitionId: null } }
      }
      const entries = log.slice(0, -1)
      const last = entries[entries.length - 1]
      return {
        sim: {
          ...s.sim,
          log: entries,
          currentStateId: last?.toId ?? null,
          lastTransitionId: last?.kind === 'fire' ? last.transitionId ?? null : null,
        },
      }
    }),

    stopSimulation: () => set({ sim: IDLE_SIM }),

    // --- chapter 7: the independent Petri model -------------------------------

    setPetriName: name => withPetri(p => ({ ...p, name })),

    selectPetriPlace: id => set(s => ({
      selectedPetriPlaceId: id,
      selectedPetriTransitionId: id ? null : s.selectedPetriTransitionId,
    })),

    selectPetriTransition: id => set(s => ({
      selectedPetriTransitionId: id,
      selectedPetriPlaceId: id ? null : s.selectedPetriPlaceId,
    })),

    addPetriPlace: () => {
      const index = get().doc.petri.places.length
      const place: PetriPlace = {
        id: uid('pl'),
        name: `Place ${index + 1}`,
        description: '',
        tokens: 0,
        final: false,
        position: { x: 80 + (index % 4) * 300, y: 100 + Math.floor(index / 4) * 220 },
      }
      withPetri(p => ({ ...p, places: [...p.places, place] }))
      set({ selectedPetriPlaceId: place.id, selectedPetriTransitionId: null })
    },

    updatePetriPlace: (id, patch) =>
      withPetri(p => ({
        ...p,
        places: p.places.map(pl => (pl.id === id ? { ...pl, ...patch } : pl)),
      })),

    removePetriPlace: id => {
      withPetri(p => ({
        ...p,
        places: p.places.filter(pl => pl.id !== id),
        // arcs referencing the place die with it — no dangling references
        transitions: p.transitions.map(t => ({
          ...t,
          input: t.input.filter(x => x !== id),
          output: t.output.filter(x => x !== id),
        })),
      }))
      set(s => ({
        selectedPetriPlaceId: s.selectedPetriPlaceId === id ? null : s.selectedPetriPlaceId,
        // a running simulation references the removed marking — reset it
        petriSim: s.petriSim.running ? IDLE_PETRI_SIM : s.petriSim,
      }))
    },

    setPetriPlacePosition: (id, position) =>
      withPetri(p => ({
        ...p,
        places: p.places.map(pl => (pl.id === id ? { ...pl, position } : pl)),
      })),

    addPetriTransition: partial => {
      const transition: PetriTransition = {
        id: uid('pt'),
        name: '',
        input: [],
        output: [],
        useCase: '',
        testRef: '',
        ...partial,
      }
      withPetri(p => ({ ...p, transitions: [...p.transitions, transition] }))
      set({ selectedPetriTransitionId: transition.id, selectedPetriPlaceId: null })
    },

    updatePetriTransition: (id, patch) =>
      withPetri(p => ({ ...p, transitions: p.transitions.map(t => (t.id === id ? { ...t, ...patch } : t)) })),

    removePetriTransition: id => {
      withPetri(p => ({ ...p, transitions: p.transitions.filter(t => t.id !== id) }))
      set(s => ({
        selectedPetriTransitionId: s.selectedPetriTransitionId === id ? null : s.selectedPetriTransitionId,
        petriSim: s.petriSim.running ? IDLE_PETRI_SIM : s.petriSim,
      }))
    },

    /** Grid layout for the places; the transition bars follow their inputs
     *  (derived in the canvas — transitions carry no position). */
    autoLayoutPetri: () => {
      const positions: Record<string, { x: number; y: number }> = {}
      get().doc.petri.places.forEach((pl, i) => {
        positions[pl.id] = { x: 80 + (i % 4) * 300, y: 100 + Math.floor(i / 4) * 220 }
      })
      withPetri(p => ({
        ...p,
        places: p.places.map(pl => ({ ...pl, position: positions[pl.id] ?? pl.position })),
      }))
    },

    startPetriSim: () => set({
      petriSim: {
        running: true,
        marking: initialMarking(get().doc.petri),
        history: [],
        log: [],
      },
    }),

    petriFire: transitionId => set(s => {
      if (!s.petriSim.running) return s
      const transition = s.doc.petri.transitions.find(t => t.id === transitionId)
      if (!transition) return s
      const next = fire(s.petriSim.marking, transition)
      if (!next) return s // not enabled — firing changes nothing
      return {
        petriSim: {
          running: true,
          marking: next,
          history: [...s.petriSim.history, { marking: s.petriSim.marking, transitionId }],
          log: [...s.petriSim.log, { id: uid('psim'), transitionId, name: transition.name }],
        },
      }
    }),

    petriSimUndo: () => set(s => {
      const last = s.petriSim.history[s.petriSim.history.length - 1]
      if (!last) return s
      return {
        petriSim: {
          ...s.petriSim,
          marking: last.marking,
          history: s.petriSim.history.slice(0, -1),
          log: s.petriSim.log.slice(0, -1),
        },
      }
    }),

    stopPetriSim: () => set({ petriSim: IDLE_PETRI_SIM }),

    /** One-shot re-derivation from the machine — afterwards the two chapters
     *  live their own lives (the caller confirms when the net has content). */
    derivePetriFromStateMachine: () => {
      withPetri(() => derivePetriFromMachine(get().doc.machine))
      set({ selectedPetriPlaceId: null, selectedPetriTransitionId: null, petriSim: IDLE_PETRI_SIM })
    },

    // --- chapter 2: the logical data model ------------------------------------

    setDatamodelName: name => withDataModel(dm => ({ ...dm, name })),

    selectEntity: id => set(s => ({
      selectedEntityId: id,
      selectedRelationshipId: id ? null : s.selectedRelationshipId,
      selectedEnumId: id ? null : s.selectedEnumId,
    })),

    selectRelationship: id => set(s => ({
      selectedRelationshipId: id,
      selectedEntityId: id ? null : s.selectedEntityId,
      selectedEnumId: id ? null : s.selectedEnumId,
    })),

    selectEnum: id => set(s => ({
      selectedEnumId: id,
      selectedEntityId: id ? null : s.selectedEntityId,
      selectedRelationshipId: id ? null : s.selectedRelationshipId,
    })),

    addEntity: () => {
      const index = get().doc.datamodel.entities.length
      const entity: DataModelEntity = {
        id: uid('ent'),
        name: `Entity ${index + 1}`,
        note: '',
        attributes: [{ id: uid('attr'), name: 'id', type: 'integer', pk: true, notNull: false, unique: false, increment: false, default: '', note: '' }],
        position: dataModelGridPos(index),
      }
      withDataModel(dm => ({ ...dm, entities: [...dm.entities, entity] }))
      set({ selectedEntityId: entity.id, selectedRelationshipId: null, selectedEnumId: null })
    },

    updateEntity: (id, patch) =>
      withDataModel(dm => ({
        ...dm,
        entities: dm.entities.map(e => (e.id === id ? { ...e, ...patch } : e)),
      })),

    // Removing an entity also removes its attributes and every relationship
    // it touches — no dangling references.
    removeEntity: id => {
      withDataModel(dm => ({
        ...dm,
        entities: dm.entities.filter(e => e.id !== id),
        relationships: dm.relationships.filter(r => r.fromEntity !== id && r.toEntity !== id),
      }))
      set(s => ({ selectedEntityId: s.selectedEntityId === id ? null : s.selectedEntityId }))
    },

    setEntityPosition: (id, position) =>
      withDataModel(dm => ({
        ...dm,
        entities: dm.entities.map(e => (e.id === id ? { ...e, position } : e)),
      })),

    addAttribute: entityId =>
      withDataModel(dm => ({
        ...dm,
        entities: dm.entities.map(e => {
          if (e.id !== entityId) return e
          const attribute: DataModelAttribute = {
            id: uid('attr'),
            name: `Attribute ${e.attributes.length + 1}`,
            type: 'string',
            pk: false, notNull: false, unique: false, increment: false,
            default: '', note: '',
          }
          return { ...e, attributes: [...e.attributes, attribute] }
        }),
      })),

    updateAttribute: (attrId, patch) =>
      withDataModel(dm => ({
        ...dm,
        entities: dm.entities.map(e => ({
          ...e,
          attributes: e.attributes.map(a => (a.id === attrId ? { ...a, ...patch } : a)),
        })),
      })),

    // Relationships that use the attribute die with it.
    removeAttribute: attrId =>
      withDataModel(dm => ({
        ...dm,
        entities: dm.entities.map(e => ({ ...e, attributes: e.attributes.filter(a => a.id !== attrId) })),
        relationships: dm.relationships.filter(r => r.fromAttr !== attrId && r.toAttr !== attrId),
      })),

    // The order travels as the column order in the DBML export — moving an
    // attribute moves the column. Out-of-range moves are no-ops.
    moveAttribute: (entityId, attrId, direction) =>
      withDataModel(dm => ({
        ...dm,
        entities: dm.entities.map(e => {
          if (e.id !== entityId) return e
          const index = e.attributes.findIndex(a => a.id === attrId)
          const target = index + direction
          if (index < 0 || target < 0 || target >= e.attributes.length) return e
          const attributes = [...e.attributes]
          const [attr] = attributes.splice(index, 1)
          attributes.splice(target, 0, attr)
          return { ...e, attributes }
        }),
      })),

    addRelationship: (fromEntityId, toEntityId, cardinality = 'many-to-one') => {
      const dm = get().doc.datamodel
      const from = dm.entities.find(e => e.id === fromEntityId) ?? dm.entities[0]
      const to = dm.entities.find(e => e.id === toEntityId) ?? dm.entities.find(e => e.id !== from?.id)
      if (!from || !to) return // a relationship needs two entities

      const pkOf = (e: DataModelEntity) => e.attributes.find(a => a.pk)?.id ?? e.attributes[0]?.id ?? ''
      let fromAttr = ''
      let toAttr = ''
      let newAttr: DataModelAttribute | null = null
      let newAttrEntity: DataModelEntity | null = null

      if (cardinality === 'many-to-many') {
        // No FK column — the ref connects the two primary keys; a physical
        // design realizes the relationship through a junction table.
        fromAttr = pkOf(from)
        toAttr = pkOf(to)
      } else {
        // The FK column lives on the many side; one-to-one puts it on the
        // second endpoint (the DBML convention). Reuse an existing
        // `<entity>_id` column, or create one typed like the referenced key.
        const fkEntity = cardinality === 'many-to-one' ? from : to
        const keyEntity = fkEntity.id === from.id ? to : from
        const slug = snakeCase(keyEntity.name) || 'ref'
        let fk = fkEntity.attributes.find(a => a.name.toLowerCase() === `${slug}_id`)
        if (!fk) {
          fk = {
            id: uid('attr'),
            name: `${slug}_id`,
            type: keyEntity.attributes.find(a => a.pk)?.type ?? 'integer',
            pk: false, notNull: false, unique: false, increment: false,
            default: '', note: '',
          }
          newAttr = fk
          newAttrEntity = fkEntity
        }
        fromAttr = fkEntity.id === from.id ? fk.id : pkOf(from)
        toAttr = fkEntity.id === to.id ? fk.id : pkOf(to)
      }

      const relationship: DataModelRelationship = { id: uid('rel'), fromEntity: from.id, fromAttr, toEntity: to.id, toAttr, cardinality }
      withDataModel(m => ({
        ...m,
        entities: newAttr && newAttrEntity
          ? m.entities.map(e => (e.id === newAttrEntity!.id ? { ...e, attributes: [...e.attributes, newAttr!] } : e))
          : m.entities,
        relationships: [...m.relationships, relationship],
      }))
      set({ selectedRelationshipId: relationship.id, selectedEntityId: null, selectedEnumId: null })
    },

    updateRelationship: (id, patch) =>
      withDataModel(m => ({
        ...m,
        relationships: m.relationships.map(rel => {
          if (rel.id !== id) return rel
          const next = { ...rel, ...patch }
          // An endpoint entity change re-picks that side's attribute (primary
          // key when there is one) — the ref must stay column-accurate.
          const pick = (entityId: string, previous: string, changed: boolean): string => {
            if (!changed) return previous
            const entity = m.entities.find(e => e.id === entityId)
            if (!entity) return ''
            return entity.attributes.find(a => a.pk)?.id ?? entity.attributes[0]?.id ?? ''
          }
          next.fromAttr = pick(next.fromEntity, rel.fromAttr, patch.fromEntity !== undefined && patch.fromEntity !== rel.fromEntity)
          next.toAttr = pick(next.toEntity, rel.toAttr, patch.toEntity !== undefined && patch.toEntity !== rel.toEntity)
          return next
        }),
      })),

    removeRelationship: id => {
      withDataModel(m => ({ ...m, relationships: m.relationships.filter(r => r.id !== id) }))
      set(s => ({ selectedRelationshipId: s.selectedRelationshipId === id ? null : s.selectedRelationshipId }))
    },

    autoLayoutDataModel: () =>
      withDataModel(dm => ({
        ...dm,
        // relationship-first order: the hub and its neighbors share a row
        entities: layoutEntities(dm.entities, dm.relationships),
        enums: dm.enums?.map((e, i) => ({ ...e, position: dataModelEnumGridPos(i) })),
      })),

    replaceDataModel: model => {
      // Parsed files carry no positions — lay the entities (and enums) out on
      // the grid; enums without a position keep the canvas' fallback slot.
      const unpositioned = model.entities.length > 0
        && model.entities.every(e => e.position.x === 0 && e.position.y === 0)
      const next = unpositioned
        ? {
            ...model,
            entities: layoutEntities(model.entities, model.relationships),
            enums: model.enums?.map((e, i) => ({ ...e, position: dataModelEnumGridPos(i) })),
          }
        : model
      commit({ ...get().doc, datamodel: next })
      set({ selectedEntityId: null, selectedRelationshipId: null, selectedEnumId: null })
    },

    // --- chapter 2: the enums ---------------------------------------------------
    // Enums carry no relationships of their own — an attribute references one
    // through its `type`, and a rule references a value through its name.
    // Removing an enum therefore leaves no dangling ids in the model; rules
    // that referenced its values are flagged by the document check.

    addEnum: () => {
      const index = (get().doc.datamodel.enums ?? []).length
      const enumDef: DataModelEnum = {
        id: uid('enum'),
        name: `Enum ${index + 1}`,
        values: [{ id: uid('enumval'), name: 'Value 1', note: '' }],
        position: dataModelEnumGridPos(index),
      }
      withDataModel(dm => ({ ...dm, enums: [...(dm.enums ?? []), enumDef] }))
    },

    updateEnum: (id, patch) =>
      withDataModel(dm => ({
        ...dm,
        enums: (dm.enums ?? []).map(e => (e.id === id ? { ...e, ...patch } : e)),
      })),

    removeEnum: id => {
      withDataModel(dm => ({ ...dm, enums: (dm.enums ?? []).filter(e => e.id !== id) }))
      set(s => ({ selectedEnumId: s.selectedEnumId === id ? null : s.selectedEnumId }))
    },

    setEnumPosition: (id, position) =>
      withDataModel(dm => ({
        ...dm,
        enums: (dm.enums ?? []).map(e => (e.id === id ? { ...e, position } : e)),
      })),

    addEnumValue: enumId =>
      withDataModel(dm => ({
        ...dm,
        enums: (dm.enums ?? []).map(e => {
          if (e.id !== enumId) return e
          const value: DataModelEnumValue = { id: uid('enumval'), name: `Value ${e.values.length + 1}`, note: '' }
          return { ...e, values: [...e.values, value] }
        }),
      })),

    updateEnumValue: (enumId, valueId, patch) =>
      withDataModel(dm => ({
        ...dm,
        enums: (dm.enums ?? []).map(e => (
          e.id === enumId
            ? { ...e, values: e.values.map(v => (v.id === valueId ? { ...v, ...patch } : v)) }
            : e
        )),
      })),

    removeEnumValue: (enumId, valueId) =>
      withDataModel(dm => ({
        ...dm,
        enums: (dm.enums ?? []).map(e => (
          e.id === enumId ? { ...e, values: e.values.filter(v => v.id !== valueId) } : e
        )),
      })),

    // --- optional base foundations (embedded, read-only snapshots) ------------
    // The base layers are committed as-is — the caller (the "Set base…" flow)
    // builds the whole layer, including its independent version and sync date.

    setBaseDataModel: layer => {
      const base = get().doc.base ?? {}
      commit({ ...get().doc, base: { ...base, dataModel: layer } })
    },

    setBaseRules: layer => {
      const base = get().doc.base ?? {}
      commit({ ...get().doc, base: { ...base, rules: layer } })
    },

    // Clearing a layer keeps the other one; an empty `base` is removed entirely.
    clearBaseDataModel: () => {
      const base = get().doc.base
      if (!base?.dataModel) return
      commit({ ...get().doc, base: base.rules ? { rules: base.rules } : undefined })
    },

    clearBaseRules: () => {
      const base = get().doc.base
      if (!base?.rules) return
      commit({ ...get().doc, base: base.dataModel ? { dataModel: base.dataModel } : undefined })
    },

    focusIssue: issue => {
      if (issue.stateIds.length > 0) {
        const id = issue.stateIds[0]
        set({ selectedStateId: id, selectedTransitionId: null, focus: { kind: 'state', id, ts: Date.now() } })
      } else if (issue.transitionIds.length > 0) {
        const id = issue.transitionIds[0]
        set({ selectedTransitionId: id, selectedStateId: null, focus: { kind: 'transition', id, ts: Date.now() } })
      } else if (issue.chapter === 'petri' && (issue.targetIds?.length ?? 0) > 0) {
        // Petri issues target place/transition ids of chapter 7 — pick the
        // first one that still exists and select it on the Petri canvas.
        const petri = get().doc.petri
        const targetIds = issue.targetIds ?? []
        const placeId = targetIds.find(id => petri.places.some(p => p.id === id))
        const transitionId = targetIds.find(id => petri.transitions.some(t => t.id === id))
        if (placeId) set({ selectedPetriPlaceId: placeId, selectedPetriTransitionId: null })
        else if (transitionId) set({ selectedPetriTransitionId: transitionId, selectedPetriPlaceId: null })
      } else if (issue.chapter === 'datamodel' && (issue.targetIds?.length ?? 0) > 0) {
        // Data-model issues target entity / attribute / relationship / enum
        // ids — an attribute selects its owning entity (the canvas colors the
        // box); an enum selects its violet box.
        const dm = get().doc.datamodel
        const targetIds = issue.targetIds ?? []
        const entityId = targetIds.find(id => dm.entities.some(e => e.id === id))
        const relationshipId = targetIds.find(id => dm.relationships.some(r => r.id === id))
        const attrId = targetIds.find(id => dm.entities.some(e => e.attributes.some(a => a.id === id)))
        const enumId = targetIds.find(id => dm.enums?.some(e => e.id === id))
        if (entityId) set({ selectedEntityId: entityId, selectedRelationshipId: null, selectedEnumId: null })
        else if (relationshipId) set({ selectedRelationshipId: relationshipId, selectedEntityId: null, selectedEnumId: null })
        else if (attrId) {
          const owner = dm.entities.find(e => e.attributes.some(a => a.id === attrId))
          if (owner) set({ selectedEntityId: owner.id, selectedRelationshipId: null, selectedEnumId: null })
        } else if (enumId) set({ selectedEnumId: enumId, selectedEntityId: null, selectedRelationshipId: null })
      }
    },

    loadDoc: doc => {
      commit(doc)
      set({
        selectedStateId: null, selectedTransitionId: null, focus: null,
        selectedPetriPlaceId: null, selectedPetriTransitionId: null, petriSim: IDLE_PETRI_SIM,
        selectedEntityId: null, selectedRelationshipId: null, selectedEnumId: null,
      })
    },

    loadSample: (id) => {
      const sample = SAMPLES.find(s => s.id === id)
      if (!sample) return
      commit(sample.build())
      set({
        selectedStateId: null, selectedTransitionId: null, focus: null,
        selectedPetriPlaceId: null, selectedPetriTransitionId: null, petriSim: IDLE_PETRI_SIM,
        selectedEntityId: null, selectedRelationshipId: null, selectedEnumId: null,
      })
    },
  }
})