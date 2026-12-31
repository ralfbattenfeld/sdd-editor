import { START_ID } from './types'
import type { SmTransition, StateMachine } from './types'

/** All distinct triggers in the machine, in order of first appearance. */
export function uniqueTriggers(m: StateMachine): string[] {
  const triggers: string[] = []
  for (const t of m.transitions) {
    const trigger = t.trigger.trim()
    if (trigger && !triggers.includes(trigger)) triggers.push(trigger)
  }
  return triggers
}

/** Transitions leaving a state, optionally filtered by trigger. */
export function transitionsFrom(m: StateMachine, stateId: string, trigger?: string): SmTransition[] {
  return m.transitions.filter(t =>
    t.source === stateId && (trigger === undefined || t.trigger.trim() === trigger),
  )
}

/** Where a simulation should start: the initial state, else the entry transition's target. */
export function defaultStartStateId(m: StateMachine): string | null {
  const initial = m.states.find(s => s.initial)
  if (initial) return initial.id
  const entry = m.transitions.find(t => t.source === START_ID)
  return entry?.target ?? null
}