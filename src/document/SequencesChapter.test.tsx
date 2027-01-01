import { beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import App from '../App'
import { useSdd } from '../store'

/**
 * UI smoke for chapter 4 (sequence diagrams): the chapter must appear in the
 * navigation between Use Cases and State Machine, the sample diagrams must
 * render, and the editor must react to clicks. (The Kroki rendering itself is
 * not tested here — it needs the network; it is verified end-to-end separately.)
 */
describe('SequencesChapter', () => {
  beforeEach(() => {
    localStorage.clear()
    useSdd.getState().loadSample('order')
  })

  function openChapter(): HTMLElement {
    const { container } = render(<App />)
    const button = Array.from(container.querySelectorAll('button'))
      .find(b => b.textContent?.includes('4 · Sequence Diagrams'))
    expect(button, 'chapter 4 in the navigation').toBeDefined()
    fireEvent.click(button as HTMLButtonElement)
    return container
  }

  it('is listed between Use Cases and State Machine', () => {
    const { container } = render(<App />)
    const titles = Array.from(container.querySelectorAll('nav.sidebar button')).map(b => b.textContent)
    expect(titles).toEqual([
      '1 · Introduction',
      '2 · Data Model',
      '3 · Use Cases',
      '4 · Sequence Diagrams',
      '5 · State Machine',
      '6 · Functional Rules',
      '7 · Petri Model',
    ])
  })

  it('shows the sample diagrams with participants and messages', () => {
    const container = openChapter()
    const cards = container.querySelectorAll('section.seq-card')
    expect(cards).toHaveLength(2)

    const titleInputs = Array.from(container.querySelectorAll<HTMLInputElement>('input.uc-title'))
    expect(titleInputs.map(i => i.value)).toEqual([
      'Place order — main flow',
      'Cancel order — after payment rejected (BR-02)',
    ])
    expect(container.textContent).toContain('Participants (lifelines)')
    expect(container.textContent).toContain('Messages (arrows, in diagram order)')

    // participant names are input values; message labels too
    const inputs = Array.from(container.querySelectorAll('input'))
    expect(inputs.some(i => i.value === 'Customer')).toBe(true)
    expect(inputs.some(i => i.value === 'Orders DB')).toBe(true)
    expect(inputs.some(i => i.value === 'Checkout cart')).toBe(true)
    // the From/To selects offer the participant names
    const options = Array.from(container.querySelectorAll('option')).map(o => o.textContent)
    expect(options).toContain('Payment Service')
    // the generated PlantUML source is available per card
    expect(container.textContent).toContain('@startuml')
  })

  it('adds diagrams, participants and messages through the UI', () => {
    const container = openChapter()
    const lastCard = (): HTMLElement => {
      const cards = container.querySelectorAll('section.seq-card')
      return cards[cards.length - 1] as HTMLElement
    }
    const clickInLastCard = (text: string) => {
      const button = Array.from(lastCard().querySelectorAll('button'))
        .find(b => b.textContent?.trim() === text)
      expect(button, `button "${text}" in the last card`).toBeDefined()
      fireEvent.click(button as HTMLButtonElement)
    }

    const before = useSdd.getState().doc.diagrams.length
    const addDiagramButton = Array.from(container.querySelectorAll('button'))
      .find(b => b.textContent?.trim() === '+ Add sequence diagram')
    fireEvent.click(addDiagramButton as HTMLButtonElement)
    expect(useSdd.getState().doc.diagrams).toHaveLength(before + 1)

    // the new diagram starts empty — the message button is disabled until a
    // participant exists
    const messageButton = Array.from(lastCard().querySelectorAll('button'))
      .find(b => b.textContent?.trim() === '+ Add message') as HTMLButtonElement
    expect(messageButton.disabled).toBe(true)

    clickInLastCard('+ Add participant')
    const participantId = useSdd.getState().doc.diagrams.at(-1)!.participants[0].id
    expect(participantId).toBeTruthy()

    const enabledMessageButton = Array.from(lastCard().querySelectorAll('button'))
      .find(b => b.textContent?.trim() === '+ Add message') as HTMLButtonElement
    expect(enabledMessageButton.disabled).toBe(false)
    fireEvent.click(enabledMessageButton)
    const message = useSdd.getState().doc.diagrams.at(-1)!.messages[0]
    expect(message.from).toBe(participantId)
    expect(message.kind).toBe('sync')
  })

  it('scaffolds a diagram from a use case through the picker', () => {
    const container = openChapter()
    const before = useSdd.getState().doc.diagrams.length
    const select = container.querySelector<HTMLSelectElement>('select[aria-label="New diagram from use case"]')
    expect(select, 'scaffold picker in the chapter view bar').not.toBeNull()

    fireEvent.change(select!, { target: { value: useSdd.getState().doc.useCases[0].id } })
    const diagrams = useSdd.getState().doc.diagrams
    expect(diagrams).toHaveLength(before + 1)
    const scaffolded = diagrams.at(-1)!
    expect(scaffolded.useCase).toBe('UC-01')
    expect(scaffolded.title).toBe('Place order')
    expect(scaffolded.participants.some(p => p.name === 'Customer' && p.kind === 'actor')).toBe(true)
    expect(scaffolded.participants.some(p => p.name === 'System' && p.kind === 'boundary')).toBe(true)
    expect(scaffolded.messages.length).toBeGreaterThan(0)

    // the picker falls back to its placeholder, the new card is on the page
    expect(select!.value).toBe('')
    const cards = container.querySelectorAll('section.seq-card')
    expect(cards).toHaveLength(before + 1)
    const title = cards[cards.length - 1].querySelector<HTMLInputElement>('input.uc-title')
    expect(title?.value).toBe('Place order')
  })

  it('adds fragments and assigns messages through the UI', () => {
    const container = openChapter()
    const card = container.querySelector('section.seq-card') as HTMLElement
    const clickInCard = (text: string) => {
      const button = Array.from(card.querySelectorAll('button')).find(b => b.textContent?.trim() === text)
      expect(button, `button "${text}" in the first card`).toBeDefined()
      fireEvent.click(button as HTMLButtonElement)
    }

    // the first card starts without fragments — the add buttons are available
    expect(useSdd.getState().doc.diagrams[0].fragments).toHaveLength(0)
    clickInCard('+ Add alt')
    const fragments = useSdd.getState().doc.diagrams[0].fragments
    expect(fragments).toHaveLength(1)
    expect(fragments[0].kind).toBe('alt')
    expect(fragments[0].conditions).toEqual(['', ''])

    // the fragment card shows one input per branch condition …
    const branchInputs = card.querySelectorAll<HTMLInputElement>('input[aria-label^="Fragment 1 branch"]')
    expect(branchInputs).toHaveLength(2)
    fireEvent.change(branchInputs[0], { target: { value: 'Payment ok' } })
    fireEvent.change(branchInputs[1], { target: { value: 'Payment declined' } })

    // … and the messages table grew a Fragment/Branch column
    const fragmentSelect = card.querySelector<HTMLSelectElement>('select[aria-label="Message 1 fragment"]')
    expect(fragmentSelect, 'fragment select per message').not.toBeNull()
    fireEvent.change(fragmentSelect!, { target: { value: fragments[0].id } })
    expect(useSdd.getState().doc.diagrams[0].messages[0].fragment).toBe(fragments[0].id)
    expect(useSdd.getState().doc.diagrams[0].messages[0].branch).toBe(0)

    // the branch select offers the conditions and reassigns the message
    const branchSelect = card.querySelector<HTMLSelectElement>('select[aria-label="Message 1 branch"]')
    expect(branchSelect).not.toBeNull()
    expect(Array.from(branchSelect!.querySelectorAll('option')).map(o => o.textContent)).toEqual(['Payment ok', 'Payment declined'])
    fireEvent.change(branchSelect!, { target: { value: '1' } })
    expect(useSdd.getState().doc.diagrams[0].messages[0].branch).toBe(1)

    // removing the fragment releases its messages — they fall back to ungrouped
    const removeButton = Array.from(card.querySelectorAll('button')).find(b => b.title?.startsWith('Remove fragment'))
    expect(removeButton).toBeDefined()
    fireEvent.click(removeButton as HTMLButtonElement)
    const diagram = useSdd.getState().doc.diagrams[0]
    expect(diagram.fragments).toHaveLength(0)
    expect(diagram.messages[0].fragment).toBeUndefined()
    expect(diagram.messages[0].branch).toBeUndefined()
  })

  it('imports a pasted PlantUML block through the dialog', () => {
    const container = openChapter()
    const before = useSdd.getState().doc.diagrams.length

    const importButton = Array.from(container.querySelectorAll('button'))
      .find(b => b.textContent?.includes('Import PlantUML'))
    expect(importButton, 'import button in the chapter view bar').toBeDefined()
    fireEvent.click(importButton as HTMLButtonElement)

    // the dialog previews the parse live — paste a small hand-written diagram
    const textarea = container.querySelector('textarea[aria-label="PlantUML source"]') as HTMLTextAreaElement
    expect(textarea, 'import dialog is open').toBeTruthy()
    fireEvent.change(textarea, {
      target: { value: '@startuml\nactor "Ann" as A\nparticipant "Svc" as S\nA -> S : ping\nS --> A : pong\nA -> A : think\n@enduml' },
    })

    const confirm = Array.from(container.querySelectorAll('button'))
      .find(b => b.textContent?.startsWith('Import 1 diagram')) as HTMLButtonElement
    expect(confirm, 'confirm button offers the parsed diagram').toBeDefined()
    expect(confirm.disabled).toBe(false)
    fireEvent.click(confirm)

    // the diagram landed in the document — names resolved to fresh ids
    const diagrams = useSdd.getState().doc.diagrams
    expect(diagrams).toHaveLength(before + 1)
    const imported = diagrams.at(-1)!
    expect(imported.participants.map(p => [p.name, p.kind])).toEqual([['Ann', 'actor'], ['Svc', 'participant']])
    expect(imported.messages.map(m => m.kind)).toEqual(['sync', 'return', 'self'])
    expect(imported.messages[0].from).toBe(imported.participants[0].id)
    expect(imported.messages[1].to).toBe(imported.participants[0].id)

    // the dialog closed and the new card is on the page (generated source included)
    expect(container.querySelector('.modal-backdrop')).toBeNull()
    expect(container.textContent).toContain('P1 -> P1 : think')
    const inputs = Array.from(container.querySelectorAll('input'))
    expect(inputs.some(i => i.value === 'ping')).toBe(true)
  })
})