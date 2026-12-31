import { describe, expect, it } from 'vitest'
import { buildPetriNet, PETRI_PLACE_SIZE } from './petri'
import { sampleDocument } from './sample'
import type { StateMachine } from './types'

function machine(): StateMachine {
  return structuredClone(sampleDocument().machine)
}

describe('buildPetriNet — the seeded sample', () => {
  it('derives one place per state and one bar per transition', () => {
    const net = buildPetriNet(machine())
    expect(net.places).toHaveLength(5)
    expect(net.transitions).toHaveLength(7)
    expect(net.places.every(p => p.id.startsWith('pl-'))).toBe(true)
    expect(net.transitions.every(t => t.id.startsWith('pt-'))).toBe(true)
  })

  it('wires two arcs per transition — one entry transition has only its output', () => {
    const net = buildPetriNet(machine())
    // t-01 is the entry transition ([*] --> Created): 1 arc.
    // t-02..t-06 are ordinary: 2 arcs each (10). t-07 is a self-transition: 2 arcs.
    expect(net.arcs).toHaveLength(1 + 10 + 2)
    const entryArcs = net.arcs.filter(a => a.source === 'pt-t-01' || a.target === 'pt-t-01')
    expect(entryArcs).toHaveLength(1)
    expect(entryArcs[0].source).toBe('pt-t-01')
    expect(entryArcs[0].target).toBe('pl-st-created')
    // The entry bar has no input arc at all.
    expect(net.arcs.some(a => a.target === 'pt-t-01' && a.source.startsWith('pl-'))).toBe(false)
  })

  it('marks the initial state', () => {
    const net = buildPetriNet(machine())
    expect(net.initialMarking).toEqual(['pl-st-created'])
  })

  it('keeps the final flag for the double ring', () => {
    const net = buildPetriNet(machine())
    const finals = net.places.filter(p => p.final).map(p => p.stateId).sort()
    expect(finals).toEqual(['st-cancelled', 'st-delivered'])
  })

  it('centres places on the states’ model positions', () => {
    const net = buildPetriNet(machine())
    const created = net.places.find(p => p.stateId === 'st-created')!
    // The sample puts st-created at (80, 220); the place circle centres on it.
    expect(created.position.x + PETRI_PLACE_SIZE / 2).toBe(80 + 90)
    expect(created.position.y + PETRI_PLACE_SIZE / 2).toBe(220 + 35)
  })

  it('spreads parallel transitions between the same state pair', () => {
    const net = buildPetriNet(machine())
    // t-03 (Payment declined) and t-04 (Order cancelled) both go Created → Cancelled.
    const t03 = net.transitions.find(t => t.transitionId === 't-03')!
    const t04 = net.transitions.find(t => t.transitionId === 't-04')!
    expect(t03.position.x).toBe(t04.position.x) // same midpoint column
    expect(t03.position.y).not.toBe(t04.position.y) // spread vertically
  })

  it('puts self-transitions and entry transitions to the side of their place', () => {
    const net = buildPetriNet(machine())
    const paid = net.places.find(p => p.stateId === 'st-paid')!
    const t07 = net.transitions.find(t => t.transitionId === 't-07')!
    expect(t07.self).toBe(true)
    // to the right of Paid
    expect(t07.position.x).toBeGreaterThan(paid.position.x + PETRI_PLACE_SIZE)

    const t01 = net.transitions.find(t => t.transitionId === 't-01')!
    const created = net.places.find(p => p.stateId === 'st-created')!
    expect(t01.entry).toBe(true)
    // to the left of Created
    expect(t01.position.x + 18).toBeLessThan(created.position.x)
  })
})

describe('buildPetriNet — edge cases', () => {
  it('handles an empty machine', () => {
    const net = buildPetriNet({ name: 'Empty', states: [], transitions: [] })
    expect(net.places).toEqual([])
    expect(net.transitions).toEqual([])
    expect(net.arcs).toEqual([])
    expect(net.initialMarking).toEqual([])
  })

  it('falls back to the entry transition’s target when no state is initial', () => {
    const m = machine()
    m.states.forEach(s => { s.initial = false })
    const net = buildPetriNet(m)
    expect(net.initialMarking).toEqual(['pl-st-created']) // t-01: [*] --> Created
  })

  it('skips transitions whose both ends are unknown states', () => {
    const m = machine()
    m.transitions.push({
      id: 't-x', source: 'st-nope', target: 'st-also-nope',
      trigger: 'Ghost', guard: '', action: '', useCase: '', testRef: '',
    })
    const net = buildPetriNet(m)
    expect(net.transitions.some(t => t.transitionId === 't-x')).toBe(false)
    expect(net.arcs.some(a => a.id.includes('t-x'))).toBe(false)
  })

  it('keeps a transition with one known end', () => {
    const m = machine()
    m.transitions.push({
      id: 't-y', source: 'st-created', target: 'st-nope',
      trigger: 'Half-known', guard: '', action: '', useCase: '', testRef: '',
    })
    const net = buildPetriNet(m)
    const bar = net.transitions.find(t => t.transitionId === 't-y')
    expect(bar).toBeDefined()
    // Only the input arc (to Created) survives.
    const arcs = net.arcs.filter(a => a.id.includes('t-y'))
    expect(arcs).toHaveLength(1)
    expect(arcs[0].target).toBe('pt-t-y')
  })
})
