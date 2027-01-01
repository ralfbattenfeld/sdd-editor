import { describe, expect, it } from 'vitest'
import { scaffoldDiagramFromUseCase } from './sequenceScaffold'
import { kitchensinkDocument } from './sampleKitchensink'
import { sampleDocument } from './sample'
import type { UseCase } from './types'

/**
 * Sequence scaffolding — the "New from use case…" pre-fill of chapter 4.
 * The skeleton must carry every piece of flow text and never dangle a
 * message on a missing lifeline.
 */

let counter = 0
const newId = (prefix: string): string => `${prefix}-t${(counter += 1).toString().padStart(3, '0')}`

function bareUseCase(over: Partial<UseCase> = {}): UseCase {
  return {
    id: 'uc-x', ref: 'UC-09', title: 'X', primaryActor: '', secondaryActors: '',
    trigger: '', goal: '', preconditions: [], mainFlow: [], postcondition: '',
    extensions: [], ruleRefs: [], includes: [], extends: '', ...over,
  }
}

describe('scaffoldDiagramFromUseCase', () => {
  it('turns the sample UC-01 main flow into lifelines and request/response arrows', () => {
    const uc = sampleDocument().useCases[0] // UC-01 Place order, primary Customer
    const d = scaffoldDiagramFromUseCase(uc, newId)

    expect(d.useCase).toBe('UC-01')
    expect(d.title).toBe('Place order')
    // the primary actor comes first, the System placeholder follows
    expect(d.participants[0]).toMatchObject({ name: 'Customer', kind: 'actor' })
    expect(d.participants[1]).toMatchObject({ name: 'System', kind: 'boundary' })
    // the second step names the Payment Service — it gets its own lifeline
    expect(d.participants.map(p => p.name)).toEqual(['Customer', 'System', 'Payment Service'])

    const name = (id: string) => d.participants.find(p => p.id === id)?.name
    expect(d.messages.map(m => [name(m.from), name(m.to), m.kind, m.label])).toEqual([
      ['Customer', 'System', 'sync', 'Reviews the cart and checks out'],
      ['System', 'Customer', 'return', 'Order created (T-01), stock reserved'],
      ['Payment Service', 'System', 'sync', 'Confirms the payment'],
      ['System', 'Payment Service', 'return', 'Order moves to Paid (T-02), receipt recorded'],
    ])
  })

  it('never dangles a message on a missing lifeline', () => {
    for (const uc of [...sampleDocument().useCases, ...kitchensinkDocument().useCases]) {
      const d = scaffoldDiagramFromUseCase(uc, newId)
      const ids = new Set(d.participants.map(p => p.id))
      expect(ids.size, uc.ref).toBe(d.participants.length) // no duplicate lifelines
      for (const m of d.messages) {
        expect(ids.has(m.from), `${uc.ref} from`).toBe(true)
        expect(ids.has(m.to), `${uc.ref} to`).toBe(true)
      }
    }
  })

  it('gives every named actor a lifeline (kitchensink UC-03: Visitor + API client)', () => {
    const uc = kitchensinkDocument().useCases[2] // UC-03 List members
    const d = scaffoldDiagramFromUseCase(uc, newId)
    expect(d.participants.map(p => [p.name, p.kind])).toEqual([
      ['Visitor', 'actor'],
      ['System', 'boundary'],
      ['API client', 'actor'],
    ])
  })

  it('routes system responses to the primary actor', () => {
    const d = scaffoldDiagramFromUseCase(bareUseCase({
      primaryActor: 'Customer',
      mainFlow: [{ id: 'f1', actor: 'System', action: '—', systemResponse: 'Order accepted' }],
    }), newId)
    const customer = d.participants.find(p => p.name === 'Customer')!
    expect(d.messages).toEqual([
      expect.objectContaining({ from: d.participants.find(p => p.name === 'System')!.id, to: customer.id, kind: 'return', label: 'Order accepted' }),
    ])
  })

  it('makes a system-only action a self call, and drops nothing', () => {
    const d = scaffoldDiagramFromUseCase(bareUseCase({
      primaryActor: 'Admin',
      mainFlow: [{ id: 'f1', actor: 'System', action: 'Rebuilds the index', systemResponse: '' }],
    }), newId)
    expect(d.messages.map(m => [m.kind, m.label])).toEqual([['self', 'Rebuilds the index']])
    expect(d.messages[0].from).toBe(d.messages[0].to)
  })

  it('survives a use case without primary actor or flow steps', () => {
    const d = scaffoldDiagramFromUseCase(bareUseCase(), newId)
    expect(d.participants.map(p => p.name)).toEqual(['System'])
    expect(d.messages).toEqual([])
    // the title falls back title → ref; bareUseCase carries title "X"
    expect(d.title).toBe('X')
    expect(scaffoldDiagramFromUseCase(bareUseCase({ title: '' }), newId).title).toBe('UC-09')
  })
})