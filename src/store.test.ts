import { beforeEach, describe, expect, it } from 'vitest'
import { dataModelEnumGridPos, useSdd } from './store'
import { migrateDocument } from './migrate'
import type { DataModelEntity, DataModelRelationship } from './types'

/** The store's entity grid slot — pinned here so tests state positions explicitly. */
const gridSlot = (i: number) => ({ x: 60 + (i % 3) * 380, y: 60 + Math.floor(i / 3) * 320 })

const ent = (id: string): DataModelEntity =>
  ({ id, name: id, note: '', attributes: [], position: { x: 0, y: 0 } })

const rel = (id: string, from: string, to: string): DataModelRelationship => ({
  id, fromEntity: from, fromAttr: `${from}_id`, toEntity: to, toAttr: `${to}_id`,
  cardinality: 'many-to-one',
})

describe('document store', () => {
  beforeEach(() => {
    localStorage.clear()
    useSdd.getState().loadSample('order')
  })

  it('persists intro edits to the document and to localStorage', () => {
    useSdd.getState().setIntro('<p>hello from the BA</p>')

    expect(useSdd.getState().doc.intro).toBe('<p>hello from the BA</p>')
    const raw = localStorage.getItem('sdd-editor-prototype:v1')
    expect(raw).toContain('hello from the BA')
  })

  it('adds, updates and removes use cases', () => {
    const before = useSdd.getState().doc.useCases.length
    useSdd.getState().addUseCase()
    const added = useSdd.getState().doc.useCases.at(-1)!
    expect(useSdd.getState().doc.useCases.length).toBe(before + 1)
    expect(added.ref).toMatch(/^UC-\d+$/)

    useSdd.getState().updateUseCase(added.id, { title: 'Refund order', primaryActor: 'Customer' })
    expect(useSdd.getState().doc.useCases.at(-1)!.title).toBe('Refund order')

    useSdd.getState().removeUseCase(added.id)
    expect(useSdd.getState().doc.useCases.length).toBe(before)
  })

  it('maintains sequence diagrams with participants and messages', () => {
    const before = useSdd.getState().doc.diagrams.length

    useSdd.getState().addDiagram()
    const newId = useSdd.getState().doc.diagrams.at(-1)!.id
    expect(useSdd.getState().doc.diagrams.length).toBe(before + 1)

    useSdd.getState().addParticipant(newId)
    useSdd.getState().addParticipant(newId)
    const first = useSdd.getState().doc.diagrams.at(-1)!.participants[0]
    useSdd.getState().updateParticipant(newId, first.id, { name: 'Customer', kind: 'actor' })
    expect(useSdd.getState().doc.diagrams.at(-1)!.participants[0].name).toBe('Customer')

    // a new message connects the first two participants by default
    useSdd.getState().addMessage(newId)
    const message = useSdd.getState().doc.diagrams.at(-1)!.messages[0]
    expect(message.from).toBe(first.id)
    expect(message.kind).toBe('sync')
    useSdd.getState().updateMessage(newId, message.id, { label: 'Hello', kind: 'async' })
    expect(useSdd.getState().doc.diagrams.at(-1)!.messages[0].label).toBe('Hello')

    // removing a lifeline removes the messages it participates in
    useSdd.getState().removeParticipant(newId, first.id)
    expect(useSdd.getState().doc.diagrams.at(-1)!.participants).toHaveLength(1)
    expect(useSdd.getState().doc.diagrams.at(-1)!.messages).toHaveLength(0)

    useSdd.getState().moveDiagram(newId, -1)
    expect(useSdd.getState().doc.diagrams.at(-2)!.id).toBe(newId)

    useSdd.getState().removeDiagram(newId)
    expect(useSdd.getState().doc.diagrams.length).toBe(before)
  })

  it('imports parsed sequence diagrams with fresh ids and resolved names', () => {
    const before = useSdd.getState().doc.diagrams.length
    useSdd.getState().importSequences([
      {
        title: 'Imported flow',
        participants: [{ name: 'Ann', kind: 'actor' }, { name: 'Svc', kind: 'participant' }],
        messages: [
          { from: 'Ann', to: 'Svc', kind: 'sync', label: 'ping' },
          { from: 'Svc', to: 'Svc', kind: 'self', label: 'think' },
        ],
        fragments: [],
      },
      {
        // no title — the store falls back to a generated one
        title: '',
        participants: [{ name: 'X', kind: 'participant' }],
        messages: [],
        fragments: [],
      },
    ])
    const diagrams = useSdd.getState().doc.diagrams
    expect(diagrams).toHaveLength(before + 2)

    const first = diagrams.at(-2)!
    expect(first.title).toBe('Imported flow')
    expect(first.participants.map(p => [p.name, p.kind])).toEqual([['Ann', 'actor'], ['Svc', 'participant']])
    expect(first.messages[0].from).toBe(first.participants[0].id)
    expect(first.messages[0].to).toBe(first.participants[1].id)
    // a self call always targets its own lifeline
    expect(first.messages[1].from).toBe(first.participants[1].id)
    expect(first.messages[1].to).toBe(first.participants[1].id)

    expect(diagrams.at(-1)!.title).toMatch(/^Sequence diagram \d+$/)

    // every stamped id is unique across the whole document
    const ids = diagrams.flatMap(d => [d.id, ...d.participants.map(p => p.id), ...d.messages.map(m => m.id)])
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('adds and removes functional rules', () => {
    const before = useSdd.getState().doc.rules.length
    useSdd.getState().addRule()
    const added = useSdd.getState().doc.rules.at(-1)!
    expect(added.ref).toMatch(/^BR-\d+$/)

    useSdd.getState().removeRule(added.id)
    expect(useSdd.getState().doc.rules.length).toBe(before)
  })

  it('maintains the enums with their values', () => {
    // a fresh enum arrives with one starter value
    useSdd.getState().addEnum()
    const enumId = useSdd.getState().doc.datamodel.enums!.at(-1)!.id
    const added = useSdd.getState().doc.datamodel.enums!.at(-1)!
    expect(added.name).toBe('Enum 1')
    expect(added.values).toHaveLength(1)

    useSdd.getState().updateEnum(enumId, { name: 'order_status' })
    useSdd.getState().addEnumValue(enumId)
    useSdd.getState().updateEnumValue(enumId, added.values[0].id, { name: 'new' })
    const second = useSdd.getState().doc.datamodel.enums!.at(-1)!.values[1]
    useSdd.getState().updateEnumValue(enumId, second.id, { name: 'paid', note: 'Payment received' })

    const edited = useSdd.getState().doc.datamodel.enums!.at(-1)!
    expect(edited.name).toBe('order_status')
    expect(edited.values.map(v => v.name)).toEqual(['new', 'paid'])
    expect(edited.values[1].note).toBe('Payment received')

    // removing a value keeps the enum; removing the enum removes it whole
    useSdd.getState().removeEnumValue(enumId, second.id)
    expect(useSdd.getState().doc.datamodel.enums!.at(-1)!.values).toHaveLength(1)
    useSdd.getState().removeEnum(enumId)
    expect(useSdd.getState().doc.datamodel.enums ?? []).toHaveLength(0)
  })

  it('places enums on the canvas grid, drags them and re-grids on auto layout', () => {
    // a new enum arrives with a grid slot in the enum column …
    useSdd.getState().addEnum()
    expect(useSdd.getState().doc.datamodel.enums!.at(-1)!.position).toEqual(dataModelEnumGridPos(0))

    // … the next one lands in the following slot
    useSdd.getState().addEnum()
    const secondId = useSdd.getState().doc.datamodel.enums!.at(-1)!.id
    expect(useSdd.getState().doc.datamodel.enums!.at(-1)!.position).toEqual(dataModelEnumGridPos(1))

    // dragging assigns an explicit position
    useSdd.getState().setEnumPosition(secondId, { x: 420, y: 260 })
    expect(useSdd.getState().doc.datamodel.enums!.find(e => e.id === secondId)!.position)
      .toEqual({ x: 420, y: 260 })

    // the auto layout re-grids all enums
    useSdd.getState().autoLayoutDataModel()
    expect(useSdd.getState().doc.datamodel.enums!.map(e => e.position)).toEqual([
      dataModelEnumGridPos(0),
      dataModelEnumGridPos(1),
    ])
  })

  it('auto layout orders entities relationship-first — the hub leads and its neighbors follow', () => {
    // array order deliberately unrelated to the relationship graph
    useSdd.getState().replaceDataModel({
      name: 'T',
      entities: [ent('c'), ent('d'), ent('b'), ent('a')],
      relationships: [rel('r1', 'a', 'b'), rel('r2', 'a', 'c'), rel('r3', 'a', 'd')],
    })
    const posOf = (id: string) =>
      useSdd.getState().doc.datamodel.entities.find(e => e.id === id)!.position
    // the import fallback already lays out relationship-first: 'a' is the hub
    // (three relationships), its neighbors follow in relationship order
    expect(posOf('a')).toEqual(gridSlot(0))
    expect(posOf('b')).toEqual(gridSlot(1))
    expect(posOf('c')).toEqual(gridSlot(2))
    expect(posOf('d')).toEqual(gridSlot(3))

    // … and so does the explicit auto layout, from any starting arrangement
    useSdd.getState().setEntityPosition('a', { x: 900, y: 900 })
    useSdd.getState().autoLayoutDataModel()
    expect(posOf('a')).toEqual(gridSlot(0))
    expect(posOf('b')).toEqual(gridSlot(1))
    expect(posOf('c')).toEqual(gridSlot(2))
    expect(posOf('d')).toEqual(gridSlot(3))
  })

  it('auto layout sweeps disconnected components after the main one', () => {
    useSdd.getState().replaceDataModel({
      name: 'T',
      entities: [ent('x'), ent('a'), ent('b'), ent('c')],
      relationships: [rel('r1', 'a', 'b'), rel('r2', 'a', 'c')],
    })
    const posOf = (id: string) =>
      useSdd.getState().doc.datamodel.entities.find(e => e.id === id)!.position
    // 'a' is the hub; the isolated 'x' (no relationships) follows the component
    expect(posOf('a')).toEqual(gridSlot(0))
    expect(posOf('b')).toEqual(gridSlot(1))
    expect(posOf('c')).toEqual(gridSlot(2))
    expect(posOf('x')).toEqual(gridSlot(3))
  })

  it('moves attributes up and down within their entity', () => {
    const entityId = useSdd.getState().doc.datamodel.entities[0].id
    const [a, b, c] = useSdd.getState().doc.datamodel.entities[0].attributes
    const order = () => useSdd.getState().doc.datamodel.entities[0].attributes.map(x => x.id)

    // move the first one down …
    useSdd.getState().moveAttribute(entityId, a.id, 1)
    expect(order()).toEqual([b.id, a.id, c.id])
    // … and back up again (a now sits at index 1)
    useSdd.getState().moveAttribute(entityId, a.id, -1)
    expect(order()).toEqual([a.id, b.id, c.id])

    // the boundaries are no-ops
    useSdd.getState().moveAttribute(entityId, a.id, -1)
    useSdd.getState().moveAttribute(entityId, c.id, 1)
    expect(order()).toEqual([a.id, b.id, c.id])
  })

  it('selects an enum exclusively — issue navigation lands on its box', () => {
    useSdd.getState().addEnum()
    const enumId = useSdd.getState().doc.datamodel.enums![0].id

    // selecting an entity clears the enum, and vice versa
    useSdd.getState().selectEntity(useSdd.getState().doc.datamodel.entities[0].id)
    useSdd.getState().selectEnum(enumId)
    expect(useSdd.getState().selectedEnumId).toBe(enumId)
    expect(useSdd.getState().selectedEntityId).toBeNull()
    useSdd.getState().selectEntity(useSdd.getState().doc.datamodel.entities[0].id)
    expect(useSdd.getState().selectedEnumId).toBeNull()

    // an enum issue (an unnamed value) navigates to the enum's box
    useSdd.getState().updateEnumValue(enumId, useSdd.getState().doc.datamodel.enums![0].values[0].id, { name: '' })
    const issue = useSdd.getState().issues.find(i => i.code === 'dm-enumval-no-name')
    expect(issue).toBeDefined()
    useSdd.getState().focusIssue(issue!)
    expect(useSdd.getState().selectedEnumId).toBe(enumId)

    // removing the selected enum clears the selection
    useSdd.getState().removeEnum(enumId)
    expect(useSdd.getState().selectedEnumId).toBeNull()
  })

  it('embeds the base foundations with independent versions and persists them', () => {
    const dm = { name: 'Platform (data)', entities: [], relationships: [] }
    useSdd.getState().setBaseDataModel({ title: 'Platform core', version: 'dm-v3', content: dm })
    useSdd.getState().setBaseRules({ title: 'Platform core', version: 'rules-v7', content: [] })

    const base = useSdd.getState().doc.base
    expect(base?.dataModel?.version).toBe('dm-v3')
    expect(base?.rules?.version).toBe('rules-v7')
    expect(base?.dataModel?.content).toEqual(dm)

    // the layers survive a reload through localStorage
    const raw = JSON.parse(localStorage.getItem('sdd-editor-prototype:v1') as string)
    expect(raw.base.dataModel.version).toBe('dm-v3')
    expect(raw.base.rules.version).toBe('rules-v7')

    // clearing one layer keeps the other …
    useSdd.getState().clearBaseDataModel()
    expect(useSdd.getState().doc.base?.dataModel).toBeUndefined()
    expect(useSdd.getState().doc.base?.rules?.version).toBe('rules-v7')

    // … clearing the last one removes the whole `base` section
    useSdd.getState().clearBaseRules()
    expect(useSdd.getState().doc.base).toBeUndefined()
  })

  it('restores an edited document from localStorage on reload', () => {
    useSdd.getState().updateUseCase(useSdd.getState().doc.useCases[0].id, { title: 'Edited title' })
    const raw = localStorage.getItem('sdd-editor-prototype:v1')

    // simulate a page reload: the store re-reads localStorage at import,
    // so verify the persisted payload itself round-trips through the migration
    const migrated = migrateDocument(JSON.parse(raw as string))
    expect(migrated).not.toBeNull()
    expect(migrated!.useCases[0].title).toBe('Edited title')
    expect(migrated!.machine.states.length).toBeGreaterThan(0)
  })
})

describe('migrateDocument', () => {
  it('accepts the current shape and fills in missing sequence diagrams (v2 → v3)', () => {
    const doc = {
      title: 'T',
      intro: '<p>i</p>',
      useCases: [],
      rules: [],
      machine: { name: 'M', states: [], transitions: [] },
    }
    // v2 documents predate chapter 4 (sequence diagrams) — migration normalizes them
    expect(migrateDocument(doc)).toEqual({ ...doc, diagrams: [] })
  })

  it('fills in the diagram use-case link on documents stored before it (v3 → v3.1)', () => {
    const doc = {
      title: 'T',
      intro: '<p>i</p>',
      useCases: [],
      rules: [],
      diagrams: [
        { id: 'seq-01', title: 'D', participants: [], messages: [] }, // no useCase field
      ],
      machine: { name: 'M', states: [], transitions: [] },
    }
    const migrated = migrateDocument(doc)
    expect(migrated?.diagrams[0].useCase).toBe('')
  })

  it('parses v1 free-HTML chapters into structured use cases and rules', () => {
    const v1 = {
      title: 'Functional Specification: Order Lifecycle',
      chapters: {
        intro: '<p>overview</p>',
        usecases: `
          <h2>Use Cases</h2>
          <h3>UC-01 · Place order</h3>
          <p><strong>Actor:</strong> Customer · <strong>Trigger:</strong> customer checks out</p>
          <p><strong>Main flow:</strong> the customer reviews the cart and checks out</p>
          <p><strong>Extensions:</strong> 3a. payment declined → cancelled</p>
        `,
        rules: `
          <h2>Functional Rules</h2>
          <ul>
            <li><strong>BR-01</strong> — An order is only created if all items are in stock. <em>(Source: stakeholder decision)</em></li>
          </ul>
        `,
      },
      machine: { name: 'Order lifecycle', states: [{ id: 's1', name: 'Created', initial: true }], transitions: [] },
    }

    const migrated = migrateDocument(v1)
    expect(migrated).not.toBeNull()
    expect(migrated!.intro).toBe('<p>overview</p>')

    expect(migrated!.useCases).toHaveLength(1)
    const uc = migrated!.useCases[0]
    expect(uc.ref).toBe('UC-01')
    expect(uc.title).toBe('Place order')
    expect(uc.primaryActor).toBe('Customer')
    expect(uc.trigger).toBe('customer checks out')
    expect(uc.mainFlow).toHaveLength(1)
    expect(uc.extensions).toHaveLength(1)

    expect(migrated!.rules).toHaveLength(1)
    expect(migrated!.rules[0].ref).toBe('BR-01')
    expect(migrated!.rules[0].description).toBe('An order is only created if all items are in stock.')
    expect(migrated!.rules[0].source).toBe('stakeholder decision')
  })

  it('drops a malformed base layer and keeps a usable one', () => {
    const doc = {
      title: 'T',
      intro: '<p>i</p>',
      useCases: [],
      rules: [],
      diagrams: [],
      datamodel: { name: 'D', entities: [], relationships: [] },
      machine: { name: 'M', states: [], transitions: [] },
      petri: { name: 'P', places: [], transitions: [] },
      base: {
        dataModel: { title: 'Platform', version: 'v1', content: { name: 'D', entities: [], relationships: [] } },
        rules: { title: 'Platform', version: 'v2' }, // malformed: no content
      },
    }
    const migrated = migrateDocument(doc)
    expect(migrated?.base?.dataModel?.version).toBe('v1') // usable layer kept
    expect(migrated?.base?.rules).toBeUndefined() // malformed layer dropped
  })

  it('removes a base section whose layers are all malformed', () => {
    const doc = {
      title: 'T',
      intro: '<p>i</p>',
      useCases: [],
      rules: [],
      diagrams: [],
      datamodel: { name: 'D', entities: [], relationships: [] },
      machine: { name: 'M', states: [], transitions: [] },
      petri: { name: 'P', places: [], transitions: [] },
      base: {
        dataModel: { title: 'P' }, // malformed: no content
        rules: { title: 'P' }, // malformed: no content
      },
    }
    expect(migrateDocument(doc)?.base).toBeUndefined()
  })

  it('returns null for garbage input', () => {
    expect(migrateDocument(null)).toBeNull()
    expect(migrateDocument({ foo: 1 })).toBeNull()
  })
})
