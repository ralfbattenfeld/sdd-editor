import { describe, expect, it } from 'vitest'
import { sampleDocument } from './sample'
import { fromAsciiDoc, fromMarkdown, importDocument, toAsciiDoc, toMarkdown } from './serialization'
import { toSequencePlantUml, toUseCasePlantUml } from './exporters'
import { htmlToMarkdown, markdownToHtml } from './richtext'
import { isDocument, migrateDocument } from './migrate'
import type { DocumentModel, SequenceDiagram } from './types'

/** Positions are UI state — the importers re-lay the machine out, so ignore them. */
function withoutPositions(doc: DocumentModel): unknown {
  return JSON.parse(JSON.stringify(doc), (key, value) => (key === 'position' ? undefined : value))
}

/** Normalize HTML so the original and the round-tripped version compare equal. */
function normalizeHtml(html: string): string {
  return html.replace(/>\s+</g, '><').replace(/\s+/g, ' ').trim()
}

function comparable(doc: DocumentModel): DocumentModel {
  return { ...doc, intro: normalizeHtml(doc.intro) }
}

describe('Markdown export', () => {
  it('contains all seven chapters', () => {
    const md = toMarkdown(sampleDocument())
    expect(md).toContain('# Functional Specification: Order Lifecycle')
    expect(md).toContain('## 1. Introduction')
    expect(md).toContain('### Overview') // intro heading shifted under the chapter
    expect(md).toContain('## 2. Data Model')
    expect(md).toContain('Model: Order lifecycle (data)')
    expect(md).toContain('```dbml')
    expect(md).toContain('Table customer {')
    expect(md).toContain('Ref: order.customer_id > customer.id')
    expect(md).toContain('## 3. Use Cases')
    expect(md).toContain('### UC-01 · Place order')
    expect(md).toContain('**Main flow:**')
    expect(md).toContain('**Extensions:**')
    expect(md).toContain('**Business rules exercised:** BR-01')
    expect(md).toContain('## 4. Sequence Diagrams')
    expect(md).toContain('### Place order — main flow')
    expect(md).toContain('| Customer | actor |')
    expect(md).toContain('| 1 | Customer | Webshop | sync | Checkout cart |')
    expect(md).toContain('## 5. State Machine')
    expect(md).toContain('Entity: Order lifecycle')
    expect(md).toContain('```plantuml')
    expect(md).toContain('@startuml')
    expect(md).toContain('| T-01 | [*] | Order placed | stock available | Reserve stock | Created | UC-01 | TC-01 |')
    expect(md).toContain('## 6. Functional Rules')
    expect(md).toContain('| BR-01 | An order is only created if all items are in stock. |')
    expect(md).toContain('## 7. Petri Model')
    expect(md).toContain('Net: Order lifecycle (petri)')
    expect(md).toContain('| Place | Initial tokens | Final | Description |')
    expect(md).toContain('| # | Transition | Input places | Output places | Use case | Test ref |')
  })
})

describe('Markdown round-trip', () => {
  it('imports the exported file back — deep equal except positions', () => {
    const doc = sampleDocument()
    const imported = fromMarkdown(toMarkdown(doc))
    expect(imported).not.toBeNull()
    expect(withoutPositions(comparable(imported!))).toEqual(withoutPositions(comparable(doc)))
  })

  it('keeps extension rows whose first cell is empty and that contain a hyphen', () => {
    // The separator-row check used to match data rows by prefix (`^\|?[\s:-]+\|`)
    // and then look for *any* hyphen in the line — an extension with an empty
    // Step cell and a "BR-01" or "@TODO -" in its behaviour was silently dropped.
    const doc = sampleDocument()
    doc.useCases[0].extensions.push({
      id: 'uc-01-x3',
      step: '',
      condition: 'Failure flow',
      behavior: '@TODO - invalid trade (BR-01), see OP-21.',
      backTo: '— (end)',
    })
    const md = toMarkdown(doc)
    expect(md).toContain('|  | Failure flow | @TODO - invalid trade (BR-01), see OP-21. | — (end) |')
    const imported = fromMarkdown(md)
    expect(imported).not.toBeNull()
    expect(imported!.useCases[0].extensions).toHaveLength(3)
    expect(imported!.useCases[0].extensions[2]).toMatchObject({
      step: '', condition: 'Failure flow', behavior: '@TODO - invalid trade (BR-01), see OP-21.',
    })
  })

  it('round-trips the sequence diagram’s use-case link', () => {
    const doc = sampleDocument()
    const md = toMarkdown(doc)
    expect(md).toContain('**Use case:** UC-01')
    expect(md).toContain('**Use case:** UC-02')
    const imported = fromMarkdown(md)
    expect(imported?.diagrams.map(d => d.useCase)).toEqual(['UC-01', 'UC-02'])
  })

  it('imports older exports without a use-case link (field defaults to empty)', () => {
    const doc = sampleDocument()
    doc.diagrams.forEach(d => { d.useCase = '' })
    const md = toMarkdown(doc)
    expect(md).not.toContain('**Use case:**')
    const imported = fromMarkdown(md)
    expect(imported?.diagrams.every(d => d.useCase === '')).toBe(true)
  })

  it('rejects documents that are not ours', () => {
    expect(fromMarkdown('# Just a note\n\nHello.')).toBeNull()
    expect(fromMarkdown('')).toBeNull()
  })
})

describe('AsciiDoc export', () => {
  it('contains all seven chapters', () => {
    const adoc = toAsciiDoc(sampleDocument())
    expect(adoc).toContain('= Functional Specification: Order Lifecycle')
    expect(adoc).toContain('== 1. Introduction')
    expect(adoc).toContain('=== Overview')
    expect(adoc).toContain('== 2. Data Model')
    expect(adoc).toContain('Model: Order lifecycle (data)')
    expect(adoc).toContain('[dbml]')
    expect(adoc).toContain('== 3. Use Cases')
    expect(adoc).toContain('=== UC-01 · Place order')
    expect(adoc).toContain('|===')
    expect(adoc).toContain('[plantuml, state-machine, svg]')
    expect(adoc).toContain('== 4. Sequence Diagrams')
    expect(adoc).toContain('=== Place order — main flow')
    expect(adoc).toContain('[plantuml, seq-diagram-1, svg]')
    expect(adoc).toContain('== 5. State Machine')
    expect(adoc).toContain('== 6. Functional Rules')
    expect(adoc).toContain('== 7. Petri Model')
  })

  it('imports the exported file back — deep equal except positions', () => {
    const doc = sampleDocument()
    const imported = fromAsciiDoc(toAsciiDoc(doc))
    expect(imported).not.toBeNull()
    expect(withoutPositions(comparable(imported!))).toEqual(withoutPositions(comparable(doc)))
  })

  it('keeps transitions whose Test ref column is empty', () => {
    // The transition table was recognised by the column count of its first
    // *data* row — but a row whose last cell is empty loses that cell in the
    // split, so an empty Test ref column dropped the table to 7 cells and the
    // importer fell back to the PlantUML block (which adds the final states'
    // implicit exits as phantom transitions). The header row is the reliable
    // column count.
    const doc = sampleDocument()
    for (const t of doc.machine.transitions) t.testRef = ''
    const imported = fromAsciiDoc(toAsciiDoc(doc))
    expect(imported).not.toBeNull()
    expect(imported!.machine.transitions).toHaveLength(doc.machine.transitions.length)
    expect(imported!.machine.transitions.every(t => t.testRef === '')).toBe(true)
  })

  it('round-trips the sequence diagram’s use-case link', () => {
    const adoc = toAsciiDoc(sampleDocument())
    expect(adoc).toContain('*Use case:* UC-01')
    const imported = fromAsciiDoc(adoc)
    expect(imported?.diagrams.map(d => d.useCase)).toEqual(['UC-01', 'UC-02'])
  })
})

describe('importDocument format detection', () => {
  it('loads JSON by extension', () => {
    const doc = sampleDocument()
    const loaded = importDocument(JSON.stringify(doc), 'doc.json')
    expect(loaded).not.toBeNull()
    expect(loaded!.title).toBe(doc.title)
  })

  it('loads markdown by extension and by content', () => {
    const md = toMarkdown(sampleDocument())
    expect(importDocument(md, 'doc.md')?.title).toBe('Functional Specification: Order Lifecycle')
    expect(importDocument(md)?.useCases).toHaveLength(3) // no filename — sniffing
  })

  it('loads asciidoc by extension and by content', () => {
    const adoc = toAsciiDoc(sampleDocument())
    expect(importDocument(adoc, 'doc.adoc')?.title).toBe('Functional Specification: Order Lifecycle')
    const sniffed = importDocument(adoc)
    expect(sniffed).not.toBeNull()
    expect(sniffed!.machine.transitions).toHaveLength(7)
  })

  it('returns null for unrelated content', () => {
    expect(importDocument('hello world', 'notes.txt')).toBeNull()
    expect(importDocument('{ broken json', 'doc.json')).toBeNull()
  })
})

describe('richtext converters', () => {
  it('converts the subset both ways', () => {
    const html = '<h2>Title</h2><p>Some <strong>bold</strong> and <em>italic</em> text.</p><ul><li>one</li><li>two</li></ul>'
    const md = htmlToMarkdown(html)
    expect(md).toBe('## Title\n\nSome **bold** and *italic* text.\n\n- one\n- two')
    expect(markdownToHtml(md)).toBe(html.replace(/\s+/g, ' ').replace(/>\s+</g, '><'))
  })

  it('shifts heading levels for the whole-document export', () => {
    expect(htmlToMarkdown('<h2>Scope</h2>', 1)).toBe('### Scope')
    expect(markdownToHtml('### Scope', -1)).toBe('<h2>Scope</h2>')
  })
})

describe('use case diagram (PlantUML)', () => {
  it('renders de-duplicated actors, one ellipse per use case, and links', () => {
    const puml = toUseCasePlantUml(sampleDocument())
    expect(puml).toContain('@startuml')
    expect(puml).toContain('@enduml')
    // actors collected from primary + secondary, de-duplicated, first-seen order
    expect(puml).toContain('actor "Customer" as A1')
    expect(puml).toContain('actor "Payment Service" as A2')
    expect(puml).toContain('actor "Support clerk" as A3')
    expect(puml).toContain('actor "Warehouse clerk" as A4')
    // one ellipse per use case, labelled with ref + title
    expect(puml).toContain('usecase "UC-01 Place order" as U1')
    expect(puml).toContain('usecase "UC-03 Ship order" as U3')
    // system boundary uses the entity name
    expect(puml).toContain('rectangle "Order lifecycle"')
    // primary-actor link (Customer = A1 → UC-01 = U1)
    expect(puml).toMatch(/^A1 --> U1$/m)
  })

  it('handles an empty use case list gracefully', () => {
    const doc = sampleDocument()
    doc.useCases = []
    expect(toUseCasePlantUml(doc)).toContain('No use cases defined yet.')
  })

  it('is embedded in both exports but ignored on import (round-trip stays stable)', () => {
    const doc = sampleDocument()
    // PlantUML blocks: use case diagram (ch.3) + one per sequence diagram
    // (ch.4) + state machine (ch.5). The sample carries two sequence diagrams.
    const md = toMarkdown(doc)
    expect(md.split('```plantuml').length - 1).toBe(2 + doc.diagrams.length)
    // …and in the asciidoc export as plantuml listings
    const adoc = toAsciiDoc(doc)
    expect(adoc.split('[plantuml,').length - 1).toBe(2 + doc.diagrams.length)
    // the derived diagrams must not disturb the deep-equal round-trips
    expect(fromMarkdown(md)).not.toBeNull()
    expect(fromAsciiDoc(adoc)).not.toBeNull()
  })
})

describe('sequence diagrams (chapter 4)', () => {
  it('generates PlantUML with typed lifelines and one arrow per message kind', () => {
    const doc = sampleDocument()
    const diagram = doc.diagrams[0]
    const puml = toSequencePlantUml(diagram)
    expect(puml).toContain('@startuml')
    expect(puml).toContain('title Place order — main flow')
    expect(puml).toContain('@enduml')
    // typed lifelines, in declaration order
    expect(puml).toContain('actor "Customer" as P1')
    expect(puml).toContain('boundary "Webshop" as P2')
    expect(puml).toContain('participant "Payment Service" as P3')
    expect(puml).toContain('database "Orders DB" as P4')
    // sync + return arrows
    expect(puml).toContain('P1 -> P2 : Checkout cart')
    expect(puml).toContain('P3 --> P2 : Payment confirmed')
  })

  it('maps every message kind to its arrow and renders self-calls as A -> A', () => {
    const diagram: SequenceDiagram = {
      id: 'seq-x',
      title: 'Kinds',
      useCase: '',
      participants: [
        { id: 'a', name: 'A', kind: 'actor' },
        { id: 'b', name: 'B', kind: 'participant' },
      ],
      messages: [
        { id: 'm1', from: 'a', to: 'b', kind: 'sync', label: 'sync' },
        { id: 'm2', from: 'b', to: 'a', kind: 'return', label: 'return' },
        { id: 'm3', from: 'a', to: 'b', kind: 'async', label: 'async' },
        { id: 'm4', from: 'a', to: 'b', kind: 'lost', label: 'lost' },
        { id: 'm5', from: 'a', to: 'b', kind: 'self', label: 'self' },
      ],
      fragments: [],
    }
    const puml = toSequencePlantUml(diagram)
    expect(puml).toContain('P1 -> P2 : sync')
    expect(puml).toContain('P2 --> P1 : return')
    expect(puml).toContain('P1 ->> P2 : async')
    expect(puml).toContain('P1 ->x P2 : lost')
    // a self call always targets its own lifeline, whatever `to` holds
    expect(puml).toContain('P1 -> P1 : self')
  })

  it('round-trips through Markdown and AsciiDoc with stable ids', () => {
    const doc = sampleDocument()
    for (const imported of [fromMarkdown(toMarkdown(doc)), fromAsciiDoc(toAsciiDoc(doc))]) {
      expect(imported).not.toBeNull()
      expect(imported!.diagrams).toHaveLength(2)
      const first = imported!.diagrams[0]
      expect(first.id).toBe('seq-01')
      expect(first.title).toBe('Place order — main flow')
      expect(first.participants.map(p => p.id)).toEqual(['seq-01-p1', 'seq-01-p2', 'seq-01-p3', 'seq-01-p4'])
      expect(first.participants.map(p => p.kind)).toEqual(['actor', 'boundary', 'participant', 'database'])
      expect(first.messages).toHaveLength(6)
      expect(first.messages.map(m => m.id)).toEqual(['seq-01-m1', 'seq-01-m2', 'seq-01-m3', 'seq-01-m4', 'seq-01-m5', 'seq-01-m6'])
      expect(first.messages.map(m => m.kind)).toEqual(['sync', 'sync', 'sync', 'return', 'sync', 'return'])
      // From/To resolve back to the participant ids of this diagram
      expect(first.messages[0].from).toBe('seq-01-p1')
      expect(first.messages[0].to).toBe('seq-01-p2')
      expect(first.messages[3].label).toBe('Payment confirmed')
    }
  })

  it('imports a hand-written PlantUML-only block (no tables) via the fallback parser', () => {
    const md = [
      '# Hand written',
      '',
      '## 5. State Machine',
      '',
      '```plantuml',
      '@startuml Test',
      'state A',
      '@enduml',
      '```',
      '',
      '## 4. Sequence Diagrams',
      '',
      '### Manual interaction',
      '',
      '```plantuml',
      '@startuml',
      'actor "User" as U',
      'participant "Svc" as S',
      'database "DB" as D',
      'U -> S : request',
      'S -> D : query',
      'D --> S : rows',
      'S --> U : response',
      'U ->> S : async ping',
      'S ->x U : lost reply',
      'U -> U : think',
      '@enduml',
      '```',
      '',
    ].join('\n')
    const doc = fromMarkdown(md)
    expect(doc).not.toBeNull()
    expect(doc!.diagrams).toHaveLength(1)
    const diagram = doc!.diagrams[0]
    expect(diagram.title).toBe('Manual interaction')
    expect(diagram.participants.map(p => [p.name, p.kind])).toEqual([
      ['User', 'actor'], ['Svc', 'participant'], ['DB', 'database'],
    ])
    expect(diagram.messages.map(m => [m.from, m.to, m.kind, m.label])).toEqual([
      [diagram.participants[0].id, diagram.participants[1].id, 'sync', 'request'],
      [diagram.participants[1].id, diagram.participants[2].id, 'sync', 'query'],
      [diagram.participants[2].id, diagram.participants[1].id, 'return', 'rows'],
      [diagram.participants[1].id, diagram.participants[0].id, 'return', 'response'],
      [diagram.participants[0].id, diagram.participants[1].id, 'async', 'async ping'],
      // `S ->x U` — the lost message goes *from* the service *to* the user
      [diagram.participants[1].id, diagram.participants[0].id, 'lost', 'lost reply'],
      [diagram.participants[0].id, diagram.participants[0].id, 'self', 'think'],
    ])
  })

  it('migrates a v2 document (no diagrams) to an empty chapter 4', () => {
    const v2: Record<string, unknown> = { ...sampleDocument() }
    delete v2.diagrams
    const migrated = migrateDocument(v2)
    expect(migrated).not.toBeNull()
    expect(migrated!.diagrams).toEqual([])
    expect(isDocument(migrated)).toBe(true)
  })
})

describe('use case relations and sequence fragments', () => {
  /** The sample with relations on UC-01/UC-02 and fragments on the first diagram. */
  function withRelationsAndFragments(): DocumentModel {
    const d = sampleDocument()
    d.useCases[0].includes = ['UC-02']
    d.useCases[1].extends = 'UC-01'
    const diagram = d.diagrams[0]
    diagram.fragments = [
      { id: 'seq-01-frag1', kind: 'alt', conditions: ['Payment ok', 'Payment declined'] },
      { id: 'seq-01-frag2', kind: 'loop', conditions: ['retry'] },
    ]
    diagram.messages[2].fragment = 'seq-01-frag1'
    diagram.messages[2].branch = 0
    diagram.messages[3].fragment = 'seq-01-frag1'
    diagram.messages[3].branch = 1
    diagram.messages[4].fragment = 'seq-01-frag2'
    return d
  }

  it('renders «include»/«extend» as dashed dependency arrows', () => {
    const puml = toUseCasePlantUml(withRelationsAndFragments())
    expect(puml).toContain('U1 ..> U2 : «include»')
    expect(puml).toContain('U2 ..> U1 : «extend»')
  })

  it('skips unknown and self relation refs in the use case diagram', () => {
    const d = sampleDocument()
    d.useCases[0].includes = ['UC-99']
    d.useCases[0].extends = 'UC-01'
    const puml = toUseCasePlantUml(d)
    expect(puml).not.toContain('«include»')
    expect(puml).not.toContain('«extend»')
  })

  it('renders fragments as PlantUML frames around their messages', () => {
    const puml = toSequencePlantUml(withRelationsAndFragments().diagrams[0])
    expect(puml).toContain('alt [Payment ok]')
    expect(puml).toContain('else [Payment declined]')
    expect(puml).toContain('loop retry')
    expect(puml.match(/^end$/gm)).toHaveLength(2)
    // the alt's messages sit indented under their branch headers …
    expect(puml).toContain('  P2 -> P3 : Request payment')
    expect(puml).toContain('  P3 --> P2 : Payment confirmed')
    // … while messages outside any fragment stay unindented
    expect(puml).toContain('P1 -> P2 : Checkout cart')
  })

  it('round-trips relations and fragments through Markdown and AsciiDoc', () => {
    const d = withRelationsAndFragments()
    for (const imported of [fromMarkdown(toMarkdown(d)), fromAsciiDoc(toAsciiDoc(d))]) {
      expect(imported).not.toBeNull()
      expect(imported!.useCases[0].includes).toEqual(['UC-02'])
      expect(imported!.useCases[1].extends).toBe('UC-01')
      const diagram = imported!.diagrams[0]
      expect(diagram.fragments).toEqual([
        { id: 'seq-01-frag1', kind: 'alt', conditions: ['Payment ok', 'Payment declined'] },
        { id: 'seq-01-frag2', kind: 'loop', conditions: ['retry'] },
      ])
      expect(diagram.messages[2]).toMatchObject({ fragment: 'seq-01-frag1', branch: 0 })
      expect(diagram.messages[3]).toMatchObject({ fragment: 'seq-01-frag1', branch: 1 })
      expect(diagram.messages[4]).toMatchObject({ fragment: 'seq-01-frag2' })
      // the loop message carries no branch — and the ungrouped ones stay clean
      expect(diagram.messages[4].branch).toBeUndefined()
      expect(diagram.messages[0].fragment).toBeUndefined()
      // the whole document survives except positions
      expect(withoutPositions(comparable(imported!))).toEqual(withoutPositions(comparable(d)))
    }
  })

  it('exports relation and fragment lines only when they are used', () => {
    const md = toMarkdown(sampleDocument()) // no relations, no fragments
    expect(md).not.toContain('**Includes:**')
    expect(md).not.toContain('**Extends:**')
    expect(md).not.toContain('| # | Kind | Condition |')
    expect(md).not.toContain('| Fragment |')
  })

  it('fills the new fields for documents predating them', () => {
    const old = structuredClone(sampleDocument()) as unknown as Record<string, unknown>
    for (const uc of old.useCases as Record<string, unknown>[]) {
      delete uc.includes
      delete uc.extends
    }
    for (const diagram of old.diagrams as Record<string, unknown>[]) delete diagram.fragments
    const migrated = migrateDocument(old)
    expect(migrated).not.toBeNull()
    expect(migrated!.useCases.every(uc => uc.includes.length === 0 && uc.extends === '')).toBe(true)
    expect(migrated!.diagrams.every(diagram => diagram.fragments.length === 0)).toBe(true)
  })
})

describe('petri model (chapter 7)', () => {
  it('exports places with their initial marking and transitions with named arcs', () => {
    const doc = sampleDocument()
    const md = toMarkdown(doc)
    // the initial state's place carries the single token
    expect(md).toMatch(/\| Created \| 1 \| no \|/)
    // arcs travel as place *names* — the first machine transition after the
    // entry one: Payment confirmed, Created → Paid
    expect(md).toMatch(/\| PT-01 \| Payment confirmed \| Created \| Paid \| UC-01 \| TC-02 \|/)
    const adoc = toAsciiDoc(doc)
    expect(adoc).toContain('Net: Order lifecycle (petri)')
    expect(adoc).toContain('|Created |1 |no |')
  })

  it('round-trips the net through both formats (deep equal is covered above)', () => {
    const doc = sampleDocument()
    for (const imported of [fromMarkdown(toMarkdown(doc)), fromAsciiDoc(toAsciiDoc(doc))]) {
      expect(imported).not.toBeNull()
      expect(imported!.petri.name).toBe(doc.petri.name)
      expect(imported!.petri.places.map(p => [p.id, p.name, p.tokens, p.final]))
        .toEqual(doc.petri.places.map(p => [p.id, p.name, p.tokens, p.final]))
      expect(imported!.petri.transitions.map(t => [t.id, t.name, t.input, t.output, t.useCase, t.testRef]))
        .toEqual(doc.petri.transitions.map(t => [t.id, t.name, t.input, t.output, t.useCase, t.testRef]))
    }
  })

  it('derives a net from the machine for files predating chapter 7', () => {
    const doc = sampleDocument()
    // strip the chapter-7 section from the export — an older file looks like this
    const md = toMarkdown(doc).replace(/\n## 7\. Petri Model[\s\S]*$/, '')
    expect(md).not.toContain('Petri Model')
    const imported = fromMarkdown(md)
    expect(imported).not.toBeNull()
    // one place per state, the initial state marked
    expect(imported!.petri.places.map(p => p.name)).toEqual(doc.machine.states.map(s => s.name))
    expect(imported!.petri.places.filter(p => p.tokens === 1)).toHaveLength(1)
    // one transition per non-entry machine transition, arcs resolved by name
    const expected = doc.machine.transitions.filter(t => t.source !== '__start__')
    expect(imported!.petri.transitions).toHaveLength(expected.length)
    expect(imported!.petri.transitions.map(t => t.name)).toEqual(expected.map(t => t.trigger))
    const placeName = (id: string) => imported!.petri.places.find(p => p.id === id)?.name
    const sourceName = doc.machine.states.find(s => s.id === expected[0].source)?.name
    expect(imported!.petri.transitions[0].input.map(placeName)).toEqual([sourceName])
  })

  it('resolves arc names to places and creates unknown ones on demand', () => {
    const md = [
      '# Hand written',
      '',
      '## 5. State Machine',
      '',
      '```plantuml',
      '@startuml T',
      'state A',
      '@enduml',
      '```',
      '',
      '## 7. Petri Model',
      '',
      'Net: Manual net',
      '',
      '| Place | Initial tokens | Final | Description |',
      '|-------|----------------|-------|-------------|',
      '| Ready | 2 | no | two tokens |',
      '| Done | 0 | yes | end |',
      '',
      '| # | Transition | Input places | Output places | Use case | Test ref |',
      '|---|------------|--------------|---------------|----------|----------|',
      '| PT-01 | Go | Ready | Done | UC-09 | TC-09 |',
      '| PT-02 | Both | Ready, Missing | Ready |  |  |',
      '',
    ].join('\n')
    const doc = fromMarkdown(md)
    expect(doc).not.toBeNull()
    expect(doc!.petri.name).toBe('Manual net')
    expect(doc!.petri.places.map(p => [p.id, p.name, p.tokens, p.final]))
      .toEqual([
        ['pl-01', 'Ready', 2, false],
        ['pl-02', 'Done', 0, true],
        ['pl-03', 'Missing', 0, false], // created by the arc column of PT-02
      ])
    expect(doc!.petri.transitions[0]).toMatchObject({
      id: 'pt-01', name: 'Go', useCase: 'UC-09', testRef: 'TC-09',
    })
    // 'Missing' does not exist yet — the arc column creates it as pl-03
    const created = doc!.petri.places.find(p => p.name === 'Missing')
    expect(created?.id).toBe('pl-03')
    expect(doc!.petri.transitions[1].input).toEqual(['pl-01', 'pl-03'])
  })

  it('migrates a stored document without a petri model (derived from the machine)', () => {
    const raw: Record<string, unknown> = { ...sampleDocument() }
    delete raw.petri
    const migrated = migrateDocument(raw)
    expect(migrated).not.toBeNull()
    expect(migrated!.petri.places).toHaveLength(sampleDocument().machine.states.length)
    expect(migrated!.petri.places.filter(p => p.tokens === 1)).toHaveLength(1)
  })
})
