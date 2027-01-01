/**
 * sdd.mjs — the contract tooling for SDD documents: inspect and diff.
 *
 * The document JSON exported from sdd-editor is the living contract between
 * the business-analysis (BA) side and the technical SDD process. This CLI is
 * what the pipeline agents run against it:
 *
 *   sdd.mjs inspect <file.json>          shape, migration, full validation, entity index
 *   sdd.mjs diff <old.json> <new.json>   structural delta between two BA updates
 *
 * `inspect` exits 0 when the document carries no errors, 1 when it does —
 * errors block consumption, warnings need a justification, infos are review
 * notes (see the skill's references/validation.md).
 *
 * JSON only, by design: the contract file is the canonical export. Parsing
 * the Markdown/AsciiDoc carriers needs a DOM, which this DOM-free tool
 * deliberately does not carry — convert carriers through the sdd-editor
 * first (see references/carriers.md).
 *
 * Built from src/ by `npm run build:skill`: the CLI runs the very
 * validators the editor runs, so it cannot drift from the format.
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { isDocument, migrateDocument } from '../src/migrate'
import { validateDocument } from '../src/crosscheck'
import type { DocumentModel, Issue } from '../src/types'

/* ================= inspect ================= */

export interface InspectReport {
  file: string
  title: string
  /** The document generation — null while the export carries no version field. */
  schemaVersion: number | null
  chapters: {
    useCases: number
    diagrams: number
    rules: number
    states: number
    transitions: number
    entities: number
    relationships: number
    petriPlaces: number
    petriTransitions: number
  }
  /** The traceability anchors an agent cites — see references/ids.md. */
  index: {
    useCases: { id: string; ref: string; title: string; ruleRefs: string[] }[]
    rules: { id: string; ref: string; source: string }[]
    states: { id: string; name: string; initial: boolean; final: boolean }[]
    diagrams: { id: string; title: string; useCase: string }[]
    entities: { id: string; name: string; attributes: string[] }[]
  }
  issues: Issue[]
  counts: { error: number; warning: number; info: number }
  /** No errors — the document may be consumed as the contract. */
  ok: boolean
}

export function inspectDocument(value: unknown, file = ''): InspectReport {
  const doc = requireDocument(value, file)
  const issues = validateDocument(doc)
  const counts = { error: 0, warning: 0, info: 0 }
  for (const issue of issues) counts[issue.severity] += 1
  return {
    file,
    title: doc.title,
    schemaVersion: (doc as { schemaVersion?: number }).schemaVersion ?? null,
    chapters: {
      useCases: doc.useCases.length,
      diagrams: doc.diagrams.length,
      rules: doc.rules.length,
      states: doc.machine.states.length,
      transitions: doc.machine.transitions.length,
      entities: doc.datamodel.entities.length,
      relationships: doc.datamodel.relationships.length,
      petriPlaces: doc.petri.places.length,
      petriTransitions: doc.petri.transitions.length,
    },
    index: {
      useCases: doc.useCases.map(uc => ({ id: uc.id, ref: uc.ref, title: uc.title, ruleRefs: uc.ruleRefs })),
      rules: doc.rules.map(rule => ({ id: rule.id, ref: rule.ref, source: rule.source })),
      states: doc.machine.states.map(s => ({ id: s.id, name: s.name, initial: s.initial, final: s.final })),
      diagrams: doc.diagrams.map(d => ({ id: d.id, title: d.title, useCase: d.useCase })),
      entities: doc.datamodel.entities.map(e => ({ id: e.id, name: e.name, attributes: e.attributes.map(a => a.name) })),
    },
    issues,
    counts,
    ok: counts.error === 0,
  }
}

/* ================= diff ================= */

export interface DiffEntry { key: string; fields: string[] }

export interface DiffReport {
  files: { from: string; to: string }
  /** Set when the document title changed. */
  title: { from: string; to: string } | null
  /** Per kind, the keys the newer document gained / lost. */
  added: Record<string, string[]>
  removed: Record<string, string[]>
  /** Per kind, the entities kept under the same key with changed fields. */
  changed: Record<string, DiffEntry[]>
  issues: {
    from: { error: number; warning: number; info: number }
    to: { error: number; warning: number; info: number }
  }
}

/** Layout coordinates are not contract changes — they never enter a diff. */
function stripPosition(entity: Record<string, unknown>): Record<string, unknown> {
  const { position: _position, ...rest } = entity
  return rest
}

function keyedLists(doc: DocumentModel): Record<string, { key: string; body: Record<string, unknown> }[]> {
  return {
    // Use cases and rules are cited by their BA-facing reference — a changed
    // ref is a new reference, so it shows up as removed + added.
    useCases: doc.useCases.map(e => ({ key: e.ref || e.id, body: stripPosition(e as unknown as Record<string, unknown>) })),
    rules: doc.rules.map(e => ({ key: e.ref || e.id, body: stripPosition(e as unknown as Record<string, unknown>) })),
    states: doc.machine.states.map(e => ({ key: e.id, body: stripPosition(e as unknown as Record<string, unknown>) })),
    transitions: doc.machine.transitions.map(e => ({ key: e.id, body: e as unknown as Record<string, unknown> })),
    diagrams: doc.diagrams.map(e => ({ key: e.id, body: e as unknown as Record<string, unknown> })),
    // Entities are cited by name — their ids come from the DBML parse.
    entities: doc.datamodel.entities.map(e => ({ key: e.name, body: stripPosition(e as unknown as Record<string, unknown>) })),
  }
}

function changedFields(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  const fields = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...fields].filter(f => JSON.stringify(a[f]) !== JSON.stringify(b[f])).sort()
}

function issueCounts(doc: DocumentModel) {
  const counts = { error: 0, warning: 0, info: 0 }
  for (const issue of validateDocument(doc)) counts[issue.severity] += 1
  return counts
}

export function diffDocuments(fromValue: unknown, toValue: unknown, files: { from: string; to: string }): DiffReport {
  const from = requireDocument(fromValue, files.from)
  const to = requireDocument(toValue, files.to)
  const before = keyedLists(from)
  const after = keyedLists(to)
  const added: Record<string, string[]> = {}
  const removed: Record<string, string[]> = {}
  const changed: Record<string, DiffEntry[]> = {}
  for (const kind of Object.keys(before)) {
    const oldByKey = new Map(before[kind].map(e => [e.key, e]))
    const newByKey = new Map(after[kind].map(e => [e.key, e]))
    for (const key of oldByKey.keys()) {
      if (!newByKey.has(key)) (removed[kind] ??= []).push(key)
    }
    for (const [key, entry] of newByKey) {
      const oldEntry = oldByKey.get(key)
      if (!oldEntry) {
        (added[kind] ??= []).push(key)
        continue
      }
      const fields = changedFields(oldEntry.body, entry.body)
      if (fields.length > 0) (changed[kind] ??= []).push({ key, fields })
    }
  }
  return {
    files,
    title: from.title !== to.title ? { from: from.title, to: to.title } : null,
    added,
    removed,
    changed,
    issues: { from: issueCounts(from), to: issueCounts(to) },
  }
}

/* ================= file handling + CLI ================= */

class UsageError extends Error {}

function requireDocument(value: unknown, file: string): DocumentModel {
  const doc = migrateDocument(value)
  if (!isDocument(doc)) {
    throw new Error(`${file ? `"${file}" is` : 'The value is'} not an SDD document — expected the exported Document JSON.`)
  }
  return doc
}

function loadDocument(file: string): unknown {
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch (err) {
    throw new Error(`cannot read ${file}: ${err instanceof Error ? err.message : String(err)}`)
  }
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(
      `${file} is not valid JSON — the contract file is the exported Document JSON; ` +
      'convert Markdown/AsciiDoc carriers through the sdd-editor first (see references/carriers.md).',
    )
  }
}

function main(argv: string[]): void {
  const [command, ...rest] = argv
  try {
    if (command === 'inspect') {
      const file = rest[0]
      if (!file) throw new UsageError('usage: sdd.mjs inspect <file.json>')
      const report = inspectDocument(loadDocument(file), file)
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
      process.exitCode = report.ok ? 0 : 1
      return
    }
    if (command === 'diff') {
      const [from, to] = rest
      if (!from || !to) throw new UsageError('usage: sdd.mjs diff <old.json> <new.json>')
      const report = diffDocuments(loadDocument(from), loadDocument(to), { from, to })
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
      return
    }
    throw new UsageError('usage: sdd.mjs inspect <file.json>  |  sdd.mjs diff <old.json> <new.json>')
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`)
    process.exitCode = err instanceof UsageError ? 2 : 2
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2))
}
