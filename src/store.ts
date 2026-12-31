import { create } from 'zustand'
import { START_ID } from './types'
import type {
  ChapterId, DocumentModel, FunctionalRule, Issue, PetriModel, PetriPlace,
  PetriTransition, SeqMessage, SeqParticipant, SequenceDiagram, SimLogEntry,
  SmState, SmTransition, StateMachine, UseCase,
} from './types'
import { isDocument, migrateDocument } from './migrate'
import { sampleDocument } from './sample'
import { validateDocument } from './crosscheck'
import { derivePetriFromMachine } from './petri'
import { fire, initialMarking } from './petrianalysis'
import type { Marking } from './petrianalysis'
import type { ParsedSequenceDiagram } from './seqimport'

const STORAGE_KEY = 'sdd-editor-prototype:v1'

let counter = 0
export function uid(prefix: string): string {
  counter += 1
  return `${prefix}-${Date.now().toString(36)}-${counter}`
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
      // documents (chapters 2/4 as free HTML) — nothing is lost.
      const migrated = migrateDocument(JSON.parse(raw))
      if (isDocument(migrated)) {
        // belt and braces: isDocument does not check chapter 6 — a document
        // that slipped through without a Petri model gets the derivation
        // here, so no page can ever meet an undefined net.
        if (!migrated.petri) migrated.petri = derivePetriFromMachine(migrated.machine)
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
 * Runtime state of the Petri firing simulation (chapter 6) — the current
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

  // --- chapter 6: the independent Petri model -------------------------------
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

  focusIssue(issue: Issue): void
  loadDoc(doc: DocumentModel): void
  resetSample(): void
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
  /** Convenience: apply a function to one sequence diagram of chapter 3. */
  const withDiagram = (diagramId: string, fn: (d: SequenceDiagram) => SequenceDiagram) => {
    commit({
      ...get().doc,
      diagrams: get().doc.diagrams.map(d => (d.id === diagramId ? fn(d) : d)),
    })
  }
  /** Convenience: apply a function to the Petri model of chapter 6. */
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
      }
      commit({ ...get().doc, diagrams: [...diagrams, diagram] })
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

    // "Import PlantUML…" — the parser delivers names, the model stores ids:
    // stamp fresh ids and resolve every From/To against the diagram's own
    // participants (case-insensitive, like the Markdown/AsciiDoc importer).
    importSequences: parsed => {
      const diagrams = get().doc.diagrams
      const added = parsed.map((d, i) => {
        const id = uid('seq')
        const participants: SeqParticipant[] = d.participants.map(p => ({ id: uid('part'), name: p.name, kind: p.kind }))
        const idByName = new Map<string, string>()
        for (const p of participants) idByName.set(p.name.trim().toLowerCase(), p.id)
        const messages: SeqMessage[] = d.messages.map(m => {
          const from = idByName.get(m.from.trim().toLowerCase()) ?? participants[0]?.id ?? ''
          const to = m.kind === 'self' ? from : (idByName.get(m.to.trim().toLowerCase()) ?? from)
          return { id: uid('msg'), from, to, kind: m.kind, label: m.label }
        })
        return {
          id,
          title: d.title || `Sequence diagram ${diagrams.length + i + 1}`,
          useCase: '',
          participants,
          messages,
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

    // --- chapter 6: the independent Petri model -------------------------------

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

    focusIssue: issue => {
      if (issue.stateIds.length > 0) {
        const id = issue.stateIds[0]
        set({ selectedStateId: id, selectedTransitionId: null, focus: { kind: 'state', id, ts: Date.now() } })
      } else if (issue.transitionIds.length > 0) {
        const id = issue.transitionIds[0]
        set({ selectedTransitionId: id, selectedStateId: null, focus: { kind: 'transition', id, ts: Date.now() } })
      } else if (issue.chapter === 'petri' && (issue.targetIds?.length ?? 0) > 0) {
        // Petri issues target place/transition ids of chapter 6 — pick the
        // first one that still exists and select it on the Petri canvas.
        const petri = get().doc.petri
        const targetIds = issue.targetIds ?? []
        const placeId = targetIds.find(id => petri.places.some(p => p.id === id))
        const transitionId = targetIds.find(id => petri.transitions.some(t => t.id === id))
        if (placeId) set({ selectedPetriPlaceId: placeId, selectedPetriTransitionId: null })
        else if (transitionId) set({ selectedPetriTransitionId: transitionId, selectedPetriPlaceId: null })
      }
    },

    loadDoc: doc => {
      commit(doc)
      set({
        selectedStateId: null, selectedTransitionId: null, focus: null,
        selectedPetriPlaceId: null, selectedPetriTransitionId: null, petriSim: IDLE_PETRI_SIM,
      })
    },

    resetSample: () => {
      commit(sampleDocument())
      set({
        selectedStateId: null, selectedTransitionId: null, focus: null,
        selectedPetriPlaceId: null, selectedPetriTransitionId: null, petriSim: IDLE_PETRI_SIM,
      })
    },
  }
})