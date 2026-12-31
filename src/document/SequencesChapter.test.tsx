import { beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import App from '../App'
import { useSdd } from '../store'

/**
 * UI smoke for chapter 3 (sequence diagrams): the chapter must appear in the
 * navigation between Use Cases and State Machine, the sample diagrams must
 * render, and the editor must react to clicks. (The Kroki rendering itself is
 * not tested here — it needs the network; it is verified end-to-end separately.)
 */
describe('SequencesChapter', () => {
  beforeEach(() => {
    localStorage.clear()
    useSdd.getState().resetSample()
  })

  function openChapter(): HTMLElement {
    const { container } = render(<App />)
    const button = Array.from(container.querySelectorAll('button'))
      .find(b => b.textContent?.includes('3 · Sequence Diagrams'))
    expect(button, 'chapter 3 in the navigation').toBeDefined()
    fireEvent.click(button as HTMLButtonElement)
    return container
  }

  it('is listed between Use Cases and State Machine', () => {
    const { container } = render(<App />)
    const titles = Array.from(container.querySelectorAll('nav.sidebar button')).map(b => b.textContent)
    expect(titles).toEqual([
      '1 · Introduction',
      '2 · Use Cases',
      '3 · Sequence Diagrams',
      '4 · State Machine',
      '5 · Functional Rules',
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
})