import { describe, expect, it } from 'vitest'
import { analyzePetri, enabledTransitions, fire, initialMarking } from './petrianalysis'
import type { PetriModel } from './types'

/**
 * The Petri model's runtime and verification (src/petrianalysis.ts) — the
 * chapter-6 counterpart of the state-machine validation tests.
 */

function place(id: string, name: string, tokens = 0, final = false) {
  return { id, name, description: '', tokens, final, position: { x: 0, y: 0 } }
}

function transition(id: string, name: string, input: string[], output: string[]) {
  return { id, name, input, output, useCase: '', testRef: '' }
}

function codes(issues: { code: string }[]): string[] {
  return issues.map(i => i.code)
}

describe('firing semantics', () => {
  // P1 --T1--> P2
  const net: PetriModel = {
    name: 'test',
    places: [place('p1', 'One', 1), place('p2', 'Two', 0, true)],
    transitions: [transition('t1', 'Move', ['p1'], ['p2'])],
  }

  it('initialMarking takes the places\' token counts', () => {
    expect(initialMarking(net)).toEqual({ p1: 1, p2: 0 })
  })

  it('a transition is enabled when every input place holds a token', () => {
    expect(enabledTransitions(net, initialMarking(net)).map(t => t.id)).toEqual(['t1'])
    // p1 consumed — nothing is enabled anymore
    const after = fire(initialMarking(net), net.transitions[0])!
    expect(enabledTransitions(net, after)).toEqual([])
  })

  it('firing consumes one token per input and produces one per output', () => {
    const after = fire(initialMarking(net), net.transitions[0])!
    expect(after).toEqual({ p1: 0, p2: 1 })
  })

  it('firing a disabled transition changes nothing', () => {
    const marking = initialMarking(net)
    expect(fire(marking, net.transitions[0])).not.toBeNull()
    expect(fire({ p1: 0, p2: 1 }, net.transitions[0])).toBeNull()
  })

  it('a join fires only when all inputs are marked', () => {
    const joinNet: PetriModel = {
      name: 'join',
      places: [place('a', 'A', 1), place('b', 'B', 0), place('c', 'C', 0, true)],
      transitions: [transition('tj', 'Join', ['a', 'b'], ['c'])],
    }
    expect(enabledTransitions(joinNet, initialMarking(joinNet))).toEqual([])
    const both = fire({ a: 1, b: 1, c: 0 }, joinNet.transitions[0])!
    expect(both).toEqual({ a: 0, b: 0, c: 1 })
  })
})

describe('analyzePetri — structural checks', () => {
  it('flags an empty model', () => {
    const issues = analyzePetri({ name: '', places: [], transitions: [] })
    expect(codes(issues)).toContain('petri-no-places')
  })

  it('flags places without transitions', () => {
    const issues = analyzePetri({ name: '', places: [place('p1', 'One', 1)], transitions: [] })
    expect(codes(issues)).toContain('petri-no-transitions')
  })

  it('flags unknown place references, nameless transitions and duplicate names', () => {
    const net: PetriModel = {
      name: '',
      places: [place('p1', 'One', 1), place('p2', 'One', 0)],
      transitions: [transition('t1', '', ['p1', 'ghost'], ['p2'])],
    }
    const issues = analyzePetri(net)
    expect(codes(issues)).toContain('petri-unknown-place')
    expect(codes(issues)).toContain('petri-trans-no-name')
    expect(codes(issues)).toContain('petri-duplicate-place-name')
  })

  it('flags negative initial tokens', () => {
    const net: PetriModel = {
      name: '',
      places: [place('p1', 'One', -2)],
      transitions: [transition('t1', 'Go', ['p1'], [])],
    }
    expect(codes(analyzePetri(net))).toContain('petri-negative-tokens')
  })
})

describe('analyzePetri — reachability', () => {
  it('reports a deadlock when nothing fires while tokens sit outside end places', () => {
    // P1 --> P2, P2 not final: after firing, the token is stuck in P2.
    const net: PetriModel = {
      name: '',
      places: [place('p1', 'One', 1), place('p2', 'Two')],
      transitions: [transition('t1', 'Move', ['p1'], ['p2'])],
    }
    const issues = analyzePetri(net)
    const deadlock = issues.find(i => i.code === 'petri-deadlock')
    expect(deadlock).toBeDefined()
    expect(deadlock?.targetIds).toContain('p2')
  })

  it('does not report a deadlock when the end place is marked final', () => {
    const net: PetriModel = {
      name: '',
      places: [place('p1', 'One', 1), place('p2', 'Two', 0, true)],
      transitions: [transition('t1', 'Move', ['p1'], ['p2'])],
    }
    expect(codes(analyzePetri(net))).not.toContain('petri-deadlock')
  })

  it('reports a join that can never complete (input place never marked)', () => {
    // T2 needs A and B; B has no producer and starts empty.
    const net: PetriModel = {
      name: '',
      places: [place('a', 'A', 1), place('b', 'B'), place('c', 'C', 0, true)],
      transitions: [
        transition('t1', 'ToC', ['a'], ['c']),
        transition('t2', 'Join', ['a', 'b'], ['c']),
      ],
    }
    const issues = analyzePetri(net)
    expect(codes(issues)).toContain('petri-dead-place') // B never marked
    const join = issues.find(i => i.code === 'petri-join-incomplete')
    expect(join).toBeDefined()
    expect(join?.targetIds).toContain('t2')
  })

  it('reports a transition that is never enabled in the reachable space', () => {
    // P1 --> P2; T2 needs P1+P2 — P1 is gone by the time P2 appears.
    const net: PetriModel = {
      name: '',
      places: [place('p1', 'One', 1), place('p2', 'Two', 0, true), place('p3', 'Three')],
      transitions: [
        transition('t1', 'Move', ['p1'], ['p2']),
        transition('t2', 'Both', ['p1', 'p2'], ['p3']),
      ],
    }
    expect(codes(analyzePetri(net))).toContain('petri-never-enabled')
  })

  it('reports choice points (two transitions competing for one place)', () => {
    const net: PetriModel = {
      name: '',
      places: [place('p1', 'One', 1), place('p2', 'Two', 0, true), place('p3', 'Three', 0, true)],
      transitions: [
        transition('t1', 'Left', ['p1'], ['p2']),
        transition('t2', 'Right', ['p1'], ['p3']),
      ],
    }
    const conflict = analyzePetri(net).find(i => i.code === 'petri-conflict')
    expect(conflict).toBeDefined()
    expect(conflict?.severity).toBe('info') // choice is native to Petri nets
    expect(conflict?.targetIds).toEqual(expect.arrayContaining(['t1', 't2']))
  })

  it('reports accumulation when a place grows beyond its arrival token', () => {
    // Two tokens in P1, both flowing to P2: P2 can hold 2 (> threshold 1).
    const net: PetriModel = {
      name: '',
      places: [place('p1', 'Stock', 2), place('p2', 'Reserved', 0, true)],
      transitions: [transition('t1', 'Reserve', ['p1'], ['p2'])],
    }
    const accumulation = analyzePetri(net).find(i => i.code === 'petri-accumulation')
    expect(accumulation).toBeDefined()
    expect(accumulation?.message).toContain('up to 2 tokens')
  })

  it('stays quiet on the 1-safe embedding of a finite state machine', () => {
    // The chapter-4 derivation must not produce accumulation noise: a linear
    // lifecycle never holds more than one token per place.
    const net: PetriModel = {
      name: '',
      places: [place('p1', 'One', 1), place('p2', 'Two'), place('p3', 'Three', 0, true)],
      transitions: [
        transition('t1', 'A', ['p1'], ['p2']),
        transition('t2', 'B', ['p2'], ['p3']),
      ],
    }
    const issues = analyzePetri(net)
    expect(codes(issues)).not.toContain('petri-accumulation')
    expect(codes(issues)).not.toContain('petri-deadlock') // p3 is final
  })
})
