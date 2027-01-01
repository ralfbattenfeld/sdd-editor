import { describe, expect, it } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { RulesChapter } from './RulesChapter'
import { useSdd } from '../store'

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
})