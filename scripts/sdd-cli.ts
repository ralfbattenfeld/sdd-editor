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
import type { BaseLayer, DocumentModel, Issue } from '../src/types'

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
    enums: number
    petriPlaces: number
    petriTransitions: number
  }
  /** The traceability anchors an agent cites — see references/ids.md. */
  index: {
    useCases: { id: string; ref: string; title: string; ruleRefs: string[] }[]
    /** `dataModelRefs` — the data-model elements the rule constrains (`order`, `order.status`, `order_status.paid`). */
    rules: { id: string; ref: string; source: string; dataModelRefs: string[] }[]
    states: { id: string; name: string; initial: boolean; final: boolean }[]
    diagrams: { id: string; title: string; useCase: string }[]
    entities: { id: string; name: string; attributes: string[] }[]
    enums: { id: string; name: string; values: string[] }[]
  }
  /**
   * The embedded base foundations — read-only snapshots with independent
   * versions. Absent for a standalone document. A use case may exercise a
   * base rule and a rule's `dataModelRefs` may point into the base data
   * model: resolve references against the local index ∪ this section.
   */
  base?: {
    dataModel?: { title: string; version: string; source?: string; entities: string[]; enums: string[] }
    rules?: { title: string; version: string; source?: string; refs: string[] }
  }
  issues: Issue[]
  counts: { error: number; warning: number; info: number }
  /** No errors — the document may be consumed as the contract. */
  ok: boolean
}

/**
 * The base foundations as provenance — what each embedded layer is called,
 * which revision it was synced against, and the names / references it carries
 * (so agents can resolve a rule reference or a use case's rule against the
 * base too). Absent for a standalone document.
 */
function baseReport(doc: DocumentModel): InspectReport['base'] {
  const base = doc.base
  if (!base) return undefined
  const dm = base.dataModel
  const rules = base.rules
  return {
    ...(dm ? {
      dataModel: {
        title: dm.title,
        version: dm.version,
        source: dm.source,
        entities: dm.content.entities.map(e => e.name),
        enums: (dm.content.enums ?? []).map(e => e.name),
      },
    } : {}),
    ...(rules ? {
      rules: {
        title: rules.title,
        version: rules.version,
        source: rules.source,
        refs: rules.content.map(r => r.ref),
      },
    } : {}),
  }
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
      enums: (doc.datamodel.enums ?? []).length,
      petriPlaces: doc.petri.places.length,
      petriTransitions: doc.petri.transitions.length,
    },
    index: {
      useCases: doc.useCases.map(uc => ({ id: uc.id, ref: uc.ref, title: uc.title, ruleRefs: uc.ruleRefs })),
      rules: doc.rules.map(rule => ({ id: rule.id, ref: rule.ref, source: rule.source, dataModelRefs: rule.dataModelRefs ?? [] })),
      states: doc.machine.states.map(s => ({ id: s.id, name: s.name, initial: s.initial, final: s.final })),
      diagrams: doc.diagrams.map(d => ({ id: d.id, title: d.title, useCase: d.useCase })),
      entities: doc.datamodel.entities.map(e => ({ id: e.id, name: e.name, attributes: e.attributes.map(a => a.name) })),
      enums: (doc.datamodel.enums ?? []).map(e => ({ id: e.id, name: e.name, values: e.values.map(v => v.name) })),
    },
    base: baseReport(doc),
    issues,
    counts,
    ok: counts.error === 0,
  }
}

/* ================= diff ================= */

export interface DiffEntry { key: string; fields: string[] }

/** A base layer's change between two exports — a re-sync, or added / removed. */
export interface BaseLayerChange {
  /** The layer's version before / after — null when the layer is absent. */
  from: string | null
  to: string | null
  /** The embedded content differs, independent of the version. */
  contentChanged: boolean
}

export interface DiffReport {
  files: { from: string; to: string }
  /** Set when the document title changed. */
  title: { from: string; to: string } | null
  /** Per kind, the keys the newer document gained / lost. */
  added: Record<string, string[]>
  removed: Record<string, string[]>
  /** Per kind, the entities kept under the same key with changed fields. */
  changed: Record<string, DiffEntry[]>
  /**
   * Set when a base foundation changed — re-synced (version or content),
   * added or removed. The base layers are snapshots with independent
   * versions; the report names the versions and says whether the content
   * moved. Absent when the base is untouched.
   */
  base?: { dataModel?: BaseLayerChange; rules?: BaseLayerChange }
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
    // Enums are cited by name too — the type a column references.
    enums: (doc.datamodel.enums ?? []).map(e => ({ key: e.name, body: e as unknown as Record<string, unknown> })),
  }
}

/**
 * One base layer's change between two exports. The layers are snapshots with
 * independent versions — a re-sync moves the version and (usually) the
 * content; either counts. Absent layers that stayed absent report nothing.
 */
function layerChange<T>(from: BaseLayer<T> | undefined, to: BaseLayer<T> | undefined): BaseLayerChange | undefined {
  if (!from && !to) return undefined
  const versionChanged = (from?.version ?? null) !== (to?.version ?? null)
  const contentChanged = JSON.stringify(from?.content ?? null) !== JSON.stringify(to?.content ?? null)
  if (!versionChanged && !contentChanged) return undefined
  return { from: from?.version ?? null, to: to?.version ?? null, contentChanged }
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
  const base: DiffReport['base'] = {}
  const dataModelChange = layerChange(from.base?.dataModel, to.base?.dataModel)
  const rulesChange = layerChange(from.base?.rules, to.base?.rules)
  if (dataModelChange) base.dataModel = dataModelChange
  if (rulesChange) base.rules = rulesChange

  return {
    files,
    title: from.title !== to.title ? { from: from.title, to: to.title } : null,
    added,
    removed,
    changed,
    ...(Object.keys(base).length > 0 ? { base } : {}),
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
