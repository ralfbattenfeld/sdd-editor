/**
 * Converts the PTP-PUB business-analysis input document (AsciiDoc) into a
 * document JSON the SDD editor can load (*Load…*) — run with:
 *
 *     npm run convert:ptp-pub [input.adoc] [output.json]
 *
 * Source: `ptp-pub-input-bundle/background/ptp-pub-input-portable.adoc`.
 * The mapping (verified against the parsers of this repo, not assumed):
 *
 *  - 1.1/1.2/1.3/1.4/1.5/1.7  → chapter 1 (intro rich text);
 *  - 4.2 DBML excerpt         → chapter 2, via `parseDbml` — minus the single
 *    `Ref:` line that points at the `Trade` table, which lives in the full
 *    `trade-data.dbml` and is not part of the bundle (the parser rejects a
 *    ref to an absent table; the FK survives as the column's note). The enum
 *    definitions drop — a documented v1 limitation — their names stay as the
 *    attribute types;
 *  - 2.2 use case tables      → chapter 3 cards. The main-flow prose ("1. …
 *    2. …") is split into step rows — an actor step is one that names a
 *    participant, everything else is the system (the flows are system flows
 *    with a reporting actor); the alternative/failure flows become the
 *    extensions table; the *Business rules* cell feeds ruleRefs (ranges like
 *    "BR-3001 to BR-3004" are expanded) and, for its *Transitions* part,
 *    back-fills chapter 5's use-case column;
 *  - 2.1 use case diagram     → the «include»/«extend» relations (the editor
 *    regenerates the diagram itself from them);
 *  - 2.3 sequence diagrams    → chapter 4, via `parseSequencePlantUml`. The
 *    Teoz activation markers (`{start}`/`{end}`/`{start1}`/`{end1}`) are
 *    stripped — they would become phantom lifelines — and the `<->` state
 *    interval lines they connect are dropped (the model has no notes);
 *  - 3.1 states + 3.3 transition table → chapter 5. `(start)` becomes the
 *    entry pseudo-state; the two `(end)` transitions (T-18, T-19) are not
 *    representable — final states get an implicit exit in the editor — so
 *    S-8 is the final state and their "end of the processing run" wording is
 *    folded into the state descriptions; the BR/Source columns of the table
 *    have no transition field and drop (the BRs live in chapter 6 anyway);
 *  - master BR text + 1.6 NFRs → chapter 6. The portable document defers to
 *    the master for the rule wording ("Rules keep the wording of the master"),
 *    so the BR cards quote `spec/master/pub-specification.adoc`; only the BRs
 *    a use case actually references get a card, so no rule dangles and none
 *    is left unexercised;
 *  - chapter 7: derived from the state machine, like every seeded document.
 *
 * The script verifies its own output before writing: migration + shape check,
 * the full document validation, and a Markdown/AsciiDoc round-trip.
 */
import { readFileSync, writeFileSync } from 'node:fs'
// The Markdown export converts the rich-text chapter with DOMParser and the
// DOM Node constants — browser APIs. jsdom is a devDependency, so the script
// borrows its globals (same trick as generate-samples.ts).
import { JSDOM } from 'jsdom'
import { parseDbml } from '../src/dbml'
import { parseSequencePlantUml } from '../src/seqimport'
import { derivePetriFromMachine, stablePetriIds } from '../src/petri'
import { isDocument, migrateDocument } from '../src/migrate'
import { fromAsciiDoc, fromMarkdown, toAsciiDoc, toMarkdown } from '../src/serialization'
import { validateDocument } from '../src/crosscheck'
import { START_ID } from '../src/types'
import type {
  DataModel, DocumentModel, FlowExtension, FlowStep, FunctionalRule,
  SeqMessage, SeqParticipant, SequenceDiagram, SmState, SmTransition, UseCase,
} from '../src/types'

const domWindow = new JSDOM('').window
globalThis.DOMParser = domWindow.DOMParser
globalThis.Node = domWindow.Node

const BUNDLE = '/var/home/ralfbattenfeld/IdeaProjects/ptp-pub-input-bundle'
const INPUT = process.argv[2] ?? `${BUNDLE}/background/ptp-pub-input-portable.adoc`
const MASTER = process.argv[3] ?? `${BUNDLE}/spec/master/pub-specification.adoc`
const OUTPUT = process.argv[4] ?? `${BUNDLE}/ptp-pub.sdd.json`

/** Everything the conversion could not carry over — printed as a report. */
const dropped: string[] = []

// ---------------------------------------------------------------- helpers ----

/** The text between two section headers — starts after the *whole* header line. */
function section(text: string, start: string, end?: string): string {
  const s = text.indexOf(start)
  if (s < 0) throw new Error(`section not found: ${start}`)
  const lineEnd = text.indexOf('\n', s)
  const from = lineEnd < 0 ? text.length : lineEnd + 1
  const e = end ? text.indexOf(end, from) : -1
  return text.slice(from, e < 0 ? text.length : e)
}

/** Every `|===` block of an AsciiDoc fragment, as arrays of trimmed cells. */
function adocTables(fragment: string): string[][][] {
  const tables: string[][][] = []
  for (const m of fragment.matchAll(/\|===\n([\s\S]*?)\n\|===/g)) {
    const rows = m[1].split('\n')
      .filter(line => line.trimStart().startsWith('|'))
      .map(line => line.trim().replace(/^\|/, '').split('|').map(cell => cell.trim()))
    tables.push(rows)
  }
  return tables
}

/** A key→value map from the rows of a two-column `Field | Content` table. */
function fieldMap(rows: string[][]): Map<string, string> {
  const fields = new Map<string, string>()
  for (const row of rows) {
    if (row.length >= 2 && row[0] !== 'Field') fields.set(row[0], row.slice(1).join(' | '))
  }
  return fields
}

/** Editor-friendly plain text: no AsciiDoc backticks, no stray whitespace. */
function cleanText(text: string): string {
  return text.replace(/`/g, '').replace(/\s+/g, ' ').trim()
}

/** Escape the three HTML-significant characters. */
function escapeHtml(text: string): string {
  return cleanText(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * Expand reference lists like "BR-3001 to BR-3004, BR-3006" or "T-2 to T-5"
 * into their members, in document order, de-duplicated.
 */
function expandRefs(text: string): string[] {
  const refs: string[] = []
  for (const m of text.matchAll(/([A-Z]+)-(\d+)(?:\s+to\s+[A-Z]+-(\d+))?/g)) {
    const prefix = m[1]
    const from = Number(m[2])
    const to = m[3] !== undefined && m[3] >= m[2] ? Number(m[3]) : from
    for (let n = from; n <= to; n++) refs.push(`${prefix}-${n}`)
  }
  return [...new Set(refs)]
}

/** Split "… preamble … 1. … 2. …" into the preamble and the numbered items. */
function splitNumbered(text: string): { preamble: string; items: string[] } {
  const marks = [...text.matchAll(/(?:^|\s)(\d+)\.\s/g)]
  if (marks.length === 0) return { preamble: cleanText(text), items: [] }
  const first = marks[0].index ?? 0
  const preamble = text.slice(0, first).trim()
  const items: string[] = []
  for (let i = 0; i < marks.length; i++) {
    const start = (marks[i].index ?? 0) + marks[i][0].indexOf(`${marks[i][1]}.`)
    const end = i + 1 < marks.length ? (marks[i + 1].index ?? 0) : text.length
    items.push(text.slice(start, end).replace(/^\d+\.\s*/, '').replace(/\s+/g, ' ').trim())
  }
  return { preamble: cleanText(preamble), items }
}

/** Split a precondition cell into its sentences. */
function splitSentences(text: string): string[] {
  return cleanText(text).split(/(?<=\.)\s+(?=[A-Z"(])/).map(s => s.trim()).filter(Boolean)
}

/**
 * The actor of a main-flow step. The PTP-PUB flows are system flows: every
 * step is a system action except the ones that name a participant — those are
 * the report/ack steps of the participants.
 */
function stepActor(text: string, primaryActor: string): string {
  const participant = /^participant\s+(\d)/i.exec(text)
  if (participant) return `Participant ${participant[1]}`
  if (/^the participant\b/i.test(text)) return primaryActor
  return 'System'
}

/**
 * Alternative/failure-flow cells → extension rows. Each "Step N, …" segment
 * becomes one row (condition before the first colon, behaviour after); a
 * segment without a step number keeps the whole cell as its behaviour.
 */
function extensionsFromFlow(cell: string, failure: boolean): FlowExtension[] {
  const text = cleanText(cell)
  if (!text || text === 'none' || text === '@TODO') return []
  const segments = text.split(/(?=Step \d+)/).map(s => s.trim()).filter(Boolean)
  return segments.map(segment => {
    const withStep = /^Step (\d+),?\s*([\s\S]*)$/.exec(segment)
    const rest = withStep ? withStep[2] : segment
    const colon = rest.indexOf(': ')
    return {
      id: '', // stamped by the caller
      step: withStep ? withStep[1] : '',
      condition: failure && !withStep ? 'Failure flow' : colon >= 0 ? rest.slice(0, colon) : '',
      behavior: colon >= 0 ? rest.slice(colon + 2) : rest,
      backTo: '— (end)',
    }
  })
}

// ------------------------------------------------------------ chapter 1 ----

/** The intro rich text: purpose, processing overview, scope, actors, glossary, constraints. */
function buildIntro(adoc: string): string {
  const purpose = section(adoc, '=== 1.1 Purpose', '=== 1.2')
  const scope = section(adoc, '=== 1.2 Scope', '=== 1.3')
  const actors = section(adoc, '=== 1.3 Actors', '=== 1.4')
  const processing = section(adoc, '=== 1.4 Overview', '=== 1.5')
  const glossary = section(adoc, '=== 1.5 Glossary', '=== 1.6')
  const constraints = section(adoc, '=== 1.7 Regulatory', '== 2.')

  const out: string[] = [
    '<p><em>Converted from background/ptp-pub-input-portable.adoc (0.1 / 2026-12-27, Draft). '
    + 'The business rules of chapter 6 quote the master spec (spec/master/pub-specification.adoc, '
    + 'based on SSX-PTP-PUB-FSPC v3.7.0). The @TODO markers and OP-xx open points come from the source document.</em></p>',
  ]

  out.push('<h2>Purpose and business context</h2>')
  for (const paragraph of purpose.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean)) {
    out.push(`<p>${escapeHtml(paragraph)}</p>`)
  }

  out.push('<h2>Overview of the processing</h2>')
  out.push('<ol>')
  for (const line of processing.split('\n')) {
    const item = /^\.\s+(.*)$/.exec(line)
    if (item) out.push(`<li>${escapeHtml(item[1])}</li>`)
  }
  out.push('</ol>')
  // The SEQ-1…SEQ-5 table names the BA's supplementary sequence diagrams — kept
  // as a list so the chapter-4 diagrams stay traceable back to them.
  const seqTable = adocTables(processing)[0]
  if (seqTable) {
    out.push('<p>The supplementary delivery of the BA holds five sequence diagrams, used in this document as SEQ-1 to SEQ-5:</p>')
    out.push('<ul>')
    for (const row of seqTable) {
      if (row[0] !== 'ID' && row[0].startsWith('SEQ-')) out.push(`<li><strong>${escapeHtml(row[0])}</strong> — ${escapeHtml(row[1] ?? '')}</li>`)
    }
    out.push('</ul>')
  }

  out.push('<h2>Scope</h2>')
  for (const row of adocTables(scope)[0]) {
    out.push(`<p><strong>${escapeHtml(row[0])}.</strong> ${escapeHtml(row[1] ?? '')}</p>`)
  }

  out.push('<h2>Actors and neighbouring systems</h2>')
  out.push('<ul>')
  for (const row of adocTables(actors)[0]) {
    if (row[0] === 'Name') continue // header
    out.push(`<li><strong>${escapeHtml(row[0])}</strong> (${escapeHtml(row[1] ?? '')}) — ${escapeHtml(row[2] ?? '')} Interface: ${escapeHtml(row[3] ?? '')}</li>`)
  }
  out.push('</ul>')

  out.push('<h2>Glossary</h2>')
  out.push('<ul>')
  for (const row of adocTables(glossary)[0]) {
    if (row[0] === 'Term') continue // header
    const source = row[2] && row[2] !== '-' ? ` (${escapeHtml(row[2])})` : ''
    out.push(`<li><strong>${escapeHtml(row[0])}</strong> — ${escapeHtml(row[1] ?? '')}${source}</li>`)
  }
  out.push('</ul>')

  out.push('<h2>Regulatory and other constraints</h2>')
  out.push('<ul>')
  for (const line of constraints.split('\n')) {
    const item = /^\*\s+(.*)$/.exec(line.trim())
    if (item) out.push(`<li>${escapeHtml(item[1])}</li>`)
  }
  out.push('</ul>')

  return out.join('\n')
}

// ------------------------------------------------------------ chapter 2 ----

/** The 4.2 DBML excerpt — minus the Ref line to the absent `Trade` table. */
function buildDataModel(adoc: string): DataModel {
  const start = adoc.indexOf('[source,dbml]')
  if (start < 0) throw new Error('no [source,dbml] block found (4.2)')
  const open = adoc.indexOf('----', start)
  const close = adoc.indexOf('----', open + 4)
  const dbml = adoc.slice(open + 4, close).split('\n')
  const kept: string[] = []
  for (const line of dbml) {
    if (line.trim().startsWith('Ref:')) {
      // The excerpt's only Ref points at Trade, which lives in the full
      // trade-data.dbml — not part of the bundle. The parser rejects a ref to
      // an absent table; the FK survives as the tradeMatchId column's note.
      dropped.push(`ch. 2: DBML "${line.trim()}" — target table not in the excerpt`)
      continue
    }
    kept.push(line)
  }
  const enums = kept.filter(l => l.startsWith('Enum ')).length
  if (enums > 0) dropped.push(`ch. 2: ${enums} enum definitions (v1 limitation) — the enum names survive as attribute types`)
  const result = parseDbml(kept.join('\n'))
  if (!result.ok) throw new Error(`DBML import failed: ${result.errors.join('; ')}`)
  return { ...result.model, name: 'PTP-PUB — Publication (excerpt)' }
}

// ------------------------------------------------------------ chapter 3 ----

/** The 2.2 use case tables → use case cards (relations are filled by the caller). */
function buildUseCases(adoc: string): { useCases: UseCase[]; transitionsByUc: Map<string, string[]> } {
  const block = section(adoc, '=== 2.2 Use case table', '=== 2.3')
  const useCases: UseCase[] = []
  const transitionsByUc = new Map<string, string[]>()
  const ucBlocks = [...block.matchAll(/\*UC-(\d{4}) ([^*]+)\*\s*\n\s*\[%header,cols="1,5"\]\s*\n\|===\n([\s\S]*?)\n\|===/g)]
  if (ucBlocks.length === 0) throw new Error('no use case tables found (2.2)')
  ucBlocks.forEach(m => {
    const ref = `UC-${m[1]}`
    // m[3] is the table content between the |=== markers — re-wrap it so the
    // table parser sees one.
    const rows = adocTables(`|===\n${m[3]}\n|===`)[0]
    if (!rows) throw new Error(`no table found for ${ref}`)
    const fields = fieldMap(rows)
    // The id scheme the carriers assign: derived from the UC ref, so a
    // Markdown/AsciiDoc round-trip keeps the ids (serialization's buildUseCase).
    const id = ref.toLowerCase()
    const primaryActor = cleanText(fields.get('Primary actor') ?? '')

    // Main flow: numbered prose → step rows. A leading preamble ("For each
    // deferred trade, in this order (BR-3027):") joins the first step.
    const { preamble, items } = splitNumbered(fields.get('Main flow') ?? '')
    const mainFlow: FlowStep[] = items.map((item, j): FlowStep => ({
      id: `${id}-f${j + 1}`,
      actor: stepActor(item, primaryActor),
      action: j === 0 && preamble ? `${preamble} ${item}` : item,
      systemResponse: '',
    }))

    // Alternative + failure flows → extensions.
    const extensions = [
      ...extensionsFromFlow(fields.get('Alternative flows') ?? '', false),
      ...extensionsFromFlow(fields.get('Failure flows') ?? '', true),
    ].map((e, j): FlowExtension => ({ ...e, id: `${id}-x${j + 1}` }))

    // Business rules cell: "BR-… list. Transitions T-… list."
    const businessRules = fields.get('Business rules') ?? ''
    const [rulePart, transitionPart] = businessRules.split(/Transitions\s+/)
    const ruleRefs = expandRefs(rulePart ?? '').filter(r => r.startsWith('BR-'))
    const transitionRefs = expandRefs(transitionPart ?? '').filter(r => r.startsWith('T-'))
    if (transitionRefs.length > 0) transitionsByUc.set(ref, transitionRefs)
    for (const field of ['Related state diagram', 'Source']) {
      const value = fields.get(field)
      if (value) dropped.push(`ch. 3: ${ref} "${field}: ${cleanText(value)}" — no field for it`)
    }

    useCases.push({
      id,
      ref,
      title: cleanText(m[2]),
      primaryActor,
      secondaryActors: cleanText(fields.get('Other actors') ?? ''),
      trigger: cleanText(fields.get('Trigger') ?? ''),
      goal: cleanText(fields.get('Goal') ?? ''),
      preconditions: splitSentences(fields.get('Preconditions') ?? ''),
      mainFlow,
      postcondition: cleanText(fields.get('Postconditions') ?? ''),
      extensions,
      ruleRefs,
      includes: [],
      extends: '',
    })
  })
  return { useCases, transitionsByUc }
}

/** The 2.1 diagram's «include»/«extend» arrows → the relations of the cards. */
function applyUcRelations(adoc: string, useCases: UseCase[]): void {
  const diagram = section(adoc, '=== 2.1 Diagram', '=== 2.2')
  const refOf = (alias: string) => `UC-${alias.replace(/^UC/, '')}`
  for (const line of diagram.split('\n')) {
    const include = /^UC(\d+) \.\.> UC(\d+) : <<include>>/.exec(line.trim())
    const extend = /^UC(\d+) \.\.> UC(\d+) : <<extend>>/.exec(line.trim())
    if (include) {
      const uc = useCases.find(u => u.ref === refOf(`UC${include[1]}`))
      const target = refOf(`UC${include[2]}`)
      if (uc && !uc.includes.includes(target)) uc.includes.push(target)
    } else if (extend) {
      const uc = useCases.find(u => u.ref === refOf(`UC${extend[1]}`))
      if (uc && !uc.extends) uc.extends = refOf(`UC${extend[2]}`)
    }
  }
}

// ------------------------------------------------------------ chapter 4 ----

/**
 * Strip the Teoz activation markers of the BA's diagrams: `{start}`/`{end}`
 * prefixes would become phantom lifelines, and the `<->` state-interval lines
 * they connect have no representation in the model.
 */
function cleanTeozMarkers(text: string, label: string): string {
  const kept = text.split('\n').filter(line => {
    if (/\{[^}]*\}\s*<->\s*\{[^}]*\}/.test(line)) {
      dropped.push(`ch. 4: ${label} — dropped Teoz state-interval line "${line.trim()}"`)
      return false
    }
    return true
  })
  return kept.map(line => line.replace(/^\s*\{[^}]*\}\s*/, '')).join('\n')
}

/** The 2.3 sequence diagrams (the importable ones) → chapter 4 cards. */
function buildDiagrams(adoc: string): SequenceDiagram[] {
  // The four sequence diagrams of 2.3 (ucd-contingent is an activity diagram —
  // not importable, see the conversion report). The caption line under the
  // anchor is the diagram's title; the anchor names the use case it illustrates.
  const anchors: [anchor: string, useCase: string][] = [
    ['ucd-3001-publish-one-sided-trade', 'UC-3001'],
    ['ucd-3002-publish-two-sided-trade', 'UC-3002'],
    ['ucd-3005-cancel-trade', 'UC-3005'],
    ['ucd-3006-publish-countertrade', 'UC-3006'],
  ]
  const diagrams: SequenceDiagram[] = []
  anchors.forEach(([anchor, useCase], i) => {
    const anchorIndex = adoc.indexOf(`[[${anchor}]]`)
    if (anchorIndex < 0) throw new Error(`diagram anchor not found: ${anchor}`)
    const caption = /^\.(.*)$/m.exec(adoc.slice(anchorIndex, anchorIndex + 400))
    const title = caption ? cleanText(caption[1]) : useCase
    const start = adoc.indexOf('@startuml', anchorIndex)
    const end = adoc.indexOf('@enduml', start)
    const block = adoc.slice(start, end + '@enduml'.length)
    const cleaned = cleanTeozMarkers(block, anchor)

    const result = parseSequencePlantUml(cleaned)
    const parsed = result.diagrams[0]
    if (!parsed || parsed.participants.length === 0) throw new Error(`no diagram parsed from ${anchor}`)
    for (const warning of result.warnings) {
      // The parser's per-line notes are expected for the skipped syntax
      // (skinparam, activate/deactivate, nested frames) — keep them distinct
      // from real findings.
      dropped.push(`ch. 4: ${anchor} — ${warning}`)
    }

    // Stamp ids and resolve the parsed names against the diagram's own
    // participants — the same remapping the store's importSequences does.
    const id = `seq-${String(i + 1).padStart(2, '0')}`
    const participants: SeqParticipant[] = parsed.participants.map((p, j) => ({
      id: `${id}-p${j + 1}`, name: p.name, kind: p.kind,
    }))
    const idByName = new Map<string, string>()
    for (const p of participants) idByName.set(p.name.trim().toLowerCase(), p.id)
    const fragmentIds = parsed.fragments.map((_, j) => `${id}-frag${j + 1}`)
    const messages: SeqMessage[] = parsed.messages.map((m, j) => {
      const from = idByName.get(m.from.trim().toLowerCase()) ?? participants[0]?.id ?? ''
      const to = m.kind === 'self' ? from : (idByName.get(m.to.trim().toLowerCase()) ?? from)
      const message: SeqMessage = { id: `${id}-m${j + 1}`, from, to, kind: m.kind, label: m.label }
      if (m.fragment !== undefined && fragmentIds[m.fragment] !== undefined) {
        message.fragment = fragmentIds[m.fragment]
        if (m.branch !== undefined) message.branch = m.branch
      }
      return message
    })
    diagrams.push({
      id,
      title,
      useCase,
      participants,
      messages,
      fragments: parsed.fragments.map((f, j) => ({ id: fragmentIds[j], kind: f.kind, conditions: [...f.conditions] })),
    })
  })
  dropped.push('ch. 4: ucd-contingent-transactions-flow — an activity diagram (start/if/while), not a sequence diagram; not imported')
  return diagrams
}

// ------------------------------------------------------------ chapter 5 ----

const STATE_POSITIONS: Record<string, { x: number; y: number }> = {
  // The document's own layout: evaluation, routes, indicator, result.
  'S-1': { x: 40, y: 320 },
  'S-2': { x: 400, y: 40 },
  'S-3': { x: 400, y: 200 },
  'S-4': { x: 400, y: 360 },
  'S-5': { x: 400, y: 520 },
  'S-6': { x: 760, y: 320 },
  'S-7': { x: 1120, y: 220 },
  'S-8': { x: 1120, y: 440 },
}

/**
 * The state-id scheme the carriers assign (`st-<slug>` — serialization's
 * buildStateMachine slugifies the state name; mirrored here so a
 * Markdown/AsciiDoc round-trip keeps the ids).
 */
function stateIdOf(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return `st-${slug || 'state'}`
}

/** The 3.1 state table + 3.3 transition table → the state machine. */
function buildMachine(adoc: string, transitionsByUc: Map<string, string[]>): DocumentModel['machine'] {
  // The transition that causes each transition, first use case in document
  // order wins (the model carries one use-case column per transition).
  const useCaseOfTransition = new Map<string, string>()
  for (const [ucRef, transitions] of transitionsByUc) {
    for (const t of transitions) {
      if (!useCaseOfTransition.has(t)) useCaseOfTransition.set(t, ucRef)
    }
  }

  const statesFragment = section(adoc, '=== 3.1 Entity', '=== 3.2')
  const stateTable = adocTables(statesFragment)[1] // [0] is the entity info table
  if (!stateTable) throw new Error('no state table found (3.1)')
  const states: SmState[] = []
  const idByName = new Map<string, string>()
  for (const row of stateTable) {
    if (row[0] === 'State') continue // header
    // The bare id ("S-1") keys the positions; the carrier's state id derives
    // from the full label ("S-1 Evaluating"), like the importers' buildStateMachine.
    const label = cleanText(row[0])
    const bareId = /^S-\d+/.exec(label)?.[0]
    if (!bareId) continue
    const stateId = stateIdOf(label)
    // The transition table references states by their bare id ("S-1"), the
    // state table labels them in full ("S-1 Evaluating") — both resolve.
    idByName.set(label, stateId)
    idByName.set(bareId, stateId)
    states.push({
      id: stateId,
      name: label,
      description: `${cleanText(row[1] ?? '')} publicationIndicator — ${cleanText(row[2] ?? '')}.`,
      initial: bareId === 'S-1',
      final: bareId === 'S-8',
      position: STATE_POSITIONS[bareId] ?? { x: 40, y: 40 },
    })
  }
  // T-18/T-19 ("end of the processing run") have no target in the model — the
  // run-end wording folds into the descriptions of the states that end there.
  const s7 = states.find(s => /^S-7/.test(s.name))
  if (s7) s7.description += ' Ends the processing run (T-18 in the source diagram); T-17 re-enters it after a deletion.'
  const s8 = states.find(s => /^S-8/.test(s.name))
  if (s8) s8.description += ' Final state — ends the processing run (T-19 in the source diagram).'

  const transitionTable = adocTables(section(adoc, '=== 3.3 Transition table', '=== 3.4'))[0]
  if (!transitionTable) throw new Error('no transition table found (3.3)')
  const transitions: SmTransition[] = []
  for (const row of transitionTable) {
    if (row[0] === 'ID') continue // header
    // The BR and Source columns of the table have no transition field — they
    // drop (see the report line below the loop).
    const [id, from, trigger, guard, action, to] = row
    const stateIdOfCell = (cell: string) => idByName.get(cleanText(cell)) ?? ''
    if (cleanText(to) === '(end)') {
      // The editor gives final states an implicit exit — the run-end edges are
      // covered by the final-state flag and the descriptions above.
      dropped.push(`ch. 5: ${id} → (end) — final states carry an implicit exit; folded into the state description`)
      continue
    }
    transitions.push({
      // The carrier's transition ids are sequential (t-01, t-02, …) — the
      // document's own T-IDs survive in the use-case back-fill and the
      // (end)-drop report above.
      id: `t-${String(transitions.length + 1).padStart(2, '0')}`,
      source: cleanText(from) === '(start)' ? START_ID : stateIdOfCell(from),
      target: stateIdOfCell(to),
      trigger: cleanText(trigger).replace(/^\[(.+)\]$/, '$1'),
      guard: cleanText(guard) === 'none' ? '' : cleanText(guard).replace(/^\[(.+)\]$/, '$1'),
      action: cleanText(action) === 'none' ? '' : cleanText(action),
      useCase: useCaseOfTransition.get(cleanText(id)) ?? '',
      testRef: '',
    })
  }
  dropped.push('ch. 5: transition table BR/Source columns — no transition fields for them (the BRs live in chapter 6, the F-refs are master cross-references)')
  return { name: 'Publication of a trade (SD-1)', states, transitions }
}

// ------------------------------------------------------------ chapter 6 ----

/**
 * Flatten an AsciiDoc rule body into one readable line: anchors gone, list
 * markers as bullets, backticks stripped, table rows kept pipe-joined (the
 * Markdown/AsciiDoc exporters escape the pipes again).
 */
function flattenAdoc(text: string): string {
  return text
    .replace(/\[\[[^\]]*\]\]/g, '')
    .replace(/^\s*\[\.[^\]]*\]#/gm, '')
    .replace(/#\s*$/gm, '')
    .replace(/^\s*\*\s+(?=\S)/gm, '• ')
    .replace(/`/g, '')
    .replace(/^\s*\|(.+)\|\s*$/gm, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

/** The BR cards (quoted from the master) + the 1.6 NFR rows. */
function buildRules(adoc: string, master: string, useCases: UseCase[]): FunctionalRule[] {
  const referenced = [...new Set(useCases.flatMap(uc => uc.ruleRefs))].sort(
    (a, b) => Number(a.split('-')[1]) - Number(b.split('-')[1]),
  )
  const rules: FunctionalRule[] = []
  for (const ref of referenced) {
    const head = new RegExp(`\\[\\[${ref}\\]\\]\\*${ref}: ([^*]+)\\*`).exec(master)
    if (!head) {
      dropped.push(`ch. 6: ${ref} — not found in the master spec, placeholder card`)
      rules.push({
        id: '',
        ref,
        description: 'Wording not found in the master — see spec/master/pub-specification.adoc.',
        source: 'Master pub-specification.adoc',
      })
      continue
    }
    const rest = master.slice(head.index + head[0].length)
    const stop = rest.search(/\n\[\[BR-\d+\]\]|\n==/)
    const body = flattenAdoc(stop >= 0 ? rest.slice(0, stop) : rest)
    rules.push({
      id: '',
      ref,
      description: `${head[1].trim()}. ${body}`.trim(),
      source: 'Master pub-specification.adoc (SSX-PTP-PUB-FSPC v3.7.0)',
    })
  }
  // The 1.6 NFR table has no refs of its own — they get NFR-NN ids.
  const nfrTable = adocTables(section(adoc, '=== 1.6 Non-functional', '=== 1.7'))[0]
  let n = 0
  for (const row of nfrTable) {
    if (row[0] === 'Topic') continue // header
    n += 1
    rules.push({
      id: '',
      ref: `NFR-${String(n).padStart(2, '0')}`,
      description: `${row[0]}: ${flattenAdoc(row[1] ?? '')}`,
      source: row[2] && row[2] !== '-' ? row[2] : 'PTP-PUB input document (1.6)',
    })
  }
  return rules.map((rule, i) => ({ ...rule, id: `rule-${String(i + 1).padStart(2, '0')}` }))
}

// ----------------------------------------------------------- assembly ----

function buildDocument(adoc: string, master: string): DocumentModel {
  const { useCases, transitionsByUc } = buildUseCases(adoc)
  applyUcRelations(adoc, useCases)
  const machine = buildMachine(adoc, transitionsByUc)
  const doc: DocumentModel = {
    title: 'Business Analysis Input: PTP-PUB (Publication)',
    intro: buildIntro(adoc),
    datamodel: buildDataModel(adoc),
    useCases,
    diagrams: buildDiagrams(adoc),
    machine,
    rules: buildRules(adoc, master, useCases),
    // Chapter 7: derived from the state machine — the standard embedding —
    // with the sequential id scheme, like every seeded document.
    petri: stablePetriIds(derivePetriFromMachine(machine)),
  }
  return doc
}

// ---------------------------------------------------------- verification ----

/** Deep-copy with every `position` key removed — the carriers re-lay out. */
function withoutPositions(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutPositions)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) {
      if (k !== 'position') out[k] = withoutPositions(v)
    }
    return out
  }
  return value
}

/**
 * Deep-copy with every `position` key removed — the carriers re-lay out — and
 * the intro's between-tag whitespace normalized (the Markdown carrier joins
 * the rich-text blocks without newlines; TipTap renders both identically).
 */
function normalizeForCompare(doc: DocumentModel): DocumentModel {
  const stripped = withoutPositions(doc) as DocumentModel
  return { ...stripped, intro: stripped.intro.replace(/>\s+</g, '><') }
}

/** Key-order-insensitive JSON — round-trip comparisons must not trip on it. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      return Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
    }
    return v
  })
}

/** Up to `limit` JSON paths whose values differ — for round-trip debugging. */
function differences(a: unknown, b: unknown, path: string, out: string[], limit: number): void {
  if (out.length >= limit) return
  if (canonical(a) === canonical(b)) return
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      out.push(`${path}: length ${a.length} ≠ ${b.length}`)
      return
    }
    a.forEach((item, i) => differences(item, b[i], `${path}[${i}]`, out, limit))
    return
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)])
    for (const key of keys) differences((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], `${path}.${key}`, out, limit)
    return
  }
  out.push(`${path}: ${canonical(a)} ≠ ${canonical(b)}`)
}

function verify(doc: DocumentModel): void {
  // 1. The JSON the script writes must survive the editor's load path.
  const json = JSON.stringify(doc, null, 2)
  const migrated = migrateDocument(JSON.parse(json))
  if (!isDocument(migrated)) throw new Error('the built document does not pass isDocument after migration')

  // 2. The full validation — the same checks the document check panel runs.
  const issues = validateDocument(doc)
  const bySeverity = { error: [] as string[], warning: [] as string[], info: [] as string[] }
  for (const issue of issues) bySeverity[issue.severity].push(`${issue.code}: ${issue.message}`)
  console.log(`\nValidation: ${bySeverity.error.length} error(s), ${bySeverity.warning.length} warning(s), ${bySeverity.info.length} info`)
  for (const severity of ['error', 'warning', 'info'] as const) {
    for (const line of bySeverity[severity]) console.log(`  [${severity}] ${line}`)
  }

  // 3. Markdown + AsciiDoc round-trips — the carriers must reproduce the model
  //    (positions are re-laid-out and the intro's block whitespace is joined
  //    by the importers, hence normalized). DUMP_DIR writes the carriers out
  //    for inspection when a round-trip fails.
  for (const [name, exportFn, importFn] of [
    ['Markdown', toMarkdown, fromMarkdown],
    ['AsciiDoc', toAsciiDoc, fromAsciiDoc],
  ] as const) {
    const text = exportFn(doc)
    const dumpDir = process.env.DUMP_DIR
    if (dumpDir) writeFileSync(`${dumpDir}/ptp-pub.${name === 'Markdown' ? 'md' : 'adoc'}`, text)
    const back = importFn(text)
    if (!back) throw new Error(`${name} round-trip: the importer rejected the export`)
    const diffs: string[] = []
    differences(normalizeForCompare(doc), normalizeForCompare(back), '', diffs, 12)
    if (diffs.length > 0) {
      throw new Error(`${name} round-trip: the re-imported document differs:\n  ${diffs.join('\n  ')}`)
    }
    console.log(`${name} round-trip: ok`)
  }

  if (bySeverity.error.length > 0) throw new Error('the document check reports errors — fix the converter')
}

// ----------------------------------------------------------------- main ----

const adoc = readFileSync(INPUT, 'utf8')
const master = readFileSync(MASTER, 'utf8')
const doc = buildDocument(adoc, master)
verify(doc)

writeFileSync(OUTPUT, JSON.stringify(doc, null, 2) + '\n')

console.log(`\nWrote ${OUTPUT}`)
console.log(`  title:      ${doc.title}`)
console.log(`  ch. 2:      ${doc.datamodel.entities.length} entity/entities, ${doc.datamodel.entities.reduce((n, e) => n + e.attributes.length, 0)} attributes`)
console.log(`  ch. 3:      ${doc.useCases.length} use cases (${doc.useCases.reduce((n, uc) => n + uc.mainFlow.length, 0)} steps, ${doc.useCases.reduce((n, uc) => n + uc.extensions.length, 0)} extensions, ${doc.useCases.filter(uc => uc.includes.length > 0 || uc.extends).length} with relations)`)
console.log(`  ch. 4:      ${doc.diagrams.length} diagrams (${doc.diagrams.map(d => `${d.id}: ${d.participants.length} participants, ${d.messages.length} messages, ${d.fragments.length} fragments`).join('; ')})`)
console.log(`  ch. 5:      ${doc.machine.states.length} states, ${doc.machine.transitions.length} transitions`)
console.log(`  ch. 6:      ${doc.rules.length} rules (${doc.rules.filter(r => r.ref.startsWith('BR-')).length} BR, ${doc.rules.filter(r => r.ref.startsWith('NFR-')).length} NFR)`)
console.log(`  ch. 7:      ${doc.petri.places.length} places, ${doc.petri.transitions.length} transitions (derived)`)
console.log(`\nNot carried over (${dropped.length}):`)
for (const line of dropped) console.log(`  - ${line}`)