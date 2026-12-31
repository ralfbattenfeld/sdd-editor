import { SEQ_PARTICIPANT_KINDS } from './types'
import type { SeqMessageKind, SeqParticipantKind } from './types'

/**
 * Standalone PlantUML *sequence* diagram parser — the reader side of the
 * "Import PlantUML…" dialog of chapter 4 (and, via serialization.ts, the
 * fallback for hand-written PlantUML blocks in Markdown/AsciiDoc imports).
 *
 * The editor stores a flat model (participants + messages), so the parser
 * accepts what that model can carry and *reports* what it cannot:
 *
 *  - participant declarations — all eight PlantUML kinds, as
 *    `"Quoted Name" as Alias`, `"Quoted Name"`, `Name as Alias` or a bare
 *    `Name` (trailing `#colour` / `<<stereotype>>` decorations are dropped);
 *  - arrows between declared *and* undeclared endpoints — undeclared names
 *    become implicit participants, exactly like PlantUML does;
 *  - every arrow flavour verified against a real PlantUML renderer (Kroki):
 *    `->`, `-->`, `->>`, `->x`, `--x`, `=>`, `==>`, `->o`, `--o`, `-\`, `--\`,
 *    `+->`, the reversed `<-`, `<--`, `<->` and coloured forms such as
 *    `-[#red]>` / `-[#red]->` (the colour is dropped — the model has none).
 *    A `-[hidden]->` link only anchors the lifelines and yields no message;
 *  - `title` (or the name after `@startuml`) becomes the diagram title;
 *    comments (`'`), `skinparam`, `autonumber` and friends are skipped.
 *
 * What the flat model cannot carry — `alt`/`opt`/`loop` fragments, notes,
 * activation bars — is skipped and counted in `warnings`, so the dialog can
 * tell the user exactly what was left out.
 */

/** One parsed diagram — participants and messages reference each other by *name*. */
export interface ParsedSequenceDiagram {
  title: string
  participants: { name: string; kind: SeqParticipantKind }[]
  messages: { from: string; to: string; kind: SeqMessageKind; label: string }[]
}

export interface SequenceParseResult {
  /** Only blocks that yielded a participant or a message; empty blocks are dropped. */
  diagrams: ParsedSequenceDiagram[]
  /** Human-readable notes about lines that could not be represented. */
  warnings: string[]
}

/** Declaration keywords, built from the model's kind list (single source of truth). */
const DECL_RE = new RegExp(`^(${SEQ_PARTICIPANT_KINDS.join('|')})\\s+(.+)$`, 'i')

/**
 * Arrow bodies, longest/most specific first so `-->` never degrades to `->`.
 * `\\` is a literal backslash; `[<>]` catches what is left of coloured arrows
 * (`-[#red]>` → `>`) once the style marker has been stripped.
 */
const ARROW_RE = /^(.+?)\s*(-->>|->>|->x|--x|->o|--o|<->|<--|<-|-->|->|==>|=>|--\\|-\\|\+->|[<>])\s*(.*)$/

/** Structural lines the flat message list cannot represent. */
const FRAGMENT_RE = /^(alt|else|opt|loop|par|and|group|break|critical|end)\b/i
/** Pure layout/directive lines — skipped, but counted for the warnings. */
const DIRECTIVE_RE = /^(skinparam|autonumber|header|footer|caption|hide|show|box|activate|deactivate|destroy|newpage|page|scale|reference)\b/i
/** Dividers and spacers (`== Title ==`, `|||`, `...`). */
const DIVIDER_RE = /^(==|\|\|\||\.\.\.)/
/** A note or legend block start. */
const NOTE_RE = /^(hnote|rnote|note|legend)\b/i

interface BlockState {
  /** The name after `@startuml`, used as the title when there is no `title` line. */
  blockTitle: string
  title: string | null
  participants: ParsedSequenceDiagram['participants']
  messages: ParsedSequenceDiagram['messages']
  /** Alias or display name → participant index (exact match)… */
  aliasIndex: Map<string, number>
  /** …and the case-insensitive fallback for it. */
  lowerIndex: Map<string, number>
}

function newBlock(blockTitle: string): BlockState {
  return { blockTitle, title: null, participants: [], messages: [], aliasIndex: new Map(), lowerIndex: new Map() }
}

/** Declare a participant under its alias and/or display name (re-declaration updates in place). */
function declare(block: BlockState, name: string, alias: string | undefined, kind: SeqParticipantKind): void {
  const cleanName = name.trim()
  const cleanAlias = (alias ?? '').trim()
  const known = cleanAlias ? block.aliasIndex.get(cleanAlias) : undefined
  if (known !== undefined) {
    block.participants[known] = { name: cleanName, kind }
    return
  }
  const index = block.participants.length
  block.participants.push({ name: cleanName, kind })
  if (cleanAlias) block.aliasIndex.set(cleanAlias, index)
  if (cleanName && !block.aliasIndex.has(cleanName)) block.aliasIndex.set(cleanName, index)
  if (cleanName && !block.lowerIndex.has(cleanName.toLowerCase())) block.lowerIndex.set(cleanName.toLowerCase(), index)
}

/**
 * Resolve an arrow endpoint to a participant index — exact alias/name first,
 * then case-insensitive, then an implicit participant (PlantUML's own rule
 * for undeclared names). Returns -1 for an empty endpoint.
 */
function resolve(block: BlockState, token: string): number {
  const clean = token.trim().replace(/^"+|"+$/g, '')
  if (!clean) return -1
  const exact = block.aliasIndex.get(clean)
  if (exact !== undefined) return exact
  const lowered = block.lowerIndex.get(clean.toLowerCase())
  if (lowered !== undefined) return lowered
  const index = block.participants.length
  block.participants.push({ name: clean, kind: 'participant' })
  block.aliasIndex.set(clean, index)
  block.lowerIndex.set(clean.toLowerCase(), index)
  return index
}

/**
 * Parse the right-hand side of an arrow: the target token, optionally
 * followed by `: label` (the label may contain colons, arrows and unicode).
 * A quoted target (`"Order DB"`) may contain spaces.
 */
function splitTargetAndLabel(rest: string): { target: string; label: string } {
  const text = rest.trim()
  if (text.startsWith('"')) {
    const end = text.indexOf('"', 1)
    if (end > 0) {
      return { target: text.slice(1, end), label: text.slice(end + 1).trim().replace(/^:\s*/, '') }
    }
    return { target: text, label: '' }
  }
  const colon = text.indexOf(':')
  if (colon >= 0) return { target: text.slice(0, colon).trim(), label: text.slice(colon + 1).trim() }
  return { target: text.split(/\s+/)[0] ?? '', label: '' }
}

/**
 * Parse PlantUML sequence diagrams from free text: every `@startuml`…`@enduml`
 * block becomes one diagram. Text *without* markers is accepted as a single
 * block (a lenient paste); blocks without participants and messages are
 * dropped (they are not sequence diagrams we can represent).
 */
export function parseSequencePlantUml(text: string): SequenceParseResult {
  const diagrams: ParsedSequenceDiagram[] = []
  const warnings: string[] = []
  let fragmentLines = 0
  let noteLines = 0
  let directiveLines = 0
  const unrecognized: { no: number; text: string }[] = []

  let current: BlockState | null = null
  let sawMarker = false
  let inNote = false
  let inLegend = false

  const finishBlock = () => {
    if (!current) return
    if (current.participants.length > 0 || current.messages.length > 0) {
      diagrams.push({
        title: current.title ?? current.blockTitle,
        participants: current.participants,
        messages: current.messages,
      })
    }
    current = null
  }

  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    const lineNo = i + 1

    if (/^@startuml\b/i.test(line)) {
      finishBlock() // an unterminated previous block keeps what it has
      sawMarker = true
      current = newBlock(line.replace(/^@startuml/i, '').trim())
      continue
    }
    if (/^@enduml\b/i.test(line)) {
      finishBlock()
      continue
    }
    if (!current) {
      // No markers yet? Treat the whole text as one lenient block. With
      // markers, anything outside a block is ignored.
      if (!sawMarker && line !== '') current = newBlock('')
      else continue
    }

    if (line === '' || line.startsWith("'")) continue // blank line or comment

    // Inside a note/legend block: skip until its end.
    if (inNote || inLegend) {
      if (/^end\s+(note|legend)\b/i.test(line)) { inNote = false; inLegend = false }
      noteLines++
      continue
    }
    if (NOTE_RE.test(line)) {
      noteLines++
      // `note X : text` is one line; `note X` opens a block until `end note`.
      if (!line.includes(':')) {
        if (/^legend\b/i.test(line)) inLegend = true
        else inNote = true
      }
      continue
    }
    if (FRAGMENT_RE.test(line)) { fragmentLines++; continue }
    if (DIRECTIVE_RE.test(line) || line.startsWith('!')) { directiveLines++; continue }
    if (DIVIDER_RE.test(line)) { directiveLines++; continue }

    const titleMatch = line.match(/^title\s+(.*)$/i)
    if (titleMatch) {
      current.title = titleMatch[1].trim().replace(/^["']+|["']+$/g, '')
      continue
    }

    const decl = line.match(DECL_RE)
    if (decl) {
      const kind = decl[1].toLowerCase() as SeqParticipantKind
      const rest = decl[2].trim()
      const asMatch = rest.match(/^("([^"]+)"|(\S+))\s+as\s+(\S+)/)
      if (asMatch) {
        declare(current, asMatch[2] ?? asMatch[3], asMatch[4], kind)
      } else {
        const quoted = rest.match(/^"([^"]+)"/)
        declare(current, quoted ? quoted[1] : (rest.split(/\s+/)[0] ?? ''), undefined, kind)
      }
      continue
    }

    let hidden = false
    const arrowLine = line.replace(/-\[([^\]]*)\]/g, (_all, style: string) => {
      // Style markers (`-[#red]`, `-[hidden]`, …) are stripped before matching;
      // a hidden link anchors its lifelines but yields no message. (A label that
      // itself contains `-[…]` would lose that fragment — an accepted edge case.)
      if (/hidden/i.test(style)) hidden = true
      return ''
    })
    const arrow = arrowLine.match(ARROW_RE)
    if (arrow) {
      const body = arrow[2]
      const { target, label } = splitTargetAndLabel(arrow[3])
      const fromIndex = resolve(current, arrow[1])
      const toIndex = resolve(current, target)
      if (fromIndex < 0 || toIndex < 0) {
        unrecognized.push({ no: lineNo, text: line })
      } else {
        // Reversed arrows point at their *left* endpoint: `A <- B` is B → A.
        // `<->` (bidirectional) has no model equivalent and stays A → B.
        let from = fromIndex
        let to = toIndex
        if (body === '<-' || body === '<--') { from = toIndex; to = fromIndex }
        let kind: SeqMessageKind =
          body === '->>' || body === '-->>' ? 'async'
            : body === '->x' || body === '--x' ? 'lost'
              : body === '-->' || body === '<--' ? 'return'
                : 'sync'
        if (from === to) kind = 'self'
        if (!hidden) {
          current.messages.push({
            from: current.participants[from].name,
            to: current.participants[to].name,
            kind,
            label,
          })
        }
      }
      continue
    }

    unrecognized.push({ no: lineNo, text: line })
  }
  finishBlock()

  const plural = (n: number) => (n === 1 ? '' : 's')
  if (fragmentLines > 0) {
    warnings.push(`${fragmentLines} structural line${plural(fragmentLines)} (alt/loop/opt fragments, boxes) skipped — the editor stores a flat message list`)
  }
  if (noteLines > 0) {
    warnings.push(`${noteLines} note line${plural(noteLines)} skipped — notes have no representation in the editor yet`)
  }
  if (directiveLines > 0) {
    warnings.push(`${directiveLines} directive line${plural(directiveLines)} skipped (skinparam, autonumber, activations, …)`)
  }
  for (const entry of unrecognized.slice(0, 5)) {
    warnings.push(`Line ${entry.no} not understood: "${entry.text}"`)
  }
  if (unrecognized.length > 5) {
    warnings.push(`… and ${unrecognized.length - 5} further line${plural(unrecognized.length - 5)} not understood`)
  }

  return { diagrams, warnings }
}