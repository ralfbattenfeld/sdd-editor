import { describe, expect, it } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { RulesChapter } from './RulesChapter'
import { useSdd } from '../store'
import { sampleDocument } from '../sample'

describe('RulesChapter — full-width rule cards', () => {
  it('draws one card per rule on a full-width page', () => {
    useSdd.getState().loadSample('order')
    const { container } = render(<RulesChapter />)
    const rules = useSdd.getState().doc.rules
    expect(container.querySelectorAll('.rule-card')).toHaveLength(rules.length)
    // the chapter runs the whole page width — the cramped table is gone
    expect(container.querySelector('.chapter-page-wide')).not.toBeNull()
    expect(container.querySelector('.rules-table')).toBeNull()
  })

  it('gives description and source full-width text areas inside labels', () => {
    useSdd.getState().loadSample('order')
    const { container } = render(<RulesChapter />)
    const card = container.querySelector('.rule-card')!
    const desc = card.querySelector<HTMLTextAreaElement>('textarea[aria-label="Rule description"]')
    const source = card.querySelector<HTMLTextAreaElement>('textarea[aria-label="Rule source"]')
    expect(desc).not.toBeNull()
    expect(source).not.toBeNull()
    // both fields sit under their label (accessible name + structure)
    expect(desc!.closest('label')?.textContent).toContain('Description')
    expect(source!.closest('label')?.textContent).toContain('Source')
  })

  it('shows the exercising use cases in the card header', () => {
    useSdd.getState().loadSample('order')
    const { container } = render(<RulesChapter />)
    const headers = Array.from(container.querySelectorAll('.rule-exercised'))
    // sample: UC-01 exercises BR-01, UC-02 exercises BR-02, the NFRs none yet
    expect(headers[0].textContent).toContain('UC-01')
    expect(headers[1].textContent).toContain('UC-02')
    expect(headers[2].textContent).toContain('not referenced')
  })

  it('edits auto-save into the store', () => {
    useSdd.getState().loadSample('order')
    const { container } = render(<RulesChapter />)
    fireEvent.change(container.querySelector('textarea[aria-label="Rule description"]')!, {
      target: { value: 'A much longer, more comfortable rule text.' },
    })
    expect(useSdd.getState().doc.rules[0].description).toBe('A much longer, more comfortable rule text.')
  })

  it('shows the start-here card when the chapter is empty', () => {
    useSdd.getState().loadDoc({ ...sampleDocument(), rules: [] })
    const { container } = render(<RulesChapter />)
    const card = container.querySelector('.start-here')
    expect(card).not.toBeNull()
    expect(card!.textContent).toContain('Functional rules')
    // the card carries the button that starts the chapter
    const addButton = Array.from(container.querySelectorAll('button'))
      .find(b => b.textContent?.includes('+ Add rule'))
    expect(addButton).toBeDefined()
    // the trailing "+ Add rule" is not duplicated below the card
    expect(Array.from(container.querySelectorAll('button'))
      .filter(b => b.textContent?.includes('+ Add rule'))).toHaveLength(1)
  })
})

describe('RulesChapter — base rules foundation', () => {
  it('shows the embedded base rules as a read-only foundation', () => {
    useSdd.getState().loadSample('order')
    useSdd.getState().setBaseRules({
      title: 'Platform core',
      version: 'rules-v7',
      content: [{ id: 'base-rule', ref: 'BR-90', description: 'Every platform user has a verified email.', source: 'Compliance' }],
    })
    const { container } = render(<RulesChapter />)
    const panel = container.querySelector('.base-panel')
    expect(panel).not.toBeNull()
    expect(panel!.textContent).toContain('Platform core')
    expect(panel!.textContent).toContain('rules-v7')
    expect(panel!.textContent).toContain('BR-90')
    // the base is read-only — no editable field inside the base panel
    expect(panel!.querySelector('textarea')).toBeNull()
    expect(panel!.querySelector('input:not([type="file"])')).toBeNull()
    // re-sync and clear affordances
    const labels = Array.from(panel!.querySelectorAll('button')).map(b => b.textContent)
    expect(labels.some(t => t?.includes('Re-sync'))).toBe(true)
    expect(labels.some(t => t?.includes('Clear'))).toBe(true)
  })

  it('offers to embed base rules when the document has none', () => {
    useSdd.getState().loadSample('order')
    const { container } = render(<RulesChapter />)
    const bar = container.querySelector('.base-set-bar')
    expect(bar).not.toBeNull()
    expect(Array.from(bar!.querySelectorAll('button')).some(b => b.textContent?.includes('Set base rules'))).toBe(true)
    expect(container.querySelector('.base-panel')).toBeNull()
  })

  it('clears the base rules foundation', () => {
    useSdd.getState().loadSample('order')
    useSdd.getState().setBaseRules({
      title: 'Platform core', version: 'v1',
      content: [{ id: 'r', ref: 'BR-90', description: '', source: '' }],
    })
    const { container } = render(<RulesChapter />)
    const clearButton = Array.from(container.querySelectorAll('.base-panel button'))
      .find(b => b.textContent?.includes('Clear'))!
    fireEvent.click(clearButton)
    expect(useSdd.getState().doc.base?.rules).toBeUndefined()
  })
})

describe('RulesChapter — constrains (data-model references)', () => {
  it('adds and removes data-model references through the field', () => {
    useSdd.getState().loadSample('order')
    const { container } = render(<RulesChapter />)
    const card = container.querySelector('.rule-card')!
    fireEvent.click(Array.from(card.querySelectorAll('button')).find(b => b.textContent?.includes('+ Add data-model reference'))!)
    expect(useSdd.getState().doc.rules[0].dataModelRefs).toEqual([''])

    fireEvent.change(card.querySelector('input[aria-label="Data model reference"]')!, { target: { value: 'order.status' } })
    expect(useSdd.getState().doc.rules[0].dataModelRefs).toEqual(['order.status'])

    const row = card.querySelector('.uc-row')!
    fireEvent.click(Array.from(row.querySelectorAll('button')).find(b => b.textContent === '✕')!)
    expect(useSdd.getState().doc.rules[0].dataModelRefs).toEqual([])
  })

  it('highlights a reference that does not resolve, and not one that does', () => {
    useSdd.getState().loadSample('order')
    useSdd.getState().updateRule(useSdd.getState().doc.rules[0].id, { dataModelRefs: ['nonexistent.col', 'order.status'] })
    const { container } = render(<RulesChapter />)
    const inputs = Array.from(container.querySelectorAll('input[aria-label="Data model reference"]'))
    expect(inputs[0].className).toContain('has-issue') // nonexistent.col
    expect(inputs[1].className).not.toContain('has-issue') // order.status
  })
})