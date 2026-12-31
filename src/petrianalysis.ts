import type { Issue, IssueSeverity, PetriModel, PetriTransition } from './types'

/**
 * The Petri model's runtime and verification — chapter 7's counterpart to
 * simulation.ts + validation.ts.
 *
 * Firing semantics (arcs are unweighted in this prototype): a transition is
 * *enabled* when every input place holds at least one token; firing consumes
 * one token from each input and produces one on each output. The token
 * distribution is the *marking*; the simulation walks the firing sequence.
 *
 * The analysis explores the *reachable state space* (BFS over markings,
 * capped — nets here are small by nature) and reports, in the spirit of the
 * machine checks:
 *
 *  - structural problems: unknown place references, transitions without
 *    inputs/outputs (token producers/consumers), duplicate place names,
 *    missing names, traceability hints;
 *  - deadlocks: a reachable marking where nothing can fire while tokens sit
 *    outside the final places — the process can get stuck;
 *  - joins that can never complete: a transition whose input place is never
 *    marked (no producer, starts empty) — the synchronization deadlock;
 *  - never-enabled transitions within the explored space;
 *  - conflicts: two transitions competing for tokens of the same place in a
 *    reachable marking (the Petri face of the "ambiguous trigger" check);
 *  - token accumulation: places that can hold more tokens than they start
 *    with (info — the resource-growth hint).
 */

export type Marking = Record<string, number>

/** The initial marking: the token counts stored on the places. */
export function initialMarking(net: PetriModel): Marking {
  const marking: Marking = {}
  for (const place of net.places) marking[place.id] = Math.max(0, Math.trunc(place.tokens))
  return marking
}

/** Transitions enabled in a marking — every input place holds a token. */
export function enabledTransitions(net: PetriModel, marking: Marking): PetriTransition[] {
  return net.transitions.filter(t => t.input.every(id => (marking[id] ?? 0) > 0))
}

/** The marking after firing `t` — null when `t` is not enabled. */
export function fire(marking: Marking, t: PetriTransition): Marking | null {
  if (!t.input.every(id => (marking[id] ?? 0) > 0)) return null
  const next: Marking = { ...marking }
  for (const id of t.input) next[id] = (next[id] ?? 0) - 1
  for (const id of t.output) next[id] = (next[id] ?? 0) + 1
  return next
}

/** Cap for the reachable-state-space exploration — safety valve, not a limit
 *  a sane business net ever reaches. */
const MARKING_CAP = 2000

interface Reachability {
  markings: Marking[]
  /** True when the cap was hit — conclusions about "never" are then skipped. */
  truncated: boolean
}

function markingKey(net: PetriModel, marking: Marking): string {
  return net.places.map(p => `${p.id}:${marking[p.id] ?? 0}`).join('|')
}

/** BFS over the reachable markings from the initial one. */
function reachableMarkings(net: PetriModel): Reachability {
  const start = initialMarking(net)
  const seen = new Set([markingKey(net, start)])
  const queue: Marking[] = [start]
  const markings: Marking[] = [start]
  let truncated = false
  while (queue.length > 0) {
    if (markings.length >= MARKING_CAP) {
      truncated = true
      break
    }
    const current = queue.shift()!
    for (const t of enabledTransitions(net, current)) {
      const next = fire(current, t)
      if (!next) continue
      const key = markingKey(net, next)
      if (!seen.has(key)) {
        seen.add(key)
        queue.push(next)
        markings.push(next)
      }
    }
  }
  return { markings, truncated }
}

/**
 * The Petri model's verification — pure function over the model, issues carry
 * `chapter: 'petri'` and target the place/transition ids.
 */
export function analyzePetri(net: PetriModel): Issue[] {
  const issues: Issue[] = []
  let n = 0
  const push = (
    severity: IssueSeverity,
    code: string,
    message: string,
    targetIds: string[] = [],
  ) => issues.push({ id: `p-${code}-${n++}`, severity, code, message, chapter: 'petri', stateIds: [], transitionIds: [], targetIds })

  const { places, transitions } = net
  const placeIds = new Set(places.map(p => p.id))
  const placeName = (id: string) => places.find(p => p.id === id)?.name ?? id
  const transLabel = (t: PetriTransition) => `"${t.name.trim() || t.id}"`

  // --- structural checks ----------------------------------------------------
  if (places.length === 0) {
    push('error', 'petri-no-places', 'The Petri model has no places yet — add the conditions the process holds tokens in.')
  }
  if (places.length > 0 && transitions.length === 0) {
    push('warning', 'petri-no-transitions', 'The Petri model has places but no transitions — nothing can ever happen.')
  }
  const namesSeen = new Map<string, string[]>()
  for (const place of places) {
    const name = place.name.trim()
    if (!name) {
      push('warning', 'petri-place-no-name', 'A place without a name cannot be referenced — name it.', [place.id])
    } else if (!namesSeen.has(name.toLowerCase())) {
      namesSeen.set(name.toLowerCase(), [])
    }
    namesSeen.get(name.toLowerCase())?.push(place.id)
    if (place.tokens < 0) {
      push('error', 'petri-negative-tokens', `Place "${name}" starts with a negative token count — that is not a marking.`, [place.id])
    }
  }
  for (const [name, ids] of namesSeen) {
    if (name && ids.length > 1) {
      push('warning', 'petri-duplicate-place-name',
        `Duplicate place name "${places.find(p => p.id === ids[0])?.name}" (${ids.length} places) — exports reference places by name, so names must be unique.`,
        ids)
    }
  }
  for (const t of transitions) {
    if (!t.name.trim()) {
      push('warning', 'petri-trans-no-name', 'A Petri transition without a name (the event) cannot be read — name it.', [t.id])
    }
    const unknown = [...t.input, ...t.output].filter(id => !placeIds.has(id))
    if (unknown.length > 0) {
      push('error', 'petri-unknown-place',
        `Petri transition ${transLabel(t)} references a place that no longer exists.`, [t.id])
    }
    if (t.input.length === 0 && t.output.length === 0) {
      push('warning', 'petri-no-arcs', `Petri transition ${transLabel(t)} has no arcs — it would fire forever without changing anything.`, [t.id])
    } else if (t.input.length === 0) {
      push('warning', 'petri-no-input',
        `Petri transition ${transLabel(t)} has no input place — it is enabled at all times and produces tokens out of nothing.`, [t.id])
    } else if (t.output.length === 0) {
      push('warning', 'petri-no-output',
        `Petri transition ${transLabel(t)} has no output place — tokens vanish when it fires.`, [t.id])
    }
    if (!t.useCase.trim() && !t.testRef.trim()) {
      push('info', 'petri-traceability',
        `Petri transition ${transLabel(t)} has no use case / test reference — traceability to chapters 2 and the tests is missing.`, [t.id])
    }
  }

  if (places.length === 0 || transitions.length === 0) return issues

  // --- places that can never be marked ---------------------------------------
  const produces = new Map<string, number>()
  for (const t of transitions) {
    for (const id of t.output) produces.set(id, (produces.get(id) ?? 0) + 1)
  }
  const deadPlaces = new Set<string>()
  for (const place of places) {
    if (place.tokens === 0 && !(produces.get(place.id) ?? 0)) {
      deadPlaces.add(place.id)
      push('warning', 'petri-dead-place',
        `Place "${place.name}" can never hold a token — no transition produces it and it starts empty.`, [place.id])
    }
  }

  // --- reachable-state-space analysis ----------------------------------------
  const { markings, truncated } = reachableMarkings(net)

  // Deadlocks: nothing enabled, tokens stuck outside the final places.
  const finalIds = new Set(places.filter(p => p.final).map(p => p.id))
  for (const marking of markings) {
    if (enabledTransitions(net, marking).length > 0) continue
    const stuck = places.filter(p => (marking[p.id] ?? 0) > 0 && !finalIds.has(p.id))
    if (stuck.length > 0) {
      push('error', 'petri-deadlock',
        `Deadlock: the marking [${stuck.map(p => `${p.name}×${marking[p.id]}`).join(', ')}] enables no transition — the process can get stuck. Mark end places final, or add the missing events.`,
        stuck.map(p => p.id))
    }
  }

  // Joins that can never complete + transitions never enabled in the space.
  const everEnabled = new Set<string>()
  for (const marking of markings) {
    for (const t of enabledTransitions(net, marking)) everEnabled.add(t.id)
  }
  for (const t of transitions) {
    if ([...t.input, ...t.output].some(id => !placeIds.has(id))) continue // already flagged
    const blocking = t.input.filter(id => deadPlaces.has(id))
    if (blocking.length > 0) {
      push('error', 'petri-join-incomplete',
        `Petri transition ${transLabel(t)} can never fire — its input place(s) [${blocking.map(placeName).join(', ')}] are never marked, so the synchronization can never complete.`,
        [t.id])
    } else if (!truncated && !everEnabled.has(t.id)) {
      push('warning', 'petri-never-enabled',
        `Petri transition ${transLabel(t)} was never enabled in the reachable state space — check its input places.`, [t.id])
    }
  }

  // Conflicts: two transitions competing for the same input place. In Petri
  // semantics this is a *choice point*, not a defect (unlike the FSM's
  // ambiguous trigger, where the simulator must pick) — so it is an info.
  const conflictSeen = new Set<string>()
  for (const marking of markings) {
    const enabled = enabledTransitions(net, marking)
    const byInput = new Map<string, PetriTransition[]>()
    for (const t of enabled) {
      for (const id of t.input) {
        const group = byInput.get(id) ?? []
        group.push(t)
        byInput.set(id, group)
      }
    }
    for (const [placeId, group] of byInput) {
      for (let i = 0; i < group.length; i += 1) {
        for (let j = i + 1; j < group.length; j += 1) {
          const a = group[i], b = group[j]
          const key = [a.id, b.id].sort().join('~')
          if (conflictSeen.has(key)) continue
          conflictSeen.add(key)
          push('info', 'petri-conflict',
            `Choice: ${transLabel(a)} and ${transLabel(b)} can both fire for the token in "${placeName(placeId)}" — the process chooses (Petri nets model choice natively; guards are not part of the net).`,
            [a.id, b.id])
        }
      }
    }
  }

  // Token accumulation — a place holding *more* tokens than the process
  // simply "arrives" with is a resource that grows: places starting with n
  // flag above n, places starting empty above 1 (0 → 1 is just the process
  // arriving, not accumulation). The derived FSM embedding never exceeds one
  // token per place, so it stays quiet.
  if (!truncated) {
    const start = initialMarking(net)
    for (const place of places) {
      const threshold = Math.max(1, start[place.id] ?? 0)
      let max = threshold
      for (const marking of markings) max = Math.max(max, marking[place.id] ?? 0)
      if (max > threshold) {
        push('info', 'petri-accumulation',
          `Place "${place.name}" can hold up to ${max} tokens (it starts with ${start[place.id] ?? 0}) — tokens accumulate. Is that the resource behaviour you want?`,
          [place.id])
      }
    }
  }

  return issues
}
