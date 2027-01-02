/**
 * Domain model of the SDD document.
 *
 * Conventions follow the `my-sdd` templates:
 *  - a transition is `trigger [guard] / action` between a source and a target state,
 *  - every transition can reference the use case that causes it and the test
 *    case that verifies it (traceability columns of the transition table).
 */

export type ChapterId = 'intro' | 'datamodel' | 'usecases' | 'sequences' | 'statemachine' | 'rules' | 'petri'

/** Pseudo source id for entry transitions (`[*] --> state`). */
export const START_ID = '__start__'

export interface SmState {
  id: string
  name: string
  description: string
  /** Entry point of the lifecycle — exactly one state should be initial. */
  initial: boolean
  /** The process ends here — final states only exit to `[*]`. */
  final: boolean
  position: { x: number; y: number }
}

export interface SmTransition {
  id: string
  /** State id, or {@link START_ID} for an entry transition (`[*] --> ...`). */
  source: string
  target: string
  /** The event that fires the transition (required). */
  trigger: string
  /** Optional condition — must be true for the transition to fire. */
  guard: string
  /** Optional side effect executed when the transition fires. */
  action: string
  /** Traceability: the use case that causes this transition (e.g. `UC-01`). */
  useCase: string
  /** Traceability: the test case that verifies this transition (e.g. `TC-01`). */
  testRef: string
}

export interface StateMachine {
  /** Entity name, e.g. "Order" — used as the diagram title. */
  name: string
  states: SmState[]
  transitions: SmTransition[]
}

/** One step of a use case's main flow (my-sdd: Step | Actor | Action | System response). */
export interface FlowStep {
  id: string
  actor: string
  action: string
  systemResponse: string
}

/** One extension of a use case (my-sdd: Step | Condition (guard) | Behavior | Back to step). */
export interface FlowExtension {
  id: string
  /** e.g. "3a" — the main-flow step this extends. */
  step: string
  /** condition / guard, e.g. "[payment declined]". */
  condition: string
  behavior: string
  /** main-flow step to return to, or "— (end)". */
  backTo: string
}

/** A use case of chapter 3 — aligned with my-sdd/templates/use-case.md. */
export interface UseCase {
  id: string
  /** UC-<NN> reference. */
  ref: string
  title: string
  primaryActor: string
  secondaryActors: string
  /** The business event that starts the use case. */
  trigger: string
  /** One sentence: what the actor wants to achieve. */
  goal: string
  /** Conditions that must all be true before the main flow starts. */
  preconditions: string[]
  mainFlow: FlowStep[]
  /** State the system is in after a successful main flow. */
  postcondition: string
  extensions: FlowExtension[]
  /** BR references exercised by this use case (chapter 6). */
  ruleRefs: string[]
  /**
   * UC refs this use case INCLUDEs (UML «include»): the behaviour of the
   * referenced use cases is folded into this one.
   */
  includes: string[]
  /**
   * UC ref this use case EXTENDs (UML «extend»): this use case adds behaviour
   * to the referenced one at its extension point. Empty when it extends none.
   */
  extends: string
}

/** A functional rule of chapter 6 — aligned with the my-sdd Business Rules table. */
export interface FunctionalRule {
  id: string
  /** BR-<NN> reference. */
  ref: string
  description: string
  /** regulation / stakeholder / decision. */
  source: string
  /**
   * Data-model elements this rule constrains, as qualified references:
   * `order` (a table) or `order.status` (a column of that table). Optional —
   * not every rule constrains a column. The cross-chapter checks resolve each
   * reference against the data model (chapter 2, or the base data model), so a
   * rule can never point at a table or column that does not exist. Enum values
   * (`order_status.paid`) arrive with first-class enums (phase 2).
   */
  dataModelRefs?: string[]
}

/**
 * PlantUML sequence-diagram participant kinds — each value is the exact
 * keyword PlantUML expects (`actor "X" as A`, `database "X" as D`, …).
 */
export type SeqParticipantKind =
  | 'actor' | 'participant' | 'database' | 'boundary'
  | 'collections' | 'entity' | 'control' | 'queue'

/** The participant kinds offered in the editor, in display order. */
export const SEQ_PARTICIPANT_KINDS: SeqParticipantKind[] = [
  'actor', 'participant', 'database', 'boundary', 'collections', 'entity', 'control', 'queue',
]

/**
 * Message arrow kinds. `sync`/`return`/`async`/`lost` map to the PlantUML
 * arrows `->`, `-->`, `->>`, `->x`; `self` renders as `A -> A`.
 */
export type SeqMessageKind = 'sync' | 'return' | 'async' | 'lost' | 'self'

/** One lifeline of a sequence diagram (chapter 4). */
export interface SeqParticipant {
  id: string
  name: string
  kind: SeqParticipantKind
}

/** A fragment of chapter 4 — a labelled group of consecutive messages. */
export type SeqFragmentKind = 'alt' | 'opt' | 'loop'

/**
 * A fragment of a sequence diagram: a labelled group of consecutive messages
 * (PlantUML's `alt`/`opt`/`loop` frames). An `alt` carries one condition per
 * branch — the first heads the frame, the rest follow their `else`; `opt` and
 * `loop` carry a single guard / iteration condition.
 */
export interface SeqFragment {
  id: string
  kind: SeqFragmentKind
  conditions: string[]
}

/** One arrow between two participants. */
export interface SeqMessage {
  id: string
  /** Participant id the message originates from. */
  from: string
  /** Participant id the message targets (== `from` for a `self` call). */
  to: string
  kind: SeqMessageKind
  label: string
  /**
   * The fragment this message belongs to (a `SeqFragment` id); empty or
   * absent = outside every fragment. Messages of one fragment must be
   * consecutive in `messages` — the flat list *is* the diagram order.
   */
  fragment?: string
  /**
   * For multi-branch fragments (`alt`): the zero-based branch index (0 = the
   * branch that heads the frame, higher ones follow `else`). Absent for
   * `opt`/`loop` and ungrouped messages.
   */
  branch?: number
}

/** A sequence diagram of chapter 4 — participants (lifelines) + messages (arrows) + fragments (frames). */
export interface SequenceDiagram {
  id: string
  title: string
  /**
   * Traceability link to chapter 3: the ref of the use case this diagram
   * illustrates (e.g. `UC-01`), empty when not linked yet. Verified by the
   * cross-chapter checks and round-tripped through MD/ADOC exports.
   */
  useCase: string
  participants: SeqParticipant[]
  messages: SeqMessage[]
  /**
   * The alt/opt/loop frames grouping consecutive messages — messages reference
   * them through `SeqMessage.fragment`. The message list alone carries the
   * order; a fragment renders at the position of its first message.
   */
  fragments: SeqFragment[]
}

/**
 * One attribute (column) of a data-model entity — the DBML column settings
 * of chapter 2, structured. `type` is the type as written (`integer`,
 * `varchar(255)`, an enum name, …); `default` holds the canonical DBML
 * literal (`42`, `'direct'`, `` `now()` ``) so export → import round-trips.
 */
export interface DataModelAttribute {
  id: string
  name: string
  type: string
  /** Primary-key member (composite keys are several attributes with pk). */
  pk: boolean
  notNull: boolean
  unique: boolean
  increment: boolean
  default: string
  /** Description — travels as the DBML column note. */
  note: string
}

/** One entity (table) of the logical data model — the DBML table of chapter 2. */
export interface DataModelEntity {
  id: string
  name: string
  /** Description — travels as the DBML table note. */
  note: string
  attributes: DataModelAttribute[]
  position: { x: number; y: number }
}

/** One value of a data-model enum — the DBML enum value of chapter 2. */
export interface DataModelEnumValue {
  id: string
  name: string
  /** Description — travels as the DBML enum-value note. */
  note: string
}

/**
 * A first-class enum of the data model — the DBML `Enum` of chapter 2. An
 * attribute's `type` may name one of these (e.g. `order_status`); the enum
 * then carries the fixed set of values that column may hold. Functional rules
 * reference single values as `order_status.paid` (see `FunctionalRule.
 * dataModelRefs`). Enum names must stay distinct from entity names — the
 * checks enforce it, because rule references resolve entity-first.
 *
 * No description field: DBML has no syntax for an enum-level note (only the
 * values carry notes — those travel), so a note could not round-trip.
 */
export interface DataModelEnum {
  id: string
  name: string
  values: DataModelEnumValue[]
  /**
   * Position of the enum's box on the chapter-2 canvas. Optional: documents
   * and parsed imports may carry none — the canvas then falls back to a
   * deterministic grid slot, and dragging assigns an explicit one.
   */
  position?: { x: number; y: number }
}

/**
 * Relationship cardinality, named from the two endpoints' view:
 * `many-to-one` means the *from* side is many and the *to* side is one
 * (the DBML operator `>`), and so on. Optionality is *not* a flag here —
 * DBML (v13) expresses it through the FK column's `not null` setting.
 */
export type DataModelCardinality = 'one-to-one' | 'one-to-many' | 'many-to-one' | 'many-to-many'

/**
 * One relationship between two entities — the DBML `Ref:` of chapter 2.
 * The endpoints name the two columns the ref connects: for the directional
 * cardinalities that is the FK column (on the many side) and the referenced
 * key column; `many-to-many` connects the two primary keys (a physical
 * design realizes it through a junction table).
 *
 * No description field: DBML v13 has no syntax for relationship notes (the
 * documented `[note:]` setting is not released yet — @dbml/core rejects it),
 * so a note could not round-trip. Entity and attribute descriptions travel
 * as table/column notes.
 */
export interface DataModelRelationship {
  id: string
  /** Id of the entity at the left end of the ref. */
  fromEntity: string
  /** Id of the attribute at the left end. */
  fromAttr: string
  toEntity: string
  toAttr: string
  cardinality: DataModelCardinality
}

/** The logical data model of chapter 2 — DBML-compatible, editor-structured. */
export interface DataModel {
  /** Model name, e.g. "Order lifecycle (data)" — travels as the `Model:` line. */
  name: string
  entities: DataModelEntity[]
  relationships: DataModelRelationship[]
  /**
   * The enums whose values columns may be restricted to — optional: documents
   * predating first-class enums carry none and stay valid. Travels through the
   * DBML export/import (and the SQL DDL hand-off, which reads `CREATE TYPE …
   * AS ENUM`).
   */
  enums?: DataModelEnum[]
}

/**
 * One embedded base definition — a shared foundation this business-part spec
 * builds on. Big projects are made of several business parts with their own
 * specs that run in the same app and leverage the same base data model / base
 * functional rules; a spec embeds those as a read-only snapshot so the
 * document stays a self-contained contract.
 *
 * The snapshot carries its **own version**, versioned independently of the
 * other base layer and of the document itself — the two layers can be synced
 * against different revisions of their sources. `version` is an opaque string
 * (a date, semver, a git sha, a human label); the editor records, displays and
 * compares it but never interprets it.
 */
export interface BaseLayer<T> {
  /** BA-facing name of the base spec, e.g. "Platform core". */
  title: string
  /** Where the base lives (file / path / URL) — provenance, optional. */
  source?: string
  /** This layer's revision — independent of the other layer and the document. */
  version: string
  /** ISO date of the last sync from the source, optional. */
  syncedAt?: string
  /** The embedded base definitions (read-only in this document). */
  content: T
}

export interface DocumentModel {
  title: string
  /** Chapter 1 — rich text (HTML). */
  intro: string
  /** Chapter 2 — the logical data model (entities, attributes, relationships). */
  datamodel: DataModel
  /** Chapter 3 — structured use cases. */
  useCases: UseCase[]
  /** Chapter 4 — sequence diagrams (PlantUML), structured like the use cases. */
  diagrams: SequenceDiagram[]
  /** Chapter 5 — the state machine. */
  machine: StateMachine
  /** Chapter 6 — structured functional rules. */
  rules: FunctionalRule[]
  /** Chapter 7 — the independent Petri model (places, transitions, marking). */
  petri: PetriModel
  /**
   * Optional shared foundations — the base data model (chapter 2) and the
   * base functional rules (chapter 6) this spec builds on. Each layer is an
   * embedded, read-only snapshot with its own version and source; the two are
   * independent and may come from different specs. Absent = a standalone spec.
   */
  base?: {
    dataModel?: BaseLayer<DataModel>
    rules?: BaseLayer<FunctionalRule[]>
  }
}

/**
 * A place of the Petri model (chapter 7) — the circle. Holds tokens; the
 * token distribution (the *marking*) is the system's state. `tokens` is the
 * count in the *initial* marking.
 */
export interface PetriPlace {
  id: string
  name: string
  description: string
  /** Tokens in the initial marking (0 or more). */
  tokens: number
  /** End place — tokens arriving here complete the process (no deadlock note). */
  final: boolean
  position: { x: number; y: number }
}

/**
 * A transition of the Petri model (chapter 7) — the bar. Fires when *every*
 * input place holds a token: firing consumes one token from each input and
 * produces one on each output (arcs are unweighted in this prototype).
 */
export interface PetriTransition {
  id: string
  /** The event that fires the transition (required). */
  name: string
  /** Ids of the input places — the preconditions. */
  input: string[]
  /** Ids of the output places — the postconditions. */
  output: string[]
  /** Traceability: the use case this event belongs to (e.g. `UC-01`). */
  useCase: string
  /** Traceability: the test case that verifies this event (e.g. `TC-01`). */
  testRef: string
}

export interface PetriModel {
  /** Net name, e.g. "Order lifecycle (petri)". */
  name: string
  places: PetriPlace[]
  transitions: PetriTransition[]
}

export type IssueSeverity = 'error' | 'warning' | 'info'

export interface Issue {
  id: string
  severity: IssueSeverity
  code: string
  message: string
  /** The chapter the issue belongs to — where the user should look / fix it. */
  chapter: ChapterId
  stateIds: string[]
  transitionIds: string[]
  /**
   * Ids of the non-canvas entities an issue is about (use case, rule,
   * sequence diagram, data-model entity/attribute/relationship) — for inline
   * highlighting in the chapter views — and, for chapter 7, the
   * place/transition ids of the Petri model.
   */
  targetIds?: string[]
}

/** Worst severity attached to a state or transition, for canvas highlighting. */
export type Severity = 'error' | 'warning'

/** UML notation: `trigger [guard] / action`. */
export function transitionLabel(t: SmTransition): string {
  const parts: string[] = []
  if (t.trigger.trim()) parts.push(t.trigger.trim())
  if (t.guard.trim()) parts.push(`[${t.guard.trim()}]`)
  if (t.action.trim()) parts.push(`/ ${t.action.trim()}`)
  return parts.join(' ')
}

/** One entry of the simulation log. */
export interface SimLogEntry {
  id: string
  kind: 'start' | 'fire' | 'ignored'
  trigger: string
  /** fire: source state · ignored: the state the event was ignored in · start: — */
  fromId?: string
  toId?: string
  transitionId?: string
  guard?: string
  action?: string
}