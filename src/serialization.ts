import { START_ID, SEQ_PARTICIPANT_KINDS } from './types'
import type {
  DataModelEntity, DocumentModel, FunctionalRule, PetriModel, PetriPlace, PetriTransition,
  SeqFragment, SeqFragmentKind, SeqMessage, SeqMessageKind, SeqParticipant, SeqParticipantKind,
  SequenceDiagram, SmState, SmTransition, StateMachine, UseCase,
} from './types'
import { toPlantUml, toSequencePlantUml, toUseCasePlantUml } from './exporters'
import { parseSequencePlantUml } from './seqimport'
import { autoLayoutPositions } from './layout'
import { derivePetriFromMachine } from './petri'
import { parseDbml, toDbml } from './dbml'
import { asciiDocToHtml, htmlToAsciiDoc, htmlToMarkdown, markdownToHtml } from './richtext'
import { emptyDataModel, isDocument, migrateDocument } from './migrate'

/**
 * Whole-document serialization: every chapter (1 Introduction, 2 Data Model,
 * 3 Use Cases, 4 Sequence Diagrams, 5 State Machine, 6 Functional Rules,
 * 7 Petri Model) in one Markdown or AsciiDoc file, following the structure of
 * the my-sdd templates, plus importers that read the files back into the
 * document model (round-trip).
 *
 * Chapters are located by their heading *name*, not their number — files
 * exported before chapter 3 existed (state machine numbered 3) still import,
 * files predating the data model get an empty one, and files predating the
 * Petri model get one derived from the machine.
 *
 * The data model travels as a **DBML block** — the chapter's own interchange
 * format (parsed by @dbml/core on import), not as tables: entity and
 * attribute descriptions are DBML notes, and the block renders in dbdiagram.io
 * and Kroki as-is.
 *
 * The state machine travels twice on purpose: as a PlantUML block (the
 * diagram, renderable by any PlantUML tool) and as the my-sdd transition
 * table (the authoritative source for trigger/guard/action/UC/test columns).
 * On import the table wins; the PlantUML block supplies state names,
 * descriptions and initial/final stereotypes. Sequence diagrams follow the
 * same pattern: participants/messages tables are authoritative, the PlantUML
 * block is the renderable derivative (and a fallback for hand-written files).
 */

/* ================= shared helpers ================= */

function slugify(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return slug || 'state'
}

function unique(ids: Set<string>, base: string): string {
  if (!ids.has(base)) {
    ids.add(base)
    return base
  }
  let n = 2
  while (ids.has(`${base}-${n}`)) n += 1
  const id = `${base}-${n}`
  ids.add(id)
  return id
}

/** Markdown table cell: escape pipes, collapse whitespace. */
function mdCell(text: string): string {
  return text.replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|')
}

/** Split a table row into trimmed, unescaped cells (honours `\|` escapes). */
function splitCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return trimmed
    .split(/(?<!\\)\|/)
    .map(c => c.trim().replace(/\\\|/g, '|'))
}

/** Markdown table cell splitter (kept as a named helper for readability). */
const mdCells = splitCells

/**
 * A table separator row — every cell is dashes, optionally with alignment
 * colons (`|---|:--:|`). The old prefix check (`^\|?[\s:-]+\|`) also matched
 * *data* rows whose first cell is empty and that carry a hyphen anywhere
 * (`|  | Failure flow | @TODO - ... |`) — those were silently dropped.
 */
const isTableSep = (line: string): boolean => {
  const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|')
  return cells.length > 0 && cells.every(c => /^\s*:?-+:?\s*$/.test(c))
}

/* ================= PlantUML (re-)parsing ================= */

interface PumlState {
  alias: string
  name: string
  initial: boolean
  final: boolean
  description: string
}

function parsePuml(puml: string): { name: string; states: PumlState[]; arrows: { from: string; to: string; label: string }[] } {
  const states: PumlState[] = []
  const arrows: { from: string; to: string; label: string }[] = []
  let name = ''

  for (const raw of puml.split('\n')) {
    const line = raw.trim()
    const start = line.match(/^@startuml\s*(.*)$/)
    if (start) {
      name = start[1].trim()
      continue
    }
    const state = line.match(/^state\s+"(.+?)"\s+as\s+(\S+)(.*)$/)
    if (state) {
      states.push({
        alias: state[2],
        name: state[1],
        initial: state[3].includes('<<initial>>'),
        final: state[3].includes('<<final>>'),
        description: '',
      })
      continue
    }
    const note = line.match(/^note\s+(?:right|left)\s+of\s+(\S+)\s*:\s*(.*)$/)
    if (note) {
      const target = states.find(s => s.alias === note[1])
      if (target) target.description = note[2].trim()
      continue
    }
    const arrow = line.match(/^(\[\*\]|\S+)\s*-->\s*(\[\*\]|\S+)(?:\s*:\s*(.*))?$/)
    if (arrow && !line.startsWith('hide ')) {
      arrows.push({ from: arrow[1], to: arrow[2], label: (arrow[3] ?? '').trim() })
    }
  }
  return { name, states, arrows }
}

/** Split a `trigger [guard] / action` label back into its parts. */
function parseLabel(label: string): { trigger: string; guard: string; action: string } {
  const guardMatch = label.match(/\[([^\]]*)\]/)
  const guard = guardMatch ? guardMatch[1].trim() : ''
  const slash = label.indexOf('/')
  let trigger = label
  let action = ''
  if (slash >= 0) {
    trigger = label.slice(0, slash)
    action = label.slice(slash + 1).trim()
  }
  if (guardMatch) trigger = trigger.replace(guardMatch[0], '')
  return { trigger: trigger.trim(), guard, action }
}

/**
 * Build the state machine from the two carriers: state names/descriptions/
 * stereotypes come from the PlantUML block, transitions from the table (the
 * table is authoritative — it carries guard/action/UC/test columns). When no
 * table exists, transitions are parsed from the PlantUML arrows.
 */
function buildStateMachine(machineName: string, puml: string, tableRows: string[][]): StateMachine {
  const parsed = parsePuml(puml)
  const idByAlias = new Map<string, string>()
  const idByName = new Map<string, string>()
  const usedIds = new Set<string>()
  const states: SmState[] = []

  const addState = (name: string, initial: boolean, final: boolean, description: string): SmState => {
    const id = unique(usedIds, `st-${slugify(name)}`)
    const state: SmState = { id, name, description, initial, final, position: { x: 0, y: 0 } }
    states.push(state)
    idByName.set(name.trim().toLowerCase(), id)
    return state
  }

  for (const s of parsed.states) {
    const state = addState(s.name, s.initial, s.final, s.description)
    idByAlias.set(s.alias, state.id)
  }

  // Resolve a table cell ("[*]" or a state name) to an id, creating the state
  // on demand so hand-written files with unknown names still import.
  const resolve = (cell: string): string => {
    const value = cell.trim()
    if (value === '[*]') return START_ID
    const existing = idByName.get(value.toLowerCase())
    if (existing) return existing
    const created = addState(value, states.length === 0, false, '')
    return created.id
  }

  const transitions: SmTransition[] = []
  if (tableRows.length > 0) {
    for (const row of tableRows) {
      // columns: # | Source state | Trigger | Guard | Action | Target state | Use case | Test ref
      const [, source, trigger, guard, action, target, useCase, testRef] = row
      transitions.push({
        id: `t-${String(transitions.length + 1).padStart(2, '0')}`,
        source: resolve(source ?? ''),
        target: resolve(target ?? ''),
        trigger: (trigger ?? '').trim(),
        guard: (guard ?? '').trim(),
        action: (action ?? '').trim(),
        useCase: (useCase ?? '').trim(),
        testRef: (testRef ?? '').trim(),
      })
    }
  } else {
    for (const arrow of parsed.arrows) {
      if (arrow.from === '[*]' && arrow.to === '[*]') continue
      const { trigger, guard, action } = parseLabel(arrow.label)
      transitions.push({
        id: `t-${String(transitions.length + 1).padStart(2, '0')}`,
        source: arrow.from === '[*]' ? START_ID : (idByAlias.get(arrow.from) ?? resolve(arrow.from)),
        target: arrow.to === '[*]' ? START_ID : (idByAlias.get(arrow.to) ?? resolve(arrow.to)),
        trigger,
        guard,
        action,
        useCase: '',
        testRef: '',
      })
    }
  }

  // An entry transition from [*] marks the initial state (unless a stereotype did).
  for (const t of transitions) {
    if (t.source === START_ID && !states.find(s => s.id === t.target)?.initial) {
      const target = states.find(s => s.id === t.target)
      if (target) target.initial = true
    }
  }

  const machine: StateMachine = { name: machineName || parsed.name || 'State machine', states, transitions }
  // Markdown/AsciiDoc files carry no positions — lay the states out cleanly.
  const positions = autoLayoutPositions(machine)
  for (const s of machine.states) s.position = positions[s.id] ?? { x: 0, y: 0 }
  return machine
}

/* ================= chapter 3 / 6 builders ================= */

/**
 * Grid layout for data-model entities that arrive without positions (file
 * imports) — the same grid the store's auto-layout uses, so imported models
 * look like added ones.
 */
function autoLayoutDataModelGrid(entities: DataModelEntity[]): DataModelEntity[] {
  return entities.map((entity, i) => ({
    ...entity,
    position: { x: 60 + (i % 3) * 380, y: 60 + Math.floor(i / 3) * 320 },
  }))
}

function buildUseCase(
  heading: string,
  fields: Map<string, string>,
  goal: string,
  preconditions: string[],
  mainFlow: string[][],
  postcondition: string,
  extensions: string[][],
  ruleRefs: string[],
  includes: string[],
  extendsRef: string,
): UseCase {
  const ref = fields.get('UC ID') || (heading.match(/^(UC-\d+)/)?.[1] ?? '')
  const title = heading.replace(/^(UC-\d+)\s*[·\-–:]\s*/, '').trim() || fields.get('Title') || ''
  // stable ids derived from the UC ref (uc-01), so round-trips keep them
  const digits = ref.match(/(\d+)$/)?.[1]
  const ucId = digits ? `uc-${digits.padStart(2, '0')}` : `uc-new-${(useCaseCounter += 1)}`
  // The exporters write "none" for an empty secondary-actors field — map the
  // placeholder back so export → import is stable (a secondary actor literally
  // named "none" is pathological; the export convention wins).
  const secondary = fields.get('Secondary actors') ?? ''
  return {
    id: ucId,
    ref,
    title,
    primaryActor: fields.get('Primary actor') ?? '',
    secondaryActors: secondary === 'none' ? '' : secondary,
    trigger: fields.get('Trigger') ?? '',
    goal,
    preconditions,
    mainFlow: mainFlow.map((row, i) => ({
      id: `${ucId}-f${i + 1}`,
      actor: row[0] ?? '',
      action: row[1] ?? '',
      systemResponse: row[2] ?? '',
    })),
    postcondition,
    extensions: extensions.map((row, i) => ({
      id: `${ucId}-x${i + 1}`,
      step: row[0] ?? '',
      condition: row[1] ?? '',
      behavior: row[2] ?? '',
      backTo: row[3] ?? '',
    })),
    ruleRefs,
    includes,
    extends: extendsRef,
  }
}

let useCaseCounter = 1

function buildRules(rows: string[][]): FunctionalRule[] {
  return rows.map((row, i) => ({
    id: `rule-${String(i + 1).padStart(2, '0')}`,
    ref: (row[0] ?? '').trim(),
    description: (row[1] ?? '').trim(),
    source: (row[2] ?? '').trim(),
  }))
}

/* ================= chapter 7 (petri model) builder ================= */

/** Truthy spellings of the "Final" column — anything else is false. */
const PETRI_FINAL_TRUE = new Set(['yes', 'true', 'x', '1', 'final', 'end'])

/**
 * Build the Petri model from the chapter-7 tables. Places are keyed by name
 * (like the state machine's transitions); unknown names in the arc columns
 * create the place on demand, so hand-written files still import. Ids follow
 * the sequential `pl-NN` / `pt-NN` scheme — the same one the sample uses — so
 * export → import stays deep-equal.
 *
 * placeRows: Place | Initial tokens | Final | Description
 * transRows: # | Transition | Input places | Output places | Use case | Test ref
 */
function buildPetri(netName: string, placeRows: string[][], transRows: string[][]): PetriModel {
  const places: PetriPlace[] = []
  const idByName = new Map<string, string>()

  const addPlace = (name: string): PetriPlace => {
    const place: PetriPlace = {
      id: `pl-${String(places.length + 1).padStart(2, '0')}`,
      name,
      description: '',
      tokens: 0,
      final: false,
      position: { x: 0, y: 0 }, // laid out below — files carry no positions
    }
    places.push(place)
    idByName.set(name.trim().toLowerCase(), place.id)
    return place
  }

  for (const row of placeRows) {
    // columns: Place | Initial tokens | Final | Description
    const name = (row[0] ?? '').trim()
    if (!name) continue
    const tokens = Math.max(0, Math.trunc(Number.parseInt((row[1] ?? '').trim(), 10) || 0))
    const final = PETRI_FINAL_TRUE.has((row[2] ?? '').trim().toLowerCase())
    const description = (row[3] ?? '').trim()
    const existing = places.find(p => p.id === idByName.get(name.toLowerCase()))
    if (existing) {
      // duplicate row for a known place — keep the first, note the collision
      existing.description = existing.description || description
      continue
    }
    const place = addPlace(name)
    place.tokens = tokens
    place.final = final
    place.description = description
  }

  const resolve = (cell: string): string => {
    const name = cell.trim()
    const existing = idByName.get(name.toLowerCase())
    if (existing) return existing
    return addPlace(name).id
  }

  const transitions: PetriTransition[] = transRows.map((row, i) => {
    // columns: # | Transition | Input places | Output places | Use case | Test ref
    const splitNames = (cell: string) =>
      cell.split(',').map(s => s.trim()).filter(s => s.length > 0).map(resolve)
    return {
      id: `pt-${String(i + 1).padStart(2, '0')}`,
      name: (row[1] ?? '').trim(),
      input: splitNames(row[2] ?? ''),
      output: splitNames(row[3] ?? ''),
      useCase: (row[4] ?? '').trim(),
      testRef: (row[5] ?? '').trim(),
    }
  })

  const petri: PetriModel = { name: netName, places, transitions }
  // Files carry no positions — lay the places out on a grid.
  const positions = autoLayoutPetriGrid(places.length)
  for (const place of petri.places) place.position = positions[place.id] ?? { x: 0, y: 0 }
  return petri
}

/** Same grid the store's auto-layout uses — imported nets look like added ones. */
function autoLayoutPetriGrid(count: number): Record<string, { x: number; y: number }> {
  const positions: Record<string, { x: number; y: number }> = {}
  for (let i = 0; i < count; i += 1) {
    positions[`pl-${String(i + 1).padStart(2, '0')}`] = { x: 80 + (i % 4) * 300, y: 100 + Math.floor(i / 4) * 220 }
  }
  return positions
}

/* ================= chapter 4 (sequence diagrams) builders ================= */

/** Reset per import so the generated `seq-NN` ids are deterministic. */
let sequenceCounter = 0

const PARTICIPANT_KIND_SET = new Set<string>(SEQ_PARTICIPANT_KINDS)
const MESSAGE_KIND_SET = new Set<string>(['sync', 'return', 'async', 'lost', 'self'])

function normalizeParticipantKind(raw: string | undefined): SeqParticipantKind {
  const kind = (raw ?? '').trim().toLowerCase()
  return (PARTICIPANT_KIND_SET.has(kind) ? kind : 'participant') as SeqParticipantKind
}

/** Tolerant message-kind parser: accepts the model values and arrow tokens. */
function normalizeMessageKind(raw: string | undefined): SeqMessageKind {
  const kind = (raw ?? '').trim().toLowerCase()
  if (MESSAGE_KIND_SET.has(kind)) return kind as SeqMessageKind
  if (kind.includes('->>')) return 'async'
  if (kind.includes('->x') || kind.includes('--x')) return 'lost'
  if (kind.includes('-->')) return 'return'
  return 'sync'
}

const FRAGMENT_KIND_SET = new Set<string>(['alt', 'opt', 'loop'])

/** Tolerant fragment-kind parser — unknown kinds fall back to `alt` (the most expressive). */
function normalizeFragmentKind(raw: string | undefined): SeqFragmentKind {
  const kind = (raw ?? '').trim().toLowerCase()
  return (FRAGMENT_KIND_SET.has(kind) ? kind : 'alt') as SeqFragmentKind
}

/**
 * Fallback parse of a hand-written sequence PlantUML block (used only when a
 * diagram carries no participants/messages tables). Delegates to the shared
 * parser of seqimport.ts — the very one the "Import PlantUML…" dialog of
 * chapter 4 uses — so hand-written files profit from everything it accepts:
 * all eight participant kinds, implicit participants, every arrow flavour,
 * quoted names, `as` aliases and top-level alt/opt/loop fragments.
 */
function parseSequencePuml(puml: string): {
  participants: { name: string; kind: SeqParticipantKind }[]
  messages: { from: string; to: string; kind: SeqMessageKind; label: string; fragment?: number; branch?: number }[]
  fragments: { kind: SeqFragmentKind; conditions: string[] }[]
} {
  const parsed = parseSequencePlantUml(puml).diagrams[0]
  return parsed
    ? { participants: parsed.participants, messages: parsed.messages, fragments: parsed.fragments }
    : { participants: [], messages: [], fragments: [] }
}

/**
 * Build one sequence diagram from the carriers: the participants/messages
 * tables are authoritative (they carry kind and label columns); the PlantUML
 * block is only parsed when the tables are absent (hand-written files).
 *
 * Table columns — participants: `Name | Kind`; messages:
 * `# | From | To | Type | Message` (From/To hold participant *names*), plus
 * `Fragment | Branch` when the diagram has fragments (the fragment's 1-based
 * number from the fragments table, and the zero-based alt branch); fragments:
 * `# | Kind | Condition`, one row per branch condition.
 */
function buildSequenceDiagram(
  baseId: string,
  title: string,
  useCase: string,
  participantRows: string[][],
  messageRows: string[][],
  fragmentRows: string[][],
  puml: string,
): SequenceDiagram {
  const participants: SeqParticipant[] = []
  const idByName = new Map<string, string>()

  const addParticipant = (name: string, kind: SeqParticipantKind): SeqParticipant => {
    const participant: SeqParticipant = { id: `${baseId}-p${participants.length + 1}`, name, kind }
    participants.push(participant)
    idByName.set(name.trim().toLowerCase(), participant.id)
    return participant
  }

  // Fragments are built first — messages reference them by their 1-based
  // number. Source: the fragments table (authoritative), or in the
  // hand-written fallback the parsed PlantUML block.
  const fragments: SeqFragment[] = []
  const fragmentByNo = new Map<number, SeqFragment>()
  for (const row of fragmentRows) {
    // columns: # | Kind | Condition — rows sharing a number are the branches
    const no = Number.parseInt((row[0] ?? '').trim(), 10)
    if (!Number.isFinite(no) || no < 1) continue
    let fragment = fragmentByNo.get(no)
    if (!fragment) {
      fragment = { id: `${baseId}-frag${fragments.length + 1}`, kind: normalizeFragmentKind(row[1]), conditions: [] }
      fragments.push(fragment)
      fragmentByNo.set(no, fragment)
    }
    fragment.conditions.push((row[2] ?? '').trim())
  }

  let fromPuml = false
  let pumlFallback: ReturnType<typeof parseSequencePuml> | null = null
  if (participantRows.length > 0) {
    for (const row of participantRows) {
      const name = (row[0] ?? '').trim()
      if (name) addParticipant(name, normalizeParticipantKind(row[1]))
    }
  } else if (puml.trim()) {
    pumlFallback = parseSequencePuml(puml)
    for (const participant of pumlFallback.participants) {
      addParticipant(participant.name, participant.kind)
    }
    pumlFallback.fragments.forEach((fragment, i) => {
      const built: SeqFragment = { id: `${baseId}-frag${fragments.length + 1}`, kind: fragment.kind, conditions: [...fragment.conditions] }
      fragments.push(built)
      fragmentByNo.set(i + 1, built)
    })
    fromPuml = true
  }

  // Resolve a From/To cell (a participant name) to its id; unknown names become
  // new participants so hand-written messages are never silently dropped.
  const resolve = (name: string): string => {
    const clean = name.trim()
    const existing = idByName.get(clean.toLowerCase())
    if (existing) return existing
    if (!clean) return participants[0]?.id ?? ''
    return addParticipant(clean, 'participant').id
  }

  const messages: SeqMessage[] = []
  if (messageRows.length > 0) {
    messageRows.forEach((row, i) => {
      // columns: # | From | To | Type | Message | Fragment | Branch
      // (the last two only when the diagram has fragments)
      const [, from, to, type, label, fragCell, branchCell] = row
      const message: SeqMessage = {
        id: `${baseId}-m${i + 1}`,
        from: resolve(from ?? ''),
        to: resolve(to ?? ''),
        kind: normalizeMessageKind(type),
        label: (label ?? '').trim(),
      }
      const fragNo = Number.parseInt((fragCell ?? '').trim(), 10)
      const fragment = Number.isFinite(fragNo) ? fragmentByNo.get(fragNo) : undefined
      if (fragment) {
        message.fragment = fragment.id
        const branchNo = Number.parseInt((branchCell ?? '').trim(), 10)
        if (Number.isFinite(branchNo) && branchNo >= 0) message.branch = branchNo
      }
      messages.push(message)
    })
  } else if (fromPuml && pumlFallback) {
    pumlFallback.messages.forEach((message, i) => {
      const built: SeqMessage = {
        id: `${baseId}-m${i + 1}`,
        from: resolve(message.from),
        to: resolve(message.to),
        kind: message.kind,
        label: message.label,
      }
      // the parser references fragments by index — remap to the generated ids
      const fragment = message.fragment !== undefined ? fragmentByNo.get(message.fragment + 1) : undefined
      if (fragment) {
        built.fragment = fragment.id
        if (message.branch !== undefined) built.branch = message.branch
      }
      messages.push(built)
    })
  }

  return { id: baseId, title, useCase, participants, messages, fragments }
}

/* ================= Markdown export ================= */

export function toMarkdown(doc: DocumentModel): string {
  const out: string[] = []
  out.push(`# ${doc.title}`)
  out.push('')

  out.push('## 1. Introduction')
  out.push('')
  // +1: the introduction's h2/h3 nest under the chapter heading
  const intro = htmlToMarkdown(doc.intro, 1)
  out.push(intro || '(no introduction yet)')
  out.push('')

  out.push('## 2. Data Model')
  out.push('')
  // The chapter's own interchange format travels as a DBML block — no tables:
  // the block renders in dbdiagram.io / Kroki and parses back losslessly.
  out.push(`Model: ${doc.datamodel.name}`)
  out.push('')
  out.push('```dbml')
  out.push(toDbml(doc.datamodel).trimEnd())
  out.push('```')
  out.push('')

  out.push('## 3. Use Cases')
  // Overview diagram first — derived data, ignored on import (the UC tables
  // below are the source of truth).
  out.push('')
  out.push('```plantuml')
  out.push(toUseCasePlantUml(doc))
  out.push('```')
  for (const uc of doc.useCases) {
    out.push('')
    out.push(`### ${uc.ref} · ${uc.title}`)
    out.push('')
    out.push('| Field | Value |')
    out.push('|-------|-------|')
    out.push(`| UC ID | ${mdCell(uc.ref)} |`)
    out.push(`| Primary actor | ${mdCell(uc.primaryActor)} |`)
    out.push(`| Secondary actors | ${mdCell(uc.secondaryActors || 'none')} |`)
    out.push(`| Trigger | ${mdCell(uc.trigger)} |`)
    out.push('')
    if (uc.goal.trim()) {
      out.push(`**Goal:** ${mdCell(uc.goal)}`)
      out.push('')
    }
    if (uc.preconditions.length > 0) {
      out.push('**Preconditions:**')
      out.push('')
      uc.preconditions.forEach((p, i) => out.push(`- P-${i + 1}: ${mdCell(p)}`))
      out.push('')
    }
    if (uc.mainFlow.length > 0) {
      out.push('**Main flow:**')
      out.push('')
      out.push('| Step | Actor | Action | System response |')
      out.push('|------|-------|--------|-----------------|')
      uc.mainFlow.forEach((step, i) => {
        out.push(`| ${i + 1} | ${mdCell(step.actor)} | ${mdCell(step.action)} | ${mdCell(step.systemResponse)} |`)
      })
      out.push('')
    }
    if (uc.postcondition.trim()) {
      out.push(`**Postcondition:** ${mdCell(uc.postcondition)}`)
      out.push('')
    }
    if (uc.extensions.length > 0) {
      out.push('**Extensions:**')
      out.push('')
      out.push('| Step | Condition (guard) | Behavior | Back to step |')
      out.push('|------|-------------------|----------|--------------|')
      for (const ext of uc.extensions) {
        out.push(`| ${mdCell(ext.step)} | ${mdCell(ext.condition)} | ${mdCell(ext.behavior)} | ${mdCell(ext.backTo)} |`)
      }
      out.push('')
    }
    if (uc.ruleRefs.length > 0) {
      out.push(`**Business rules exercised:** ${uc.ruleRefs.map(mdCell).join(', ')}`)
      out.push('')
    }
    // UML relations — exported only when used, so documents without them
    // round-trip byte-identical.
    const includes = uc.includes.map(r => r.trim()).filter(Boolean)
    if (includes.length > 0) {
      out.push(`**Includes:** ${includes.map(mdCell).join(', ')}`)
      out.push('')
    }
    if (uc.extends.trim()) {
      out.push(`**Extends:** ${mdCell(uc.extends.trim())}`)
      out.push('')
    }
  }

  out.push('')
  out.push('## 4. Sequence Diagrams')
  if (doc.diagrams.length === 0) {
    out.push('')
    out.push('(no sequence diagrams yet)')
  }
  for (const diagram of doc.diagrams) {
    out.push('')
    out.push(`### ${mdCell(diagram.title)}`)
    out.push('')
    // The traceability link to chapter 3 — authoritative on import.
    if (diagram.useCase.trim()) {
      out.push(`**Use case:** ${mdCell(diagram.useCase.trim())}`)
      out.push('')
    }
    // The rendered diagram next; the tables below are authoritative on import.
    out.push('```plantuml')
    out.push(toSequencePlantUml(diagram))
    out.push('```')
    out.push('')
    out.push('| Name | Kind |')
    out.push('|------|------|')
    for (const participant of diagram.participants) {
      out.push(`| ${mdCell(participant.name)} | ${mdCell(participant.kind)} |`)
    }
    out.push('')
    // Fragments export only when used: one row per branch condition, keyed by
    // the 1-based number the messages table references in its Fragment column.
    const withFragments = diagram.fragments.length > 0
    if (withFragments) {
      out.push('| # | Kind | Condition |')
      out.push('|---|------|-----------|')
      diagram.fragments.forEach((fragment, i) => {
        for (const condition of fragment.conditions) {
          out.push(`| ${i + 1} | ${mdCell(fragment.kind)} | ${mdCell(condition)} |`)
        }
      })
      out.push('')
    }
    if (withFragments) {
      out.push('| # | From | To | Type | Message | Fragment | Branch |')
      out.push('|---|------|----|------|---------|----------|--------|')
    } else {
      out.push('| # | From | To | Type | Message |')
      out.push('|---|------|----|------|---------|')
    }
    diagram.messages.forEach((message, i) => {
      const from = diagram.participants.find(p => p.id === message.from)?.name ?? message.from
      const to = diagram.participants.find(p => p.id === message.to)?.name ?? message.to
      const fragNo = message.fragment ? diagram.fragments.findIndex(f => f.id === message.fragment) : -1
      const fragCell = fragNo >= 0 ? String(fragNo + 1) : ''
      const branchCell = fragNo >= 0 && message.branch !== undefined ? String(message.branch) : ''
      out.push(withFragments
        ? `| ${i + 1} | ${mdCell(from)} | ${mdCell(to)} | ${mdCell(message.kind)} | ${mdCell(message.label)} | ${fragCell} | ${branchCell} |`
        : `| ${i + 1} | ${mdCell(from)} | ${mdCell(to)} | ${mdCell(message.kind)} | ${mdCell(message.label)} |`)
    })
  }
  out.push('')

  out.push('## 5. State Machine')
  out.push('')
  out.push(`Entity: ${doc.machine.name}`)
  out.push('')
  out.push('```plantuml')
  out.push(toPlantUml(doc.machine))
  out.push('```')
  out.push('')
  out.push('| # | Source state | Trigger | Guard | Action | Target state | Use case | Test ref |')
  out.push('|---|--------------|---------|-------|--------|--------------|----------|----------|')
  doc.machine.transitions.forEach((t, i) => {
    const source = t.source === START_ID ? '[*]' : doc.machine.states.find(s => s.id === t.source)?.name ?? t.source
    const target = doc.machine.states.find(s => s.id === t.target)?.name ?? t.target
    out.push(`| T-${String(i + 1).padStart(2, '0')} | ${mdCell(source)} | ${mdCell(t.trigger)} | ${mdCell(t.guard)} | ${mdCell(t.action)} | ${mdCell(target)} | ${mdCell(t.useCase)} | ${mdCell(t.testRef)} |`)
  })

  out.push('')
  out.push('## 6. Functional Rules')
  out.push('')
  out.push('| Rule ID | Description | Source |')
  out.push('|---------|-------------|--------|')
  for (const rule of doc.rules) {
    out.push(`| ${mdCell(rule.ref)} | ${mdCell(rule.description)} | ${mdCell(rule.source)} |`)
  }

  out.push('')
  out.push('## 7. Petri Model')
  out.push('')
  out.push(`Net: ${doc.petri.name}`)
  out.push('')
  const placeName = (id: string) => doc.petri.places.find(p => p.id === id)?.name ?? id
  out.push('| Place | Initial tokens | Final | Description |')
  out.push('|-------|----------------|-------|-------------|')
  for (const place of doc.petri.places) {
    out.push(`| ${mdCell(place.name)} | ${place.tokens} | ${place.final ? 'yes' : 'no'} | ${mdCell(place.description)} |`)
  }
  out.push('')
  out.push('| # | Transition | Input places | Output places | Use case | Test ref |')
  out.push('|---|------------|--------------|---------------|----------|----------|')
  doc.petri.transitions.forEach((t, i) => {
    out.push(`| PT-${String(i + 1).padStart(2, '0')} | ${mdCell(t.name)} | ${mdCell(t.input.map(placeName).join(', '))} | ${mdCell(t.output.map(placeName).join(', '))} | ${mdCell(t.useCase)} | ${mdCell(t.testRef)} |`)
  })
  out.push('')
  return out.join('\n')
}

/* ================= Markdown import ================= */

/**
 * Normalize a chapter heading to its lookup key: "3. Sequence Diagrams" and
 * "Sequence Diagrams" both become "sequence diagrams". Keying by name (not
 * number) keeps files exported before chapter 3 existed importable.
 */
function chapterNameKey(heading: string): string {
  return heading.toLowerCase().replace(/[^a-z]+/g, ' ').trim()
}

/** Split the markdown body into its numbered chapter sections, keyed by name. */
function markdownSections(text: string): { title: string; sections: Map<string, string[]> } {
  const lines = text.split('\n')
  let title = ''
  const sections = new Map<string, string[]>()
  let current: string | null = null
  for (const line of lines) {
    const h1 = title === '' ? line.match(/^#\s+(.*)$/) : null
    const h2 = line.match(/^##\s+\d+\.\s*(.*)$/)
    if (h1) {
      title = h1[1].trim()
    } else if (h2) {
      current = chapterNameKey(h2[1])
      sections.set(current, [])
    } else if (current !== null) {
      sections.get(current)!.push(line)
    }
  }
  return { title, sections }
}

/** Collect contiguous `| ... |` table rows (skipping header + separator). */
function markdownTableRows(lines: string[], from: number): { rows: string[][]; next: number } {
  const rows: string[][] = []
  let i = from
  let headerSeen = false
  while (i < lines.length && lines[i].trim().startsWith('|')) {
    if (!headerSeen) {
      headerSeen = true // first row is the header — skip it
    } else if (!isTableSep(lines[i])) {
      rows.push(mdCells(lines[i]))
    }
    i += 1
  }
  return { rows, next: i }
}

/** Split lines into `###`-style blocks: heading + its content lines. */
function splitHeadingBlocks(lines: string[], heading: RegExp): { heading: string; lines: string[] }[] {
  const blocks: { heading: string; lines: string[] }[] = []
  let current: { heading: string; lines: string[] } | null = null
  for (const line of lines) {
    const match = line.match(heading)
    if (match) {
      if (current) blocks.push(current)
      current = { heading: match[1].trim(), lines: [] }
    } else if (current) {
      current.lines.push(line)
    }
  }
  if (current) blocks.push(current)
  return blocks
}

export function fromMarkdown(text: string): DocumentModel | null {
  const { title, sections } = markdownSections(text)
  if (!sections.has('state machine')) return null // not one of our documents

  const intro = sections.has('introduction')
    ? markdownToHtml(sections.get('introduction')!.join('\n'), -1).replace(/<p>\(no introduction yet\)<\/p>/, '')
    : ''

  // --- chapter 2 (data model) — files predating it get an empty model ---
  const dmLines = sections.get('data model') ?? []
  let datamodelName = ''
  const dbmlLines: string[] = []
  let inDbml = false
  for (const line of dmLines) {
    const model = line.match(/^Model:\s*(.*)$/)
    if (model) {
      datamodelName = model[1].trim()
      continue
    }
    if (/^```dbml/.test(line.trim())) {
      inDbml = true
      continue
    }
    if (inDbml) {
      if (line.trim() === '```') inDbml = false
      else dbmlLines.push(line)
    }
  }
  let datamodel = emptyDataModel(datamodelName || 'Data model')
  if (dbmlLines.length > 0) {
    const parsed = parseDbml(dbmlLines.join('\n'))
    // A broken block must not sink the whole document — the chapter's import
    // dialog surfaces the errors; here we keep the empty fallback.
    if (parsed.ok) {
      datamodel = {
        ...parsed.model,
        entities: autoLayoutDataModelGrid(parsed.model.entities),
        name: datamodelName || parsed.model.name,
      }
    }
  }

  // --- chapter 3 (use cases) ---
  const useCases = splitHeadingBlocks(sections.get('use cases') ?? [], /^###\s+(.*)$/)
    .map(block => parseUseCaseBlock(block.heading, block.lines))

  // --- chapter 4 (sequence diagrams) ---
  sequenceCounter = 0
  const diagrams = splitHeadingBlocks(sections.get('sequence diagrams') ?? [], /^###\s+(.*)$/)
    .map(block => parseSequenceBlockMd(block.heading, block.lines))

  // --- chapter 5 (state machine) ---
  const smLines = sections.get('state machine') ?? []
  let machineName = ''
  const pumlLines: string[] = []
  const tableRows: string[][] = []
  let inFence = false
  for (let i = 0; i < smLines.length; i += 1) {
    const line = smLines[i]
    const entity = line.match(/^Entity:\s*(.*)$/)
    if (entity) {
      machineName = entity[1].trim()
      continue
    }
    if (/^```plantuml/.test(line.trim())) {
      inFence = true
      continue
    }
    if (inFence) {
      if (line.trim() === '```') inFence = false
      else pumlLines.push(line)
      continue
    }
    if (line.trim().startsWith('|')) {
      const { rows, next } = markdownTableRows(smLines, i)
      tableRows.push(...rows)
      i = next - 1
    }
  }
  const machine = buildStateMachine(machineName, pumlLines.join('\n'), tableRows)

  // --- chapter 6 (functional rules) ---
  const ruleRows: string[][] = []
  const ruleLines = sections.get('functional rules') ?? []
  for (let i = 0; i < ruleLines.length; i += 1) {
    if (ruleLines[i].trim().startsWith('|')) {
      const { rows, next } = markdownTableRows(ruleLines, i)
      ruleRows.push(...rows)
      i = next - 1
    }
  }

  // --- chapter 7 (petri model) — files predating it get a derived net ---
  const petriLines = sections.get('petri model')
  let petri: PetriModel
  if (!petriLines) {
    petri = derivePetriFromMachine(machine)
  } else {
    let netName = ''
    const placeRows: string[][] = []
    const transRows: string[][] = []
    for (let i = 0; i < petriLines.length; i += 1) {
      const net = petriLines[i].match(/^Net:\s*(.*)$/)
      if (net) {
        netName = net[1].trim()
        continue
      }
      if (petriLines[i].trim().startsWith('|')) {
        const { rows, next } = markdownTableRows(petriLines, i)
        // first table is the places, the second the transitions — told apart
        // by their header, so an empty places table cannot misroute rows
        const header = splitCells(petriLines[i]).map(c => c.trim().toLowerCase())
        if (header.includes('initial tokens')) placeRows.push(...rows)
        else transRows.push(...rows)
        i = next - 1
      }
    }
    petri = buildPetri(netName, placeRows, transRows)
  }

  return { title, intro, datamodel, useCases, diagrams, rules: buildRules(ruleRows), machine, petri }
}

/** Parse one `### <title>` sequence-diagram block: use-case link, participants/messages tables + PlantUML block. */
function parseSequenceBlockMd(heading: string, lines: string[]): SequenceDiagram {
  const participantRows: string[][] = []
  const messageRows: string[][] = []
  const fragmentRows: string[][] = []
  const pumlLines: string[] = []
  let useCase = ''
  let inFence = false
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (/^```plantuml/.test(line.trim())) {
      inFence = true
      continue
    }
    if (inFence) {
      if (line.trim() === '```') inFence = false
      else pumlLines.push(line)
      continue
    }
    const useCaseMatch = line.trim().match(/^\*\*Use case:\*\*\s*(.*)$/)
    if (useCaseMatch) {
      useCase = useCaseMatch[1].trim()
      continue
    }
    if (line.trim().startsWith('|')) {
      const { rows, next } = markdownTableRows(lines, i)
      // classify by column count: 2 = participants (Name|Kind), 3 = fragments
      // (#|Kind|Condition), 5 (or 7 with Fragment/Branch) = messages
      for (const row of rows) {
        if (row.length >= 5) messageRows.push(row)
        else if (row.length === 3) fragmentRows.push(row)
        else if (row.length === 2) participantRows.push(row)
      }
      i = next - 1
    }
  }
  const baseId = `seq-${String((sequenceCounter += 1)).padStart(2, '0')}`
  return buildSequenceDiagram(baseId, heading, useCase, participantRows, messageRows, fragmentRows, pumlLines.join('\n'))
}

/** Parse one `### UC-…` block: field table, labelled lines, flow tables. */
function parseUseCaseBlock(heading: string, lines: string[]): UseCase {
  const fields = new Map<string, string>()
  let goal = ''
  let postcondition = ''
  const preconditions: string[] = []
  let mainFlow: string[][] = []
  let extensions: string[][] = []
  let ruleRefs: string[] = []
  let includes: string[] = []
  let extendsRef = ''

  let mode: 'preconditions' | 'mainflow' | 'extensions' | null = null
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const trimmed = line.trim()

    if (trimmed.startsWith('|')) {
      const { rows, next } = markdownTableRows(lines, i)
      i = next - 1
      // classify by mode (set by the preceding **Main flow:** / **Extensions:**
      // label) and column count: 2 cols = field table, 4 cols = flow tables
      if (rows.length === 0) continue
      if (mode === 'extensions') {
        extensions.push(...rows)
      } else if (mode === 'mainflow') {
        mainFlow.push(...rows.map(r => r.slice(1)))
      } else if (rows[0].length === 2) {
        for (const row of rows) fields.set(row[0].trim(), (row[1] ?? '').trim())
      }
      continue
    }

    const labelled = trimmed.match(/^\*\*(.+?):\*\*\s*(.*)$/)
    if (labelled) {
      const [, label, value] = labelled
      switch (label.trim().toLowerCase()) {
        case 'goal': goal = value; mode = null; break
        case 'postcondition': postcondition = value; mode = null; break
        case 'preconditions': mode = 'preconditions'; break
        case 'main flow': mode = 'mainflow'; break
        case 'extensions': mode = 'extensions'; break
        case 'business rules exercised':
          ruleRefs = value.split(/[,;]/).map(r => r.trim()).filter(Boolean)
          mode = null
          break
        case 'includes':
          includes = value.split(/[,;]/).map(r => r.trim()).filter(Boolean)
          mode = null
          break
        case 'extends':
          extendsRef = value
          mode = null
          break
        default: mode = null
      }
      continue
    }

    if (mode === 'preconditions') {
      const pre = trimmed.match(/^-\s+(?:P-\d+:\s*)?(.*)$/)
      if (pre) preconditions.push(pre[1].trim())
    }
  }
  return buildUseCase(heading, fields, goal, preconditions, mainFlow, postcondition, extensions, ruleRefs, includes, extendsRef)
}

/* ================= AsciiDoc export ================= */

function adocTable(header: string[], rows: string[][], cols: string): string[] {
  const out = [`[cols="${cols}",options="header"]`, '|===', `|${header.map(mdCell).join(' |')}`]
  for (const row of rows) out.push(`|${row.map(mdCell).join(' |')}`)
  out.push('|===')
  return out
}

export function toAsciiDoc(doc: DocumentModel): string {
  const out: string[] = []
  out.push(`= ${doc.title}`)

  out.push('')
  out.push('== 1. Introduction')
  out.push('')
  // +1: the introduction's headings nest under the chapter heading
  const intro = htmlToAsciiDoc(doc.intro, 1)
  out.push(intro || '(no introduction yet)')

  out.push('')
  out.push('== 2. Data Model')
  out.push('')
  // The chapter's own interchange format travels as a DBML listing — no
  // tables: the block renders in dbdiagram.io / Kroki and parses back losslessly.
  out.push(`Model: ${doc.datamodel.name}`)
  out.push('')
  out.push('[dbml]')
  out.push('----')
  out.push(toDbml(doc.datamodel).trimEnd())
  out.push('----')

  out.push('')
  out.push('== 3. Use Cases')
  // Overview diagram first — derived data, ignored on import (the UC tables
  // below are the source of truth).
  out.push('')
  out.push('[plantuml, use-case-diagram, svg]')
  out.push('----')
  out.push(toUseCasePlantUml(doc))
  out.push('----')
  for (const uc of doc.useCases) {
    out.push('')
    out.push(`=== ${uc.ref} · ${uc.title}`)
    out.push('')
    out.push(...adocTable(
      ['Field', 'Value'],
      [
        ['UC ID', uc.ref],
        ['Primary actor', uc.primaryActor],
        ['Secondary actors', uc.secondaryActors || 'none'],
        ['Trigger', uc.trigger],
      ],
      '1,3',
    ))
    out.push('')
    if (uc.goal.trim()) {
      out.push(`*Goal:* ${mdCell(uc.goal)}`)
      out.push('')
    }
    if (uc.preconditions.length > 0) {
      out.push('*Preconditions:*')
      out.push('')
      uc.preconditions.forEach((p, i) => out.push(`- P-${i + 1}: ${mdCell(p)}`))
      out.push('')
    }
    if (uc.mainFlow.length > 0) {
      out.push('*Main flow:*')
      out.push('')
      out.push(...adocTable(
        ['Step', 'Actor', 'Action', 'System response'],
        uc.mainFlow.map((step, i) => [String(i + 1), step.actor, step.action, step.systemResponse]),
        '1,1,2,3',
      ))
      out.push('')
    }
    if (uc.postcondition.trim()) {
      out.push(`*Postcondition:* ${mdCell(uc.postcondition)}`)
      out.push('')
    }
    if (uc.extensions.length > 0) {
      out.push('*Extensions:*')
      out.push('')
      out.push(...adocTable(
        ['Step', 'Condition (guard)', 'Behavior', 'Back to step'],
        uc.extensions.map(ext => [ext.step, ext.condition, ext.behavior, ext.backTo]),
        '1,1,2,2',
      ))
      out.push('')
    }
    if (uc.ruleRefs.length > 0) {
      out.push(`*Business rules exercised:* ${uc.ruleRefs.map(mdCell).join(', ')}`)
      out.push('')
    }
    // UML relations — exported only when used, so documents without them
    // round-trip byte-identical.
    const includes = uc.includes.map(r => r.trim()).filter(Boolean)
    if (includes.length > 0) {
      out.push(`*Includes:* ${includes.map(mdCell).join(', ')}`)
      out.push('')
    }
    if (uc.extends.trim()) {
      out.push(`*Extends:* ${mdCell(uc.extends.trim())}`)
      out.push('')
    }
  }

  out.push('')
  out.push('== 4. Sequence Diagrams')
  if (doc.diagrams.length === 0) {
    out.push('')
    out.push('(no sequence diagrams yet)')
  }
  doc.diagrams.forEach((diagram, index) => {
    out.push('')
    out.push(`=== ${mdCell(diagram.title)}`)
    out.push('')
    // The traceability link to chapter 3 — authoritative on import.
    if (diagram.useCase.trim()) {
      out.push(`*Use case:* ${mdCell(diagram.useCase.trim())}`)
      out.push('')
    }
    // The rendered diagram next; the tables below are authoritative on import.
    out.push(`[plantuml, seq-diagram-${index + 1}, svg]`)
    out.push('----')
    out.push(toSequencePlantUml(diagram))
    out.push('----')
    out.push('')
    out.push(...adocTable(
      ['Name', 'Kind'],
      diagram.participants.map(p => [p.name, p.kind]),
      '1,1',
    ))
    out.push('')
    // Fragments export only when used: one row per branch condition, keyed by
    // the 1-based number the messages table references in its Fragment column.
    const withFragments = diagram.fragments.length > 0
    if (withFragments) {
      out.push(...adocTable(
        ['#', 'Kind', 'Condition'],
        diagram.fragments.flatMap((fragment, i) => fragment.conditions.map(condition => [String(i + 1), fragment.kind, condition])),
        '1,1,2',
      ))
      out.push('')
    }
    out.push(...adocTable(
      withFragments ? ['#', 'From', 'To', 'Type', 'Message', 'Fragment', 'Branch'] : ['#', 'From', 'To', 'Type', 'Message'],
      diagram.messages.map((message, i) => {
        const from = diagram.participants.find(p => p.id === message.from)?.name ?? message.from
        const to = diagram.participants.find(p => p.id === message.to)?.name ?? message.to
        const fragNo = message.fragment ? diagram.fragments.findIndex(f => f.id === message.fragment) : -1
        const row = [String(i + 1), from, to, message.kind, message.label]
        if (withFragments) {
          row.push(fragNo >= 0 ? String(fragNo + 1) : '', fragNo >= 0 && message.branch !== undefined ? String(message.branch) : '')
        }
        return row
      }),
      withFragments ? '1,1,1,1,2,1,1' : '1,1,1,1,2',
    ))
  })

  out.push('')
  out.push('== 5. State Machine')
  out.push('')
  out.push(`Entity: ${doc.machine.name}`)
  out.push('')
  out.push('[plantuml, state-machine, svg]')
  out.push('----')
  out.push(toPlantUml(doc.machine))
  out.push('----')
  out.push('')
  out.push(...adocTable(
    ['#', 'Source state', 'Trigger', 'Guard', 'Action', 'Target state', 'Use case', 'Test ref'],
    doc.machine.transitions.map((t, i) => {
      const source = t.source === START_ID ? '[*]' : doc.machine.states.find(s => s.id === t.source)?.name ?? t.source
      const target = doc.machine.states.find(s => s.id === t.target)?.name ?? t.target
      return [`T-${String(i + 1).padStart(2, '0')}`, source, t.trigger, t.guard, t.action, target, t.useCase, t.testRef]
    }),
    '1,1,1,1,1,1,1,1',
  ))

  out.push('')
  out.push('== 6. Functional Rules')
  out.push('')
  out.push(...adocTable(
    ['Rule ID', 'Description', 'Source'],
    doc.rules.map(rule => [rule.ref, rule.description, rule.source]),
    '1,3,2',
  ))

  out.push('')
  out.push('== 7. Petri Model')
  out.push('')
  out.push(`Net: ${doc.petri.name}`)
  out.push('')
  const adocPlaceName = (id: string) => doc.petri.places.find(p => p.id === id)?.name ?? id
  out.push(...adocTable(
    ['Place', 'Initial tokens', 'Final', 'Description'],
    doc.petri.places.map(place => [place.name, String(place.tokens), place.final ? 'yes' : 'no', place.description]),
    '1,1,1,3',
  ))
  out.push('')
  out.push(...adocTable(
    ['#', 'Transition', 'Input places', 'Output places', 'Use case', 'Test ref'],
    doc.petri.transitions.map((t, i) => [
      `PT-${String(i + 1).padStart(2, '0')}`,
      t.name,
      t.input.map(adocPlaceName).join(', '),
      t.output.map(adocPlaceName).join(', '),
      t.useCase,
      t.testRef,
    ]),
    '1,2,2,2,1,1',
  ))
  out.push('')
  return out.join('\n')
}

/* ================= AsciiDoc import ================= */

/** AsciiDoc table between `|===` markers; first row is the header. */
function adocTableRows(lines: string[], from: number): { rows: string[][]; next: number } {
  const rows: string[][] = []
  let i = from
  // skip to the opening marker
  while (i < lines.length && lines[i].trim() !== '|===') i += 1
  i += 1
  let headerSeen = false
  while (i < lines.length && lines[i].trim() !== '|===') {
    const line = lines[i].trim()
    if (line.startsWith('|')) {
      if (!headerSeen) headerSeen = true // first row is the header
      else rows.push(splitCells(line))
    }
    i += 1
  }
  return { rows, next: i + 1 }
}

export function fromAsciiDoc(text: string): DocumentModel | null {
  const lines = text.split('\n')
  let title = ''
  const sections = new Map<string, string[]>()
  let current: string | null = null
  for (const line of lines) {
    if (!title) {
      const h0 = line.match(/^=\s+(.+)$/)
      if (h0 && !line.startsWith('==')) {
        title = h0[1].trim()
        continue
      }
    }
    const h2 = line.match(/^==\s+\d+\.\s*(.*)$/)
    if (h2) {
      current = chapterNameKey(h2[1])
      sections.set(current, [])
    } else if (current !== null) {
      sections.get(current)!.push(line)
    }
  }
  if (!sections.has('state machine')) return null

  const intro = sections.has('introduction')
    ? asciiDocToHtml(sections.get('introduction')!.join('\n'), -1).replace(/<p>\(no introduction yet\)<\/p>/, '')
    : ''

  // --- chapter 2 (data model) — files predating it get an empty model ---
  const adocDmLines = sections.get('data model') ?? []
  let adocDatamodelName = ''
  const adocDbmlLines: string[] = []
  let inAdocDbml = false
  for (const line of adocDmLines) {
    const model = line.match(/^Model:\s*(.*)$/)
    if (model) {
      adocDatamodelName = model[1].trim()
      continue
    }
    if (line.trim() === '----') {
      inAdocDbml = !inAdocDbml
      continue
    }
    if (inAdocDbml) adocDbmlLines.push(line)
  }
  let datamodel = emptyDataModel(adocDatamodelName || 'Data model')
  if (adocDbmlLines.length > 0) {
    const parsed = parseDbml(adocDbmlLines.join('\n'))
    // A broken block must not sink the whole document — the chapter's import
    // dialog surfaces the errors; here we keep the empty fallback.
    if (parsed.ok) {
      datamodel = {
        ...parsed.model,
        entities: autoLayoutDataModelGrid(parsed.model.entities),
        name: adocDatamodelName || parsed.model.name,
      }
    }
  }

  // --- chapter 3 (use cases) ---
  const useCases = splitHeadingBlocks(sections.get('use cases') ?? [], /^===\s+(.*)$/)
    .map(block => parseUseCaseBlockAdoc(block.heading, block.lines))

  // --- chapter 4 (sequence diagrams) ---
  sequenceCounter = 0
  const diagrams = splitHeadingBlocks(sections.get('sequence diagrams') ?? [], /^===\s+(.*)$/)
    .map(block => parseSequenceBlockAdoc(block.heading, block.lines))

  // --- chapter 5 (state machine) ---
  const machine = parseStateMachineAdoc(sections.get('state machine') ?? [])

  // --- chapter 6 (functional rules) ---
  const rules = parseRulesAdoc(sections.get('functional rules') ?? [])

  // --- chapter 7 (petri model) — files predating it get a derived net ---
  const petriLines = sections.get('petri model')
  let petri: PetriModel
  if (!petriLines) {
    petri = derivePetriFromMachine(machine)
  } else {
    let netName = ''
    const placeRows: string[][] = []
    const transRows: string[][] = []
    for (let i = 0; i < petriLines.length; i += 1) {
      const net = petriLines[i].match(/^Net:\s*(.*)$/)
      if (net) {
        netName = net[1].trim()
        continue
      }
      if (petriLines[i].trim() === '|===') {
        // the header row tells the two tables apart
        const header = (petriLines[i + 1] ?? '').trim().toLowerCase()
        const { rows, next } = adocTableRows(petriLines, i)
        if (header.includes('initial tokens')) placeRows.push(...rows)
        else transRows.push(...rows)
        i = next - 1
      }
    }
    petri = buildPetri(netName, placeRows, transRows)
  }

  return { title, intro, datamodel, useCases, diagrams, rules, machine, petri }
}

/** Parse one `=== <title>` AsciiDoc sequence-diagram block (use-case link, tables + listing). */
function parseSequenceBlockAdoc(heading: string, lines: string[]): SequenceDiagram {
  const participantRows: string[][] = []
  const messageRows: string[][] = []
  const fragmentRows: string[][] = []
  const pumlLines: string[] = []
  let useCase = ''
  let inListing = false
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (line.trim() === '----') {
      inListing = !inListing
      continue
    }
    if (inListing) {
      pumlLines.push(line)
      continue
    }
    const useCaseMatch = line.trim().match(/^\*Use case:\*\s*(.*)$/)
    if (useCaseMatch) {
      useCase = useCaseMatch[1].trim()
      continue
    }
    if (line.trim().startsWith('[cols=')) {
      const { rows, next } = adocTableRows(lines, i)
      // classify by column count: 2 = participants, 3 = fragments
      // (#|Kind|Condition), 5 (or 7 with Fragment/Branch) = messages
      for (const row of rows) {
        if (row.length >= 5) messageRows.push(row)
        else if (row.length === 3) fragmentRows.push(row)
        else if (row.length === 2) participantRows.push(row)
      }
      i = next - 1
    }
  }
  const baseId = `seq-${String((sequenceCounter += 1)).padStart(2, '0')}`
  return buildSequenceDiagram(baseId, heading, useCase, participantRows, messageRows, fragmentRows, pumlLines.join('\n'))
}

function parseUseCaseBlockAdoc(heading: string, lines: string[]): UseCase {
  const fields = new Map<string, string>()
  let goal = ''
  let postcondition = ''
  const preconditions: string[] = []
  let mainFlow: string[][] = []
  let extensions: string[][] = []
  let ruleRefs: string[] = []
  let includes: string[] = []
  let extendsRef = ''

  let mode: 'preconditions' | 'mainflow' | 'extensions' | null = null
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim()

    if (trimmed.startsWith('[cols=')) {
      const { rows, next } = adocTableRows(lines, i)
      i = next - 1
      if (rows.length === 0) continue
      if (mode === 'extensions') {
        extensions.push(...rows)
      } else if (mode === 'mainflow') {
        mainFlow.push(...rows.map(r => r.slice(1)))
      } else if (rows[0].length === 2) {
        for (const row of rows) fields.set(row[0].trim(), (row[1] ?? '').trim())
      }
      continue
    }

    const labelled = trimmed.match(/^\*([^*]+?):\*\s*(.*)$/)
    if (labelled) {
      const [, label, value] = labelled
      switch (label.trim().toLowerCase()) {
        case 'goal': goal = value; mode = null; break
        case 'postcondition': postcondition = value; mode = null; break
        case 'preconditions': mode = 'preconditions'; break
        case 'main flow': mode = 'mainflow'; break
        case 'extensions': mode = 'extensions'; break
        case 'business rules exercised':
          ruleRefs = value.split(/[,;]/).map(r => r.trim()).filter(Boolean)
          mode = null
          break
        case 'includes':
          includes = value.split(/[,;]/).map(r => r.trim()).filter(Boolean)
          mode = null
          break
        case 'extends':
          extendsRef = value
          mode = null
          break
        default: mode = null
      }
      continue
    }

    if (mode === 'preconditions') {
      const pre = trimmed.match(/^-\s+(?:P-\d+:\s*)?(.*)$/)
      if (pre) preconditions.push(pre[1].trim())
    }
  }
  return buildUseCase(heading, fields, goal, preconditions, mainFlow, postcondition, extensions, ruleRefs, includes, extendsRef)
}

function parseStateMachineAdoc(lines: string[]): StateMachine {
  let machineName = ''
  const pumlLines: string[] = []
  const tableRows: string[][] = []
  let inListing = false
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const entity = line.trim().match(/^Entity:\s*(.*)$/)
    if (entity) {
      machineName = entity[1].trim()
      continue
    }
    if (line.trim() === '----') {
      inListing = !inListing
      continue
    }
    if (inListing) {
      pumlLines.push(line)
      continue
    }
    if (line.trim().startsWith('[cols=')) {
      // The transition table is the one whose *header* has the 8 columns —
      // counted from the header row, because data rows lose a trailing empty
      // cell in the cell split (an empty Test ref column would drop the row
      // to 7 cells and the table would be mistaken for another one).
      let j = i + 1
      while (j < lines.length && lines[j].trim() !== '|===') j += 1
      j += 1 // the header row
      const header = (lines[j] ?? '').trim()
      const { rows, next } = adocTableRows(lines, i)
      if (header.startsWith('|') && splitCells(header).length >= 8 && rows.length > 0) {
        tableRows.push(...rows)
      }
      i = next - 1
    }
  }
  return buildStateMachine(machineName, pumlLines.join('\n'), tableRows)
}

function parseRulesAdoc(lines: string[]): FunctionalRule[] {
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].trim().startsWith('[cols=')) {
      const { rows } = adocTableRows(lines, i)
      return buildRules(rows)
    }
  }
  return []
}

/* ================= format detection + load ================= */

/**
 * Load a document from file content: JSON (current export), Markdown or
 * AsciiDoc. The filename extension picks the strategy; content sniffing is
 * the fallback. Returns null when nothing recognizable is inside.
 */
export function importDocument(text: string, filename = ''): DocumentModel | null {
  const lower = filename.toLowerCase()
  const trimmed = text.trimStart()

  if (lower.endsWith('.json') || trimmed.startsWith('{')) {
    try {
      const doc = migrateDocument(JSON.parse(text))
      return isDocument(doc) ? doc : null
    } catch {
      return null
    }
  }

  const looksAdoc = lower.endsWith('.adoc') || (/\n==\s+\d+\./.test(text) && text.includes('|==='))
  if (looksAdoc) {
    const doc = fromAsciiDoc(text)
    if (doc) return doc
  }

  const doc = fromMarkdown(text)
  if (doc) return doc

  if (!looksAdoc) return fromAsciiDoc(text)
  return null
}
