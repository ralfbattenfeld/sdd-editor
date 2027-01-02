import { beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, render } from '@testing-library/react'
import App from '../App'
import { useSdd } from '../store'
import { sampleDocument } from '../sample'
import { edgeHandleSides } from './DataModelCanvas'

/**
 * Chapter-2 workspace smoke test — the sample data model must render on the
 * canvas (entities as boxes with attribute rows and badges), the toolbar must
 * add entities and relationships (the FK column is created automatically),
 * the inspector must edit the store, and the DBML / Issues tabs must show the
 * generated source and the verification results. (React Flow renders nodes
 * under jsdom; edges have zero dimensions there — edge construction is
 * covered by the serialization and dbml tests.)
 */

function button(container: HTMLElement, text: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes(text))
  expect(found, `button containing "${text}"`).toBeDefined()
  return found!
}

describe('Data Model workspace (chapter 2)', () => {
  beforeEach(() => {
    localStorage.clear()
    useSdd.getState().loadDoc(sampleDocument())
  })

  const openChapter2 = (container: HTMLElement) => {
    fireEvent.click(button(container, '2 · Data Model'))
  }

  it('renders the sample model — 4 entity boxes with attribute rows and badges', () => {
    const { container } = render(<App />)
    openChapter2(container)
    const view = container.querySelector('.dm-view')
    expect(view).not.toBeNull()
    expect(view!.querySelectorAll('.dm-entity').length).toBe(4)
    expect(view!.textContent).toContain('customer')
    expect(view!.textContent).toContain('order_item')
    // one PK badge per entity (each has a single id primary key) …
    expect(view!.querySelectorAll('.dm-entity .dm-badge-pk').length).toBe(4)
    // … and the FK badge on the three endpoint columns of the m2o relationships
    expect(view!.querySelectorAll('.dm-entity .dm-badge-fk').length).toBe(3)
    expect(view!.textContent).toContain('varchar(255)')
  })

  it('adds an entity through the toolbar and edits it through the inspector', () => {
    const { container } = render(<App />)
    openChapter2(container)
    fireEvent.click(button(container, '+ Entity'))
    expect(useSdd.getState().doc.datamodel.entities).toHaveLength(5)
    const selected = useSdd.getState().selectedEntityId
    expect(selected).toBeTruthy()

    // the inspector picked the new entity up — rename it
    const nameInput = Array.from(container.querySelectorAll<HTMLInputElement>('aside input'))
      .find(i => i.value === 'Entity 5')
    expect(nameInput).toBeDefined()
    fireEvent.change(nameInput!, { target: { value: 'shipment' } })
    expect(useSdd.getState().doc.datamodel.entities.find(e => e.id === selected)?.name).toBe('shipment')
  })

  it('adds a relationship — the FK column is created automatically', () => {
    const { container } = render(<App />)
    openChapter2(container)
    const before = useSdd.getState().doc.datamodel.relationships.length
    fireEvent.click(button(container, '+ Relationship'))
    const dm = useSdd.getState().doc.datamodel
    expect(dm.relationships).toHaveLength(before + 1)
    const rel = dm.relationships.at(-1)!
    expect(rel.cardinality).toBe('many-to-one')
    // the toolbar starts from the first two entities (customer, order) — the
    // FK column lands on the many side and is named after the referenced entity
    const from = dm.entities.find(e => e.id === rel.fromEntity)
    expect(from?.name).toBe('customer')
    expect(from?.attributes.some(a => a.name === 'order_id')).toBe(true)
    // the relationship inspector is open — it offers the cardinalities
    expect(container.textContent).toContain('many-to-one (N:1)')
  })

  it('shows the generated DBML source on the DBML tab', () => {
    const { container } = render(<App />)
    openChapter2(container)
    fireEvent.click(button(container, 'DBML'))
    const code = container.querySelector('.dm-source-code')
    expect(code).not.toBeNull()
    expect(code!.textContent).toContain('Table customer {')
    expect(code!.textContent).toContain('Ref: order.customer_id > customer.id')
  })

  it('shows the verification results on the Issues tab — live on every edit', () => {
    const { container } = render(<App />)
    openChapter2(container)
    fireEvent.click(button(container, 'Issues'))
    // the sample model is consistent …
    expect(container.textContent).toContain('No issues')
    // … break it through the UI — add an entity (inspector tab) and clear its
    // name — then back to the Issues tab: the issue shows up at once
    fireEvent.click(button(container, 'Inspector'))
    fireEvent.click(button(container, '+ Entity'))
    const nameInput = Array.from(container.querySelectorAll<HTMLInputElement>('aside input'))
      .find(i => i.value === 'Entity 5')
    expect(nameInput).toBeDefined()
    fireEvent.change(nameInput!, { target: { value: '' } })
    fireEvent.click(button(container, 'Issues'))
    expect(container.textContent).toContain('cannot become a table')
    expect(container.querySelector('.issue-error')).not.toBeNull()
    expect(container.textContent).toContain('Show')
  })

  it('offers to embed a base data model on the Base tab', () => {
    const { container } = render(<App />)
    openChapter2(container)
    fireEvent.click(button(container, 'Base'))
    const panel = container.querySelector('.dm-base-panel')
    expect(panel).not.toBeNull()
    expect(panel!.textContent).toContain('No base data model embedded')
    expect(Array.from(panel!.querySelectorAll('button')).some(b => b.textContent?.includes('Set base data model'))).toBe(true)
  })

  it('shows the embedded base data model read-only on the Base tab', () => {
    useSdd.getState().setBaseDataModel({
      title: 'Platform core',
      version: 'dm-v3',
      content: {
        name: 'Platform (data)',
        entities: [{
          id: 'base-ent', name: 'platform_user', note: '',
          attributes: [{ id: 'a1', name: 'id', type: 'integer', pk: true, notNull: true, unique: false, increment: true, default: '', note: '' }],
          position: { x: 0, y: 0 },
        }],
        relationships: [],
      },
    })
    const { container } = render(<App />)
    openChapter2(container)
    // the Base tab carries the "embedded" indicator
    const baseTab = button(container, 'Base')
    expect(baseTab.querySelector('.base-tab-dot')).not.toBeNull()
    fireEvent.click(baseTab)
    const panel = container.querySelector('.dm-base-panel')
    expect(panel).not.toBeNull()
    expect(panel!.textContent).toContain('Platform core')
    expect(panel!.textContent).toContain('dm-v3')
    expect(panel!.textContent).toContain('platform_user')
    // read-only — no editable field inside the base panel
    expect(panel!.querySelector('input:not([type="file"])')).toBeNull()
    expect(panel!.querySelector('textarea')).toBeNull()
  })

  it('edits enums on the Enums tab — names, values and the reference grammar', () => {
    const { container } = render(<App />)
    openChapter2(container)
    fireEvent.click(button(container, 'Enums'))
    const panel = container.querySelector<HTMLElement>('.dm-enums-panel')
    expect(panel).not.toBeNull()
    expect(panel!.textContent).toContain('No enums yet')

    // add an enum through the panel — it arrives with one starter value
    fireEvent.click(button(panel!, '+ Add enum'))
    expect(useSdd.getState().doc.datamodel.enums).toHaveLength(1)

    // rename it and add a second value
    const nameInput = panel!.querySelector<HTMLInputElement>('input[aria-label="Enum name"]')!
    fireEvent.change(nameInput, { target: { value: 'order_status' } })
    fireEvent.click(button(panel!, '+ Add value'))
    expect(useSdd.getState().doc.datamodel.enums![0].values).toHaveLength(2)

    // the values are editable
    const valueInputs = Array.from(panel!.querySelectorAll<HTMLInputElement>('input[aria-label="Enum value name"]'))
    fireEvent.change(valueInputs[0], { target: { value: 'new' } })
    fireEvent.change(valueInputs[1], { target: { value: 'paid' } })
    expect(useSdd.getState().doc.datamodel.enums![0].values.map(v => v.name)).toEqual(['new', 'paid'])

    // the hint shows the reference grammar rules use
    expect(panel!.textContent).toContain('order_status.value')
  })

  it('adds an enum through the toolbar button', () => {
    const { container } = render(<App />)
    openChapter2(container)
    fireEvent.click(button(container, '+ Enum'))
    expect(useSdd.getState().doc.datamodel.enums).toHaveLength(1)
    expect(useSdd.getState().doc.datamodel.enums![0].values).toHaveLength(1)
  })

  it('renders enums as violet boxes on the canvas — clicking one opens it in the inspector', () => {
    const { container } = render(<App />)
    openChapter2(container)
    // the sample has no enums — add one through the toolbar
    fireEvent.click(button(container, '+ Enum'))
    const view = container.querySelector('.dm-view')
    expect(view).not.toBeNull()
    const enumBox = view!.querySelector('.dm-enum-node')
    expect(enumBox).not.toBeNull()
    expect(enumBox!.textContent).toContain('Enum 1')
    expect(enumBox!.querySelector('.dm-enum-count')!.textContent).toBe('1')

    // move to the Enums tab, then click the box — the inspector comes to the front
    fireEvent.click(button(container, 'Enums'))
    fireEvent.click(enumBox!)
    expect(useSdd.getState().selectedEnumId).toBeTruthy()
    const aside = container.querySelector('aside')!
    expect(aside.textContent).toContain('Delete enum')

    // the inspector edits the enum — the canvas box follows
    const nameInput = aside.querySelector<HTMLInputElement>('input[aria-label="Enum name"]')!
    fireEvent.change(nameInput, { target: { value: 'order_status' } })
    expect(useSdd.getState().doc.datamodel.enums![0].name).toBe('order_status')
    expect(view!.querySelector('.dm-enum-node')!.textContent).toContain('order_status')
  })

  it('collapses a long enum into "+n more values" on the canvas', () => {
    const { container } = render(<App />)
    openChapter2(container)
    act(() => {
      useSdd.getState().addEnum()
      const enumId = useSdd.getState().doc.datamodel.enums![0].id
      // six values in total — the box shows five rows and the collapse row
      for (let i = 0; i < 5; i++) useSdd.getState().addEnumValue(enumId)
    })
    const box = container.querySelector('.dm-enum-node')!
    expect(box.querySelectorAll('.dm-enum-node-value')).toHaveLength(5)
    expect(box.querySelector('.dm-enum-node-more')!.textContent).toBe('+1 more value')
  })

  it('keeps the legend collapsed by default — the chip expands and collapses it', () => {
    const { container } = render(<App />)
    openChapter2(container)
    // collapsed on load — the legend never covers a box
    expect(container.querySelector('.dm-legend')).toBeNull()
    const chip = container.querySelector<HTMLButtonElement>('.dm-legend-toggle')
    expect(chip).not.toBeNull()
    fireEvent.click(chip!)
    expect(container.querySelector('.dm-legend')).not.toBeNull()
    fireEvent.click(container.querySelector('.dm-legend-close')!)
    expect(container.querySelector('.dm-legend')).toBeNull()
  })

  it('reorders attributes in the inspector with the up/down buttons', () => {
    const { container } = render(<App />)
    openChapter2(container)
    // open the first entity (customer) in the inspector
    fireEvent.click(container.querySelector('.dm-entity')!)
    const aside = container.querySelector('aside')!
    const order = () => useSdd.getState().doc.datamodel.entities[0].attributes.map(a => a.name)
    expect(order()).toEqual(['id', 'name', 'email'])

    // the first row's up button is disabled — there is nothing above it
    const ups = aside.querySelectorAll('button[aria-label="Move attribute up"]')
    expect((ups[0] as HTMLButtonElement).disabled).toBe(true)

    // move the first attribute down, then back up with the second row's up button
    fireEvent.click(aside.querySelector('button[aria-label="Move attribute down"]')!)
    expect(order()).toEqual(['name', 'id', 'email'])
    fireEvent.click(aside.querySelectorAll('button[aria-label="Move attribute up"]')[1])
    expect(order()).toEqual(['id', 'name', 'email'])
  })
})

describe('edgeHandleSides', () => {
  it('anchors every endpoint on the side facing its partner', () => {
    // partner to the right: the line leaves rightwards and enters leftwards
    expect(edgeHandleSides({ x: 0, y: 0 }, { x: 320, y: 40 })).toEqual({ source: 's-r', target: 't-l' })
    // partner to the left: the line leaves leftwards and enters rightwards
    expect(edgeHandleSides({ x: 320, y: 40 }, { x: 0, y: 0 })).toEqual({ source: 's-l', target: 't-r' })
    // stacked in the same column: bottom meets top
    expect(edgeHandleSides({ x: 0, y: 0 }, { x: 8, y: 320 })).toEqual({ source: 's-b', target: 't-t' })
    expect(edgeHandleSides({ x: 8, y: 320 }, { x: 0, y: 0 })).toEqual({ source: 's-t', target: 't-b' })
  })
})
