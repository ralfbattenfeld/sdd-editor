import { START_ID, transitionLabel } from './types'
import type { DocumentModel, SeqMessageKind, SequenceDiagram, StateMachine } from './types'

/** PlantUML / Mermaid identifiers must be simple — sanitize the ids. */
function alias(id: string): string {
  return id.replace(/[^A-Za-z0-9_]/g, '_')
}

/**
 * PlantUML export following `my-sdd/templates/state-transition.puml`:
 *  - `hide empty description` + `<<initial>>` / `<<final>>` stereotypes,
 *  - entry transitions render as `[*] --> state`,
 *  - final states get an implicit `state --> [*]` exit.
 */
export function toPlantUml(m: StateMachine): string {
  const lines: string[] = []
  lines.push(`@startuml ${m.name || 'State machine'}`)
  lines.push('hide empty description')
  lines.push('skinparam state {')
  lines.push('  BackgroundColor<<initial>> #E8F5E9')
  lines.push('  BorderColor<<initial>> #2E7D32')
  lines.push('  BackgroundColor<<final>> #FFEBEE')
  lines.push('  BorderColor<<final>> #C62828')
  lines.push('}')
  lines.push('')

  for (const s of m.states) {
    const stereotypes = [s.initial ? '<<initial>>' : '', s.final ? '<<final>>' : ''].filter(Boolean).join(' ')
    lines.push(`state "${s.name}" as ${alias(s.id)}${stereotypes ? ` ${stereotypes}` : ''}`)
  }
  for (const s of m.states) {
    if (s.description.trim()) lines.push(`note right of ${alias(s.id)} : ${s.description.trim()}`)
  }
  lines.push('')

  for (const t of m.transitions) {
    const source = t.source === START_ID ? '[*]' : alias(t.source)
    const label = transitionLabel(t)
    lines.push(`${source} --> ${alias(t.target)}${label ? ` : ${label}` : ''}`)
  }
  // An initial state without an explicit entry transition gets a bare [*] arrow.
  for (const s of m.states) {
    const hasIncoming = m.transitions.some(t => t.target === s.id)
    if (s.initial && !hasIncoming) lines.push(`[*] --> ${alias(s.id)}`)
  }
  for (const s of m.states) {
    if (s.final) lines.push(`${alias(s.id)} --> [*]`)
  }

  lines.push('@enduml')
  return lines.join('\n')
}

/** Mermaid `stateDiagram-v2` export (renders natively on GitHub/GitLab). */
export function toMermaid(m: StateMachine): string {
  const lines: string[] = []
  lines.push('stateDiagram-v2')
  lines.push('  direction LR')
  for (const s of m.states) {
    lines.push(`  state "${s.name.replace(/"/g, "'")}" as ${alias(s.id)}`)
  }
  for (const t of m.transitions) {
    const source = t.source === START_ID ? '[*]' : alias(t.source)
    const label = transitionLabel(t).replace(/"/g, "'")
    lines.push(`  ${source} --> ${alias(t.target)}${label ? `: ${label}` : ''}`)
  }
  for (const s of m.states) {
    const hasIncoming = m.transitions.some(t => t.target === s.id)
    if (s.initial && !hasIncoming) lines.push(`  [*] --> ${alias(s.id)}`)
  }
  for (const s of m.states) {
    if (s.final) lines.push(`  ${alias(s.id)} --> [*]`)
  }
  return lines.join('\n')
}

/**
 * PlantUML **use case** diagram generated from chapter 3: every actor
 * (primary + secondary, de-duplicated) on the left, one use-case ellipse per
 * UC inside a system boundary (the entity name), linked actor → use case.
 *
 * This is derived data — it is never stored in the model, only regenerated,
 * so it does not need to round-trip through import.
 */
export function toUseCasePlantUml(doc: DocumentModel): string {
  const useCases = doc.useCases
  const quote = (s: string): string => s.replace(/"/g, "'").trim()

  // Collect distinct actors, preserving first-seen order.
  const actors: string[] = []
  const seen = new Set<string>()
  const addActor = (name: string): void => {
    const clean = name.trim()
    if (!clean) return
    const key = clean.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    actors.push(clean)
  }
  const actorIndex = (name: string): number =>
    actors.findIndex(a => a.toLowerCase() === name.trim().toLowerCase())

  for (const uc of useCases) {
    addActor(uc.primaryActor)
    for (const part of uc.secondaryActors.split(/[,;]/)) addActor(part)
  }

  if (useCases.length === 0) {
    return ['@startuml', 'title Use Case Diagram', 'note "No use cases defined yet." as N1', '@enduml'].join('\n')
  }

  const boundary = quote(doc.machine.name || 'System')
  const lines: string[] = []
  lines.push('@startuml')
  lines.push('title Use Case Diagram')
  lines.push('left to right direction')
  lines.push('skinparam usecase {')
  lines.push('  BackgroundColor #EAF4EA')
  lines.push('  BorderColor #2E7D32')
  lines.push('}')
  lines.push('skinparam actor {')
  lines.push('  BackgroundColor #E0EDFF')
  lines.push('  BorderColor #1D4ED8')
  lines.push('}')
  lines.push('')

  actors.forEach((name, i) => lines.push(`actor "${quote(name)}" as A${i + 1}`))
  if (actors.length > 0) lines.push('')

  lines.push(`rectangle "${boundary}" {`)
  useCases.forEach((uc, i) => {
    const label = quote(uc.ref ? `${uc.ref} ${uc.title}` : uc.title) || `Use case ${i + 1}`
    lines.push(`  usecase "${label}" as U${i + 1}`)
  })
  lines.push('}')
  lines.push('')

  useCases.forEach((uc, i) => {
    const linked: number[] = []
    const primary = actorIndex(uc.primaryActor)
    if (primary >= 0) linked.push(primary)
    for (const part of uc.secondaryActors.split(/[,;]/)) {
      const idx = actorIndex(part)
      if (idx >= 0 && !linked.includes(idx)) linked.push(idx)
    }
    for (const idx of linked) lines.push(`A${idx + 1} --> U${i + 1}`)
  })

  lines.push('')
  lines.push('@enduml')
  return lines.join('\n')
}

/** PlantUML arrow token per message kind (`self` renders as a sync arrow A -> A). */
const SEQ_ARROW: Record<SeqMessageKind, string> = {
  sync: '->',
  return: '-->',
  async: '->>',
  lost: '->x',
  self: '->',
}

const seqQuote = (s: string): string => s.replace(/"/g, "'").trim()

/**
 * PlantUML **sequence** diagram generated from one chapter-3 diagram: the
 * participants become typed lifelines (`actor`/`participant`/`database`/…),
 * the messages become arrows in declaration order. Verified against Kroki —
 * every kind below renders (`->`, `-->`, `->>`, `->x`, self-call).
 *
 * Derived data, like the use case diagram: regenerated on export, never stored.
 */
export function toSequencePlantUml(diagram: SequenceDiagram): string {
  const lines: string[] = []
  lines.push('@startuml')
  if (diagram.title.trim()) lines.push(`title ${seqQuote(diagram.title)}`)

  const aliasOf = new Map<string, string>()
  diagram.participants.forEach((p, i) => {
    const alias = `P${i + 1}`
    aliasOf.set(p.id, alias)
    lines.push(`${p.kind} "${seqQuote(p.name) || `Participant ${i + 1}`}" as ${alias}`)
  })
  if (diagram.participants.length > 0) lines.push('')

  for (const m of diagram.messages) {
    const from = aliasOf.get(m.from)
    // a self call always targets its own source, whatever `to` holds
    const to = m.kind === 'self' ? from : aliasOf.get(m.to)
    if (!from || !to) continue
    const label = seqQuote(m.label)
    lines.push(`${from} ${SEQ_ARROW[m.kind]} ${to}${label ? ` : ${label}` : ''}`)
  }

  lines.push('@enduml')
  return lines.join('\n')
}

/** All sequence diagrams of a document as one PlantUML file (one block each). */
export function toSequencePlantUmlAll(diagrams: SequenceDiagram[]): string {
  return diagrams.map(toSequencePlantUml).join('\n\n')
}

export function downloadText(filename: string, content: string, mime = 'text/plain'): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}