import { beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import App from '../App'
import { useSdd } from '../store'
import { sampleDocument } from '../sample'

/**
 * Chapter-7 workspace smoke test — the seeded sample's derived net must
 * render, the toolbar/inspector must edit the model, and the firing
 * simulation must move the marking. (React Flow renders nodes under jsdom;
 * edges have zero dimensions there — arc construction is covered by the pure
 * derivation and analysis tests.)
 */

function button(container: HTMLElement, text: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes(text))
  expect(found, `button containing "${text}"`).toBeDefined()
  return found!
}

describe('Petri workspace (chapter 7)', () => {
  beforeEach(() => {
    localStorage.clear()
    useSdd.getState().loadDoc(sampleDocument())
  })

  const openChapter7 = (container: HTMLElement) => {
    fireEvent.click(button(container, '7 · Petri Model'))
  }

  it('renders the derived sample net — 5 places, 6 bars, one token on Created', () => {
    const { container } = render(<App />)
    openChapter7(container)
    const view = container.querySelector('.petri-view')
    expect(view).not.toBeNull()
    // the entry transition is the initial marking, not a bar — 6 of the
    // machine's 7 transitions carry over
    expect(view!.querySelectorAll('.petri-place').length).toBe(5)
    expect(view!.querySelectorAll('.petri-trans').length).toBe(6)
    expect(view!.querySelectorAll('.petri-token').length).toBe(1)
    expect(view!.textContent).toContain('Created')
    expect(view!.textContent).toContain('Payment confirmed')
  })

  it('adds a place and renames it through the inspector', () => {
    const { container } = render(<App />)
    openChapter7(container)
    fireEvent.click(button(container, '+ Place'))
    expect(useSdd.getState().doc.petri.places).toHaveLength(6)
    const selected = useSdd.getState().selectedPetriPlaceId
    expect(selected).toBeTruthy()

    // the inspector picked the new place up — rename it
    const nameInput = Array.from(container.querySelectorAll<HTMLInputElement>('aside input'))
      .find(i => i.value === 'Place 6')
    expect(nameInput).toBeDefined()
    fireEvent.change(nameInput!, { target: { value: 'Stock reserved' } })
    expect(useSdd.getState().doc.petri.places.find(p => p.id === selected)?.name).toBe('Stock reserved')
  })

  it('fires the net in simulation mode — marking moves, undo restores', () => {
    const { container } = render(<App />)
    openChapter7(container)
    fireEvent.click(button(container, 'Simulate'))
    fireEvent.click(button(container, '▶ Start'))

    const sample = sampleDocument()
    const created = sample.petri.places.find(p => p.name === 'Created')!
    const paid = sample.petri.places.find(p => p.name === 'Paid')!
    expect(useSdd.getState().petriSim.marking[created.id]).toBe(1)

    // fire "Payment confirmed" from the enabled list — the token moves
    fireEvent.click(button(container, 'Payment confirmed'))
    let sim = useSdd.getState().petriSim
    expect(sim.marking[created.id]).toBe(0)
    expect(sim.marking[paid.id]).toBe(1)
    expect(sim.log).toHaveLength(1)
    expect(sim.log[0].name).toBe('Payment confirmed')

    // undo puts the marking back
    fireEvent.click(button(container, 'Undo'))
    sim = useSdd.getState().petriSim
    expect(sim.marking[created.id]).toBe(1)
    expect(sim.marking[paid.id]).toBe(0)
    expect(sim.log).toHaveLength(0)
  })

  it('lists the net analysis — the sample\'s choice points show up as infos', () => {
    const { container } = render(<App />)
    openChapter7(container)
    fireEvent.click(button(container, 'Analysis'))
    expect(container.textContent).toContain('Net analysis')
    // Created offers three events, Paid two — each pair is a choice point…
    expect(container.textContent).toContain('Choice:')
    // …and the sample net carries no errors or warnings.
    expect(container.querySelectorAll('.issue-error, .issue-warning')).toHaveLength(0)
  })
})
