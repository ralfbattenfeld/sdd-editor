import { START_ID } from './types'
import type { ChapterId, DocumentModel, Issue, IssueSeverity } from './types'

/**
 * The coupling map — the whole document as one graph.
 *
 * Nodes are the entities that carry cross-chapter references (use cases,
 * functional rules, sequence diagrams, state machine transitions); edges are
 * the reference wires between them:
 *
 *   rule  ◄── use case   (UC "rules exercised" column)
 *   use case ◄── transition  (transition "Use case" column)
 *   use case ◄── diagram     (diagram use-case link)
 *
 * A wire that resolves is *valid* (green); a wire naming an entity that does
 * not exist is *dangling* (red) and ends in a red stub node — the missing
 * entity, drawn where it ought to be. Node colors come from the verification
 * issues (error red, warning amber, info notes as blue chips); a node without
 * errors or warnings is green — "the coupled paths are valid".
 *
 * The layout is deterministic (columns per chapter, transitions grouped under
 * the use cases they trigger) so the map is stable across edits — pure
 * functions over the model, unit-testable like the validators.
 */

export type CouplingKind = 'header' | 'rule' | 'usecase' | 'diagram' | 'transition' | 'missing'

export interface CouplingNode {
  id: string
  kind: CouplingKind
  /** Primary line: the ref (UC-01, BR-01, T-01, SD-01) or the column title. */
  label: string
  /** Secondary line: title / description / trigger. */
  title: string
  /** Tertiary line: coupling detail (e.g. "Created → Paid", "→ UC-01"). */
  sub: string
  /** Worst error/warning attached to this entity — null means "no error/warning". */
  severity: IssueSeverity | null
  /** Info notes shown as blue chips (e.g. "no diagram", "not exercised"). */
  notes: string[]
  /** Where a click navigates; headers and stubs carry none (stubs open the check). */
  target?: { chapter: ChapterId; transitionId?: string }
  position: { x: number; y: number }
}

export interface CouplingEdge {
  id: string
  source: string
  target: string
  /** 'valid' = the reference resolves; 'dangling' = it names a missing entity. */
  status: 'valid' | 'dangling'
  sourceHandle?: string
  targetHandle?: string
}

export interface CouplingGraph {
  nodes: CouplingNode[]
  edges: CouplingEdge[]
}

/** Column x positions — one per chapter that carries coupled entities. */
const COL = { rules: 0, usecases: 460, sequences: 920 }
const ROW_H = 150
const NODE_W = 240
const BAND_ROW_H = 170
const TR_SPREAD = 290

/** Short chip text for the info notes that matter on the map. */
const NOTE_TEXT: Record<string, string> = {
  'uc-no-transitions': 'no transition',
  'uc-no-diagram': 'no diagram',
  'rule-not-exercised': 'not exercised',
  'diagram-actor-missing': 'actor missing',
  'diagram-no-messages': 'no messages',
  traceability: 'traceability',
}

const WORSE: Record<IssueSeverity, number> = { info: 0, warning: 1, error: 2 }

function worst(a: IssueSeverity | null, b: IssueSeverity | null): IssueSeverity | null {
  if (a === null) return b
  if (b === null) return a
  return WORSE[a] >= WORSE[b] ? a : b
}

/** Slug for stub node ids — refs are free text but ids must be DOM-safe. */
function stubId(prefix: string, ref: string): string {
  return `${prefix}-${ref.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
}

export function buildCouplingGraph(doc: DocumentModel, issues: Issue[]): CouplingGraph {
  const { useCases, diagrams, rules, machine } = doc

  // --- status per entity, from the verification issues ----------------------
  const sevByEntity = new Map<string, IssueSeverity | null>()
  const notesByEntity = new Map<string, string[]>()
  const bump = (id: string, severity: IssueSeverity, code: string) => {
    sevByEntity.set(id, worst(sevByEntity.get(id) ?? null, severity === 'info' ? null : severity))
    const note = NOTE_TEXT[code]
    if (note) {
      const notes = notesByEntity.get(id) ?? []
      if (!notes.includes(note)) notes.push(note)
      notesByEntity.set(id, notes)
    }
  }
  for (const issue of issues) {
    // Entity issues (use case, rule, diagram) and machine issues (states and
    // transitions — the latter color the transition nodes of the map).
    for (const id of issue.targetIds ?? []) bump(id, issue.severity, issue.code)
    for (const id of issue.transitionIds) bump(`tr-${id}`, issue.severity, issue.code)
  }

  const nodes: CouplingNode[] = []
  const edges: CouplingEdge[] = []
  let edgeN = 0
  const pushEdge = (source: string, target: string, status: 'valid' | 'dangling', sourceHandle: string, targetHandle: string) => {
    edges.push({ id: `ce-${edgeN++}`, source, target, status, sourceHandle, targetHandle })
  }

  const stateName = (id: string): string => (id === START_ID ? '[*]' : machine.states.find(s => s.id === id)?.name ?? id)

  // --- reference resolution tables ------------------------------------------
  const ucByRef = new Map(useCases.map(uc => [uc.ref.trim(), uc]))
  const ruleByRef = new Map(rules.map(r => [r.ref.trim(), r]))
  /** Missing-entity stubs, deduplicated by ref, in first-reference order. */
  const missingUcs: string[] = []
  const missingRules: string[] = []
  const noteMissingUc = (ref: string) => {
    if (!missingUcs.includes(ref)) missingUcs.push(ref)
  }
  const noteMissingRule = (ref: string) => {
    if (!missingRules.includes(ref)) missingRules.push(ref)
  }

  // --- use cases (chapter 2) — the hub of the map ----------------------------
  // Built first (they own the layout center), wires emitted as resolved.
  const ucNodeIds = new Map<string, string>() // uc.id → node id
  for (const uc of useCases) {
    const id = `uc-${uc.id}`
    ucNodeIds.set(uc.id, id)
    nodes.push({
      id,
      kind: 'usecase',
      label: uc.ref || '(no ref)',
      title: uc.title || '(untitled)',
      sub: uc.primaryActor.trim() ? `actor: ${uc.primaryActor.trim()}` : '',
      severity: sevByEntity.get(uc.id) ?? null,
      notes: notesByEntity.get(uc.id) ?? [],
      target: { chapter: 'usecases' },
      position: { x: 0, y: 0 }, // laid out below
    })
    for (const ruleRef of uc.ruleRefs) {
      const ref = ruleRef.trim()
      if (!ref) continue
      if (ruleByRef.has(ref)) {
        pushEdge(id, `rule-${ruleByRef.get(ref)!.id}`, 'valid', 'out-rule', 'in-uc')
      } else {
        noteMissingRule(ref)
        pushEdge(id, stubId('missing-rule', ref), 'dangling', 'out-rule', 'in-missing-side')
      }
    }
  }

  // --- functional rules (chapter 5) ------------------------------------------
  for (const rule of rules) {
    nodes.push({
      id: `rule-${rule.id}`,
      kind: 'rule',
      label: rule.ref || '(no ref)',
      title: rule.description || '(no description)',
      sub: rule.source.trim(),
      severity: sevByEntity.get(rule.id) ?? null,
      notes: notesByEntity.get(rule.id) ?? [],
      target: { chapter: 'rules' },
      position: { x: 0, y: 0 },
    })
  }
  for (const ref of missingRules) {
    nodes.push({
      id: stubId('missing-rule', ref),
      kind: 'missing',
      label: ref,
      title: 'missing rule',
      sub: 'referenced by a use case',
      severity: 'error',
      notes: [],
      position: { x: 0, y: 0 },
    })
  }

  // --- sequence diagrams (chapter 3) ------------------------------------------
  diagrams.forEach((diagram, index) => {
    const ref = diagram.useCase.trim()
    const linked = ref ? ucByRef.get(ref) : undefined
    if (ref && !linked) noteMissingUc(ref)
    nodes.push({
      id: `diag-${diagram.id}`,
      kind: 'diagram',
      label: `SD-${String(index + 1).padStart(2, '0')}`,
      title: diagram.title || '(untitled)',
      sub: ref ? `→ ${ref}` : 'not linked',
      severity: sevByEntity.get(diagram.id) ?? null,
      notes: notesByEntity.get(diagram.id) ?? [],
      target: { chapter: 'sequences' },
      position: { x: 0, y: 0 },
    })
    if (ref && linked) {
      pushEdge(`diag-${diagram.id}`, ucNodeIds.get(linked.id)!, 'valid', 'out-uc', 'in-diag')
    } else if (ref) {
      pushEdge(`diag-${diagram.id}`, stubId('missing-uc', ref), 'dangling', 'out-uc', 'in-missing-side')
    }
  })

  // --- transitions (chapter 4) — grouped under the use cases they trigger -----
  const byUc = new Map<string, typeof machine.transitions>() // uc.id → transitions
  const unlinked: typeof machine.transitions = []
  for (const t of machine.transitions) {
    const ref = t.useCase.trim()
    const linked = ref ? ucByRef.get(ref) : undefined
    if (ref && !linked) noteMissingUc(ref)
    nodes.push({
      id: `tr-${t.id}`,
      kind: 'transition',
      label: t.id.toUpperCase(),
      title: t.trigger || '(no trigger)',
      sub: `${stateName(t.source)} → ${stateName(t.target)}`,
      severity: sevByEntity.get(`tr-${t.id}`) ?? null,
      notes: notesByEntity.get(`tr-${t.id}`) ?? [],
      target: { chapter: 'statemachine', transitionId: t.id },
      position: { x: 0, y: 0 },
    })
    if (linked) {
      const group = byUc.get(linked.id) ?? []
      group.push(t)
      byUc.set(linked.id, group)
    } else {
      unlinked.push(t)
    }
  }
  for (const t of machine.transitions) {
    const ref = t.useCase.trim()
    if (!ref) continue // nothing to wire; the node itself carries the note
    const linked = ucByRef.get(ref)
    if (linked) {
      pushEdge(`tr-${t.id}`, ucNodeIds.get(linked.id)!, 'valid', 'out-uc', 'in-tr')
    } else {
      pushEdge(`tr-${t.id}`, stubId('missing-uc', ref), 'dangling', 'out-uc', 'in-missing')
    }
  }
  for (const ref of missingUcs) {
    nodes.push({
      id: stubId('missing-uc', ref),
      kind: 'missing',
      label: ref,
      title: 'missing use case',
      sub: 'referenced by a transition or diagram',
      severity: 'error',
      notes: [],
      position: { x: 0, y: 0 },
    })
  }

  // --- deterministic layout ---------------------------------------------------
  // Columns: rules | use cases | diagrams, top to bottom; the transition band
  // sits below, one row per use case (its transitions centered underneath).
  const place = (id: string, x: number, y: number) => {
    const node = nodes.find(n => n.id === id)
    if (node) node.position = { x, y }
  }
  let yRules = 0
  for (const rule of rules) { place(`rule-${rule.id}`, COL.rules, yRules); yRules += ROW_H }
  for (const ref of missingRules) { place(stubId('missing-rule', ref), COL.rules, yRules); yRules += ROW_H }

  let yUcs = 0
  for (const uc of useCases) { place(ucNodeIds.get(uc.id)!, COL.usecases, yUcs); yUcs += ROW_H }
  for (const ref of missingUcs) { place(stubId('missing-uc', ref), COL.usecases, yUcs); yUcs += ROW_H }

  let yDiags = 0
  for (const diagram of diagrams) { place(`diag-${diagram.id}`, COL.sequences, yDiags); yDiags += ROW_H }

  const bandY = Math.max(yRules, yUcs, yDiags) + 120
  let groupRow = 0
  for (const uc of useCases) {
    const group = byUc.get(uc.id)
    if (!group || group.length === 0) continue
    const y = bandY + groupRow * BAND_ROW_H
    const ucX = COL.usecases
    group.forEach((t, j) => {
      place(`tr-${t.id}`, ucX + (j - (group.length - 1) / 2) * TR_SPREAD, y)
    })
    groupRow += 1
  }
  if (unlinked.length > 0) {
    const y = bandY + groupRow * BAND_ROW_H
    unlinked.forEach((t, j) => place(`tr-${t.id}`, COL.rules + j * TR_SPREAD, y))
  }

  // --- column headers ----------------------------------------------------------
  nodes.push(
    { id: 'header-rules', kind: 'header', label: '5 · Functional rules', title: '', sub: '', severity: null, notes: [], position: { x: COL.rules, y: -160 } },
    { id: 'header-usecases', kind: 'header', label: '2 · Use cases', title: '', sub: '', severity: null, notes: [], position: { x: COL.usecases, y: -160 } },
    { id: 'header-sequences', kind: 'header', label: '3 · Sequence diagrams', title: '', sub: '', severity: null, notes: [], position: { x: COL.sequences, y: -160 } },
    { id: 'header-transitions', kind: 'header', label: '4 · State machine transitions', title: '', sub: '', severity: null, notes: [], position: { x: COL.rules, y: bandY - 130 } },
  )

  return { nodes, edges }
}

/** Node width used by the layout — exported so the CSS and tests agree. */
export const COUPLING_NODE_W = NODE_W
