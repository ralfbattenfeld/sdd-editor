import { START_ID } from './types'
import type { Issue, IssueSeverity, Severity, SmTransition, StateMachine } from './types'

/**
 * Verification of the state machine — runs on every edit.
 *
 * Checks (aligned with the "rules of thumb" of the my-sdd templates):
 *  - exactly one initial state (or an explicit entry transition from [*])
 *  - every transition has a trigger; no dangling state references
 *  - no dead ends: a non-final state must have at least one outgoing transition
 *  - final states end the process (no transitions back into the lifecycle)
 *  - unambiguous triggers: same source + trigger must not fire multiple
 *    transitions unless guards disambiguate (warned, never blocked)
 *  - all states are reachable from the initial state / entry transitions
 *  - every non-final, reachable state can reach a final state
 *  - traceability hint: transitions without use case / test reference
 */
export function validateMachine(m: StateMachine): Issue[] {
  const issues: Issue[] = []
  const { states, transitions } = m
  let n = 0
  const push = (
    severity: IssueSeverity,
    code: string,
    message: string,
    stateIds: string[] = [],
    transitionIds: string[] = [],
  ) => issues.push({ id: `${code}-${n++}`, severity, code, message, chapter: 'statemachine', stateIds, transitionIds })

  if (states.length === 0) {
    push('error', 'no-states', 'The state machine has no states yet — add your first state.')
    return issues
  }

  const known = new Set<string>([START_ID, ...states.map(s => s.id)])
  const outgoing = (stateId: string) => transitions.filter(t => t.source === stateId)

  // --- structure ---------------------------------------------------------
  const initials = states.filter(s => s.initial)
  const hasEntry = transitions.some(t => t.source === START_ID)
  if (initials.length === 0 && !hasEntry) {
    push('error', 'no-initial', 'No initial state: mark exactly one state as initial, or define an entry transition from [*].')
  }
  if (initials.length > 1) {
    push('warning', 'multi-initial', `More than one initial state (${initials.map(s => s.name).join(', ')}).`, initials.map(s => s.id))
  }

  for (const t of transitions) {
    if (!known.has(t.source)) push('error', 'unknown-source', `Transition "${t.trigger || t.id}" references an unknown source state.`, [], [t.id])
    if (!known.has(t.target)) push('error', 'unknown-target', `Transition "${t.trigger || t.id}" references an unknown target state.`, [], [t.id])
    if (!t.trigger.trim()) {
      push('error', 'missing-trigger', 'A transition without a trigger is not allowed (notation: trigger [guard] / action).',
        [t.source, t.target].filter(id => known.has(id) && id !== START_ID), [t.id])
    }
  }

  for (const s of states) {
    const out = outgoing(s.id)
    if (!s.final && out.length === 0) {
      push('error', 'dead-end', `State "${s.name}" has no outgoing transitions and is not final — the process can get stuck here.`, [s.id])
    }
    if (s.final) {
      const backIntoLifecycle = out.filter(t => {
        const target = states.find(x => x.id === t.target)
        return target !== undefined && !target.final
      })
      if (backIntoLifecycle.length > 0) {
        push('error', 'final-with-exits', `Final state "${s.name}" must not lead back into the lifecycle — final states only end the process.`,
          [s.id], backIntoLifecycle.map(t => t.id))
      }
    }
  }

  // --- determinism: same source + trigger, several targets ----------------
  const groups = new Map<string, SmTransition[]>()
  for (const t of transitions) {
    if (!t.trigger.trim()) continue
    const key = `${t.source}\u0000${t.trigger.trim().toLowerCase()}`
    const group = groups.get(key) ?? []
    group.push(t)
    groups.set(key, group)
  }
  for (const group of groups.values()) {
    if (group.length > 1) {
      const first = group[0]
      const src = states.find(s => s.id === first.source)
      push('warning', 'ambiguous-trigger',
        `"${first.trigger}" from ${src ? `"${src.name}"` : '[*]'} fires ${group.length} transitions — add guards to make them unambiguous.`,
        src ? [first.source] : [], group.map(t => t.id))
    }
  }

  // --- reachability (BFS from initial states and entry transitions) -------
  const startIds = [
    ...transitions.filter(t => t.source === START_ID).map(t => t.target),
    ...initials.map(s => s.id),
  ].filter(id => known.has(id))
  const reachable = new Set<string>(startIds)
  const queue = [...startIds]
  while (queue.length > 0) {
    const current = queue.shift()!
    for (const t of transitions) {
      if (t.source === current && !reachable.has(t.target)) {
        reachable.add(t.target)
        queue.push(t.target)
      }
    }
  }
  const unreachable = states.filter(s => !reachable.has(s.id))
  if (unreachable.length > 0) {
    push('warning', 'unreachable',
      `Unreachable state${unreachable.length > 1 ? 's' : ''}: ${unreachable.map(s => `"${s.name}"`).join(', ')} — no path from the initial state leads there.`,
      unreachable.map(s => s.id))
  }

  // --- completion: non-final states must be able to reach a final state ---
  const finals = states.filter(s => s.final)
  if (finals.length > 0) {
    const canComplete = new Set<string>(finals.map(s => s.id))
    const reverse = [...finals.map(s => s.id)]
    while (reverse.length > 0) {
      const current = reverse.shift()!
      for (const t of transitions) {
        if (t.target === current && t.source !== START_ID && !canComplete.has(t.source)) {
          canComplete.add(t.source)
          reverse.push(t.source)
        }
      }
    }
    const stuck = states.filter(s => !s.final && reachable.has(s.id) && !canComplete.has(s.id))
    if (stuck.length > 0) {
      push('warning', 'cannot-complete',
        `State${stuck.length > 1 ? 's' : ''} ${stuck.map(s => `"${s.name}"`).join(', ')} can never reach a final state.`,
        stuck.map(s => s.id))
    }
  }

  // --- traceability hint (my-sdd: every transition references UC + TC) ----
  const untraceable = transitions.filter(t => !t.useCase.trim() || !t.testRef.trim())
  if (untraceable.length > 0) {
    push('info', 'traceability',
      `${untraceable.length} transition${untraceable.length > 1 ? 's' : ''} without a complete use case / test reference — the spec should be traceable.`,
      [], untraceable.map(t => t.id))
  }

  return issues
}

/** Worst severity per state / transition id, for canvas highlighting. */
export function severityByTarget(issues: Issue[]): { states: Map<string, Severity>; transitions: Map<string, Severity> } {
  const states = new Map<string, Severity>()
  const transitions = new Map<string, Severity>()
  const bump = (map: Map<string, Severity>, id: string, sev: Severity) => {
    const current = map.get(id)
    if (!current || (current === 'warning' && sev === 'error')) map.set(id, sev)
  }
  for (const issue of issues) {
    if (issue.severity === 'info') continue
    for (const id of issue.stateIds) bump(states, id, issue.severity)
    for (const id of issue.transitionIds) bump(transitions, id, issue.severity)
  }
  return { states, transitions }
}