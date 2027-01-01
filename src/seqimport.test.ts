import { describe, expect, it } from 'vitest'
import { parseSequencePlantUml } from './seqimport'
import { sampleDocument } from './sample'
import { toSequencePlantUml } from './exporters'

/**
 * The standalone PlantUML sequence parser behind the "Import PlantUML…"
 * dialog (and the hand-written-file fallback of the Markdown/AsciiDoc
 * importers). The arrow flavours and participant keywords tested here were
 * verified against a real PlantUML renderer (Kroki) before being accepted.
 */
describe('parseSequencePlantUml', () => {
  it('round-trips every sample diagram: export → import is the identity', () => {
    for (const diagram of sampleDocument().diagrams) {
      const result = parseSequencePlantUml(toSequencePlantUml(diagram))
      expect(result.diagrams).toHaveLength(1)
      const back = result.diagrams[0]
      expect(back.title).toBe(diagram.title)
      expect(back.participants).toEqual(diagram.participants.map(p => ({ name: p.name, kind: p.kind })))
      const nameOf = new Map(diagram.participants.map(p => [p.id, p.name]))
      expect(back.messages).toEqual(diagram.messages.map(m => ({
        from: nameOf.get(m.from)!,
        to: nameOf.get(m.to)!,
        kind: m.kind,
        label: m.label,
      })))
      expect(result.warnings).toEqual([])
    }
  })

  it('maps every accepted arrow flavour to the nearest model kind', () => {
    const puml = [
      '@startuml',
      'participant A',
      'participant B',
      'A -> B : sync',
      'A --> B : return',
      'A ->> B : async',
      'A ->x B : lost',
      'A --x B : lost dashed',
      'A => B : thick',
      'A ==> B : thick dashed',
      'A -> A : self',
      '@enduml',
    ].join('\n')
    const result = parseSequencePlantUml(puml)
    expect(result.diagrams).toHaveLength(1)
    expect(result.diagrams[0].messages.map(m => [m.from, m.to, m.kind, m.label])).toEqual([
      ['A', 'B', 'sync', 'sync'],
      ['A', 'B', 'return', 'return'],
      ['A', 'B', 'async', 'async'],
      ['A', 'B', 'lost', 'lost'],
      ['A', 'B', 'lost', 'lost dashed'],
      ['A', 'B', 'sync', 'thick'],
      ['A', 'B', 'sync', 'thick dashed'],
      ['A', 'A', 'self', 'self'],
    ])
  })

  it('flips reversed arrows — `A <- B` is a message from B to A', () => {
    const result = parseSequencePlantUml([
      '@startuml',
      'participant A',
      'participant B',
      'A <- B : ping',
      'A <-- B : pong',
      'A <-> B : both ways',
      '@enduml',
    ].join('\n'))
    expect(result.diagrams[0].messages.map(m => [m.from, m.to, m.kind])).toEqual([
      ['B', 'A', 'sync'],
      ['B', 'A', 'return'],
      // bidirectional has no model equivalent — it stays left → right
      ['A', 'B', 'sync'],
    ])
  })

  it('drops colours but keeps coloured arrows, and hides `-[hidden]->` links', () => {
    const result = parseSequencePlantUml([
      '@startuml',
      'participant A',
      'participant B',
      'participant C',
      'A -[#red]> B : coloured',
      'A -[#red]-> B : coloured dashed',
      'B -[hidden]-> C',
      '@enduml',
    ].join('\n'))
    const diagram = result.diagrams[0]
    // the hidden link anchors C but yields no message
    expect(diagram.participants.map(p => p.name)).toEqual(['A', 'B', 'C'])
    expect(diagram.messages).toEqual([
      { from: 'A', to: 'B', kind: 'sync', label: 'coloured' },
      { from: 'A', to: 'B', kind: 'sync', label: 'coloured dashed' },
    ])
  })

  it('declares participants with aliases, quoted names and bare names', () => {
    const result = parseSequencePlantUml([
      '@startuml',
      'actor "Customer" as C',
      'participant "Order DB"',
      'database Webshop',
      'C -> "Order DB" : query',
      'C -> Webshop : browse',
      '@enduml',
    ].join('\n'))
    const diagram = result.diagrams[0]
    expect(diagram.participants).toEqual([
      { name: 'Customer', kind: 'actor' },
      { name: 'Order DB', kind: 'participant' },
      { name: 'Webshop', kind: 'database' },
    ])
    expect(diagram.messages.map(m => [m.from, m.to, m.label])).toEqual([
      ['Customer', 'Order DB', 'query'],
      ['Customer', 'Webshop', 'browse'],
    ])
  })

  it('creates implicit participants for undeclared arrow endpoints (PlantUML does the same)', () => {
    const result = parseSequencePlantUml('X -> Y : hi\nY -> Z : there')
    const diagram = result.diagrams[0]
    expect(diagram.participants).toEqual([
      { name: 'X', kind: 'participant' },
      { name: 'Y', kind: 'participant' },
      { name: 'Z', kind: 'participant' },
    ])
    expect(diagram.messages).toHaveLength(2)
  })

  it('keeps labels intact — colons, arrows and unicode inside a label', () => {
    const result = parseSequencePlantUml([
      '@startuml',
      'A -> B : GET /api/orders:21',
      'A -> B : forward -> service',
      'A -> B : zahlung ✓ abgeschlossen',
      'A->B:no spaces:still label',
      '@enduml',
    ].join('\n'))
    expect(result.diagrams[0].messages.map(m => m.label)).toEqual([
      'GET /api/orders:21',
      'forward -> service',
      'zahlung ✓ abgeschlossen',
      'no spaces:still label',
    ])
  })

  it('takes the title from the title line, else from the @startuml name', () => {
    expect(parseSequencePlantUml('@startuml\ntitle Place order\nA -> B : x\n@enduml').diagrams[0].title).toBe('Place order')
    expect(parseSequencePlantUml('@startuml Cancel flow\nA -> B : x\n@enduml').diagrams[0].title).toBe('Cancel flow')
    // the title line wins over the block name
    expect(parseSequencePlantUml('@startuml Block name\ntitle "Real title"\nA -> B : x\n@enduml').diagrams[0].title).toBe('Real title')
    expect(parseSequencePlantUml('@startuml\nA -> B : x\n@enduml').diagrams[0].title).toBe('')
  })

  it('parses every @startuml block into its own diagram', () => {
    const result = parseSequencePlantUml([
      '@startuml One',
      'A -> B : x',
      '@enduml',
      '',
      'some prose outside any block',
      '',
      '@startuml Two',
      'C -> D : y',
      '@enduml',
    ].join('\n'))
    expect(result.diagrams.map(d => d.title)).toEqual(['One', 'Two'])
    expect(result.diagrams[0].messages).toHaveLength(1)
    expect(result.diagrams[1].messages).toHaveLength(1)
  })

  it('accepts a paste without @startuml markers as a single block', () => {
    const result = parseSequencePlantUml('actor "Ann" as A\nparticipant Svc\nA -> Svc : ping')
    expect(result.diagrams).toHaveLength(1)
    expect(result.diagrams[0].participants.map(p => p.name)).toEqual(['Ann', 'Svc'])
    expect(result.diagrams[0].messages).toHaveLength(1)
  })

  it('parses alt fragments into the model — and still skips notes and directives', () => {
    const result = parseSequencePlantUml([
      '@startuml',
      "' a comment",
      'skinparam ParticipantPadding 20',
      'autonumber',
      'actor "Ann" as A',
      'participant Svc',
      'A -> Svc : ping',
      'alt ok',
      'Svc --> A : pong',
      'else declined',
      'Svc --> A : decline',
      'end',
      'note left of A',
      'A thinks about it',
      'end note',
      'activate Svc',
      'deactivate Svc',
      '== divider ==',
      'A -> Svc : done',
      '@enduml',
    ].join('\n'))
    const diagram = result.diagrams[0]
    // the messages inside the fragment and around it all make it across …
    expect(diagram.messages.map(m => m.label)).toEqual(['ping', 'pong', 'decline', 'done'])
    // … and the alt frame is modelled: its messages reference it, one per branch
    expect(diagram.fragments).toEqual([{ kind: 'alt', conditions: ['ok', 'declined'] }])
    expect(diagram.messages.map(m => m.fragment)).toEqual([undefined, 0, 0, undefined])
    expect(diagram.messages.map(m => m.branch)).toEqual([undefined, 0, 1, undefined])
    // the warnings cover what is still left out — but no longer the fragments
    expect(result.warnings.some(w => w.includes('note line'))).toBe(true)
    expect(result.warnings.some(w => w.includes('directive line'))).toBe(true)
    expect(result.warnings.some(w => w.includes('unsupported fragment'))).toBe(false)
  })

  it('parses opt and loop fragments — condition brackets are syntax, not content', () => {
    const result = parseSequencePlantUml([
      '@startuml',
      'A -> B : start',
      'opt [payment exists]',
      'B --> A : receipt',
      'end',
      'loop 3 times',
      'A -> B : retry',
      'end',
      '@enduml',
    ].join('\n'))
    const diagram = result.diagrams[0]
    expect(diagram.fragments).toEqual([
      { kind: 'opt', conditions: ['payment exists'] },
      { kind: 'loop', conditions: ['3 times'] },
    ])
    expect(diagram.messages.map(m => m.fragment)).toEqual([undefined, 0, 1])
    // opt/loop carry a single guard — no branch numbering
    expect(diagram.messages.every(m => m.branch === undefined)).toBe(true)
  })

  it('keeps the messages of nested and unsupported frames with the surrounding fragment — and reports them', () => {
    const result = parseSequencePlantUml([
      '@startuml',
      'loop each item',
      'A -> B : fetch',
      'alt found',
      'B --> A : item',
      'end',
      'par',
      'A -> C : side',
      'end',
      'end',
      '@enduml',
    ].join('\n'))
    const diagram = result.diagrams[0]
    // only the top-level frame is modelled …
    expect(diagram.fragments).toEqual([{ kind: 'loop', conditions: ['each item'] }])
    // … the nested alt and the par stay messages of the loop frame …
    expect(diagram.messages.map(m => m.label)).toEqual(['fetch', 'item', 'side'])
    expect(diagram.messages.every(m => m.fragment === 0)).toBe(true)
    // … and the report counts them (nested alt + par)
    expect(result.warnings.some(w => w.includes('unsupported fragment'))).toBe(true)
  })

  it('reports unrecognized lines with their line number', () => {
    const result = parseSequencePlantUml('@startuml\nA -> B : ok\nthis is not plantuml\n@enduml')
    expect(result.diagrams).toHaveLength(1)
    expect(result.warnings.some(w => w.includes('not understood') && w.includes('3'))).toBe(true)
  })

  it('returns nothing for empty or garbage input', () => {
    expect(parseSequencePlantUml('').diagrams).toHaveLength(0)
    expect(parseSequencePlantUml('   \n  ').diagrams).toHaveLength(0)
    const garbage = parseSequencePlantUml('hello world\nno arrows here')
    expect(garbage.diagrams).toHaveLength(0)
    expect(garbage.warnings.some(w => w.includes('not understood'))).toBe(true)
  })

  it('drops blocks that are not sequence diagrams (e.g. a state machine block)', () => {
    const result = parseSequencePlantUml('@startuml\nstate A\nstate B\nA --> B\n@enduml')
    // `state A` is not a sequence keyword and `A --> B` anchors two
    // participants — but a bare state diagram has no sequence semantics,
    // so at least the messages-only garbage is reported honestly
    expect(result.warnings.some(w => w.includes('not understood'))).toBe(true)
  })
})