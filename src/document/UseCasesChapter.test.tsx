import { beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import App from '../App'
import { useSdd } from '../store'

/**
 * UI smoke for chapter 3 — the «include»/«extend» relation fields of the use
 * case cards: they store into the model, offer the other UC refs via a
 * datalist, and highlight unknown refs inline (the cross-check reports them,
 * including self-references).
 */
describe('UseCasesChapter — relations', () => {
  beforeEach(() => {
    localStorage.clear()
    useSdd.getState().loadSample('order')
  })

  function openChapter(): HTMLElement {
    const { container } = render(<App />)
    const button = Array.from(container.querySelectorAll('button'))
      .find(b => b.textContent?.includes('3 · Use Cases'))
    expect(button, 'chapter 3 in the navigation').toBeDefined()
    fireEvent.click(button as HTMLButtonElement)
    return container
  }

  it('shows the relation fields on the use case cards', () => {
    const container = openChapter()
    expect(container.textContent).toContain('Included use cases («include»)')
    expect(container.textContent).toContain('Extends («extend»)')
    // the sample carries no relations — the hints explain what they are for
    expect(container.textContent).toContain('«include» folds the behaviour of another use case')
    expect(container.textContent).toContain('«extend» adds this use case\'s behaviour to another one')
  })

  it('stores includes and extends and highlights unknown refs', () => {
    const container = openChapter()
    const card = container.querySelector('section.usecase-card') as HTMLElement

    // "+ Add include" creates an empty row …
    const addButton = Array.from(card.querySelectorAll('button')).find(b => b.textContent?.trim() === '+ Add include')
    expect(addButton, '+ Add include in the first card').toBeDefined()
    fireEvent.click(addButton as HTMLButtonElement)
    let includeInput = card.querySelector<HTMLInputElement>('input[aria-label="Included use case 1 ref"]')
    expect(includeInput).not.toBeNull()
    // … an empty ref is not dangling …
    expect(includeInput!.className).not.toContain('has-issue')

    // … a known ref stays clean and stores into the model …
    fireEvent.change(includeInput!, { target: { value: 'UC-02' } })
    expect(useSdd.getState().doc.useCases[0].includes).toEqual(['UC-02'])
    includeInput = card.querySelector<HTMLInputElement>('input[aria-label="Included use case 1 ref"]')
    expect(includeInput!.className).not.toContain('has-issue')

    // … an unknown ref is highlighted inline and reported on the card …
    fireEvent.change(includeInput!, { target: { value: 'UC-99' } })
    expect(includeInput!.className).toContain('has-issue')
    // the card banner reports the cross-check issue …
    expect(container.textContent).toContain('«include»s "UC-99" — no such use case exists')

    // the extends field stores the same way — a self-reference is flagged by
    // the cross-check (the card banner shows the first issue)
    const extendsInput = card.querySelector<HTMLInputElement>('input[aria-label="Extended use case ref"]')
    expect(extendsInput).not.toBeNull()
    fireEvent.change(extendsInput!, { target: { value: 'UC-01' } })
    expect(useSdd.getState().doc.useCases[0].extends).toBe('UC-01')
    const selfIssue = useSdd.getState().issues.find(i => i.code === 'uc-self-extend')
    expect(selfIssue?.severity).toBe('error')
    expect(selfIssue?.message).toContain('«extend»s itself')
  })

  it('offers the other use case refs in the datalist — never the card’s own', () => {
    const container = openChapter()
    const card = container.querySelector('section.usecase-card') as HTMLElement
    const uc = useSdd.getState().doc.useCases[0]
    const datalist = card.querySelector<HTMLDataListElement>(`datalist#uc-rel-opts-${uc.id}`)
    expect(datalist, 'per-card datalist').not.toBeNull()
    const values = Array.from(datalist!.querySelectorAll('option')).map(o => o.value)
    expect(values).toContain('UC-02')
    expect(values).not.toContain(uc.ref)
  })
})
