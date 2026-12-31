import { START_ID } from './types'
import { defaultStartStateId } from './simulation'
import type { PetriModel, StateMachine } from './types'

/**
 * The Petri view of chapter 5 — a state machine *is* a 1-safe Petri net, so
 * the net is derived from the machine, never stored beside it:
 *
 *   state        → place  (circle; the double ring marks final states)
 *   transition   → transition bar; arcs place→bar→place
 *   initial mark → the token on the initial state's place
 *
 * What the derivation adds on top of the state-machine canvas is the
 * *marking*: a token sitting on a place. The simulation moves the token from
 * place to place, which makes concurrency, synchronization (a bar with two
 * input arcs) and conflicts (two bars sharing an input place) visible — the
 * things a single-token state walk hides.
 *
 * Pure function over the model, deterministic layout — unit-testable like the
 * validators. Positions: places take the state's model position (the user's
 * layout carries over); transition bars sit at the midpoint of their places,
 * spread vertically when several transitions share the same state pair, and
 * to the side for self-transitions and entry (`[*] -->`) transitions.
 */

export interface PetriPlace {
  /** React Flow node id — `pl-<stateId>`. */
  id: string
  stateId: string
  name: string
  description: string
  final: boolean
  /** Top-left of the 96×96 circle. */
  position: { x: number; y: number }
}

export interface PetriTransitionNode {
  /** React Flow node id — `pt-<transitionId>`. */
  id: string
  transitionId: string
  /** Display ref, e.g. `T-01`. */
  label: string
  trigger: string
  /** `[*] --> X`: no input arc; drawn with a start marker. */
  entry: boolean
  /** X --> X: drawn to the right of its place, arcs loop around it. */
  self: boolean
  /** Top-left of the 18×84 bar. */
  position: { x: number; y: number }
}

export interface PetriArc {
  id: string
  /** Node id — place (`pl-…`) or transition bar (`pt-…`). */
  source: string
  target: string
}

export interface PetriNet {
  places: PetriPlace[]
  transitions: PetriTransitionNode[]
  arcs: PetriArc[]
  /** Place ids holding a token in the initial marking. */
  initialMarking: string[]
}

export const PETRI_PLACE_SIZE = 96
export const PETRI_BAR_W = 18
export const PETRI_BAR_H = 84

/** The state node is ~180×70; this approximates its centre for midpoints. */
const STATE_CENTRE = { dx: 90, dy: 35 }
/** Vertical spread when several bars share one spot (parallel pairs, entries). */
const SPREAD = 64
/** Distance from a place's centre to a self-transition / entry bar. */
const SIDE_OFFSET = 240

export function buildPetriNet(m: StateMachine): PetriNet {
  const places: PetriPlace[] = m.states.map(s => ({
    id: `pl-${s.id}`,
    stateId: s.id,
    name: s.name,
    description: s.description,
    final: s.final,
    position: {
      x: s.position.x + STATE_CENTRE.dx - PETRI_PLACE_SIZE / 2,
      y: s.position.y + STATE_CENTRE.dy - PETRI_PLACE_SIZE / 2,
    },
  }))
  const placeByState = new Map(places.map(p => [p.stateId, p]))
  const centreOf = (stateId: string) => {
    const p = placeByState.get(stateId)!
    return { x: p.position.x + PETRI_PLACE_SIZE / 2, y: p.position.y + PETRI_PLACE_SIZE / 2 }
  }

  // Group the non-entry transitions by state pair so parallel transitions
  // (e.g. two different events Created → Cancelled) spread instead of overlap.
  const byPair = new Map<string, number>()
  const transitions: PetriTransitionNode[] = []
  const arcs: PetriArc[] = []
  let entryN = 0
  let selfN = 0

  for (const t of m.transitions) {
    const entry = t.source === START_ID
    const self = !entry && t.source === t.target
    const sourcePlace = entry ? undefined : placeByState.get(t.source)
    const targetPlace = placeByState.get(t.target)
    // A transition whose both ends are unknown states carries no information
    // on the net (the machine validation already flags it) — skip it.
    if (!sourcePlace && !targetPlace) continue

    let centre: { x: number; y: number }
    if (entry) {
      const base = centreOf(t.target)
      centre = { x: base.x - SIDE_OFFSET, y: base.y + entryN * SPREAD }
      entryN += 1
    } else if (self) {
      const base = centreOf(t.source)
      centre = { x: base.x + SIDE_OFFSET, y: base.y + selfN * SPREAD }
      selfN += 1
    } else {
      const key = `${t.source}>${t.target}`
      const i = byPair.get(key) ?? 0
      byPair.set(key, i + 1)
      if (sourcePlace && targetPlace) {
        const from = centreOf(t.source)
        const to = centreOf(t.target)
        centre = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 + i * SPREAD }
      } else if (sourcePlace) {
        // Target unknown (machine error — flagged by the validation): the bar
        // sits to the right of the known source.
        const from = centreOf(t.source)
        centre = { x: from.x + SIDE_OFFSET, y: from.y + i * SPREAD }
      } else {
        // Source unknown: the bar sits to the left of the known target.
        const to = centreOf(t.target)
        centre = { x: to.x - SIDE_OFFSET, y: to.y + i * SPREAD }
      }
    }

    transitions.push({
      id: `pt-${t.id}`,
      transitionId: t.id,
      label: t.id.toUpperCase(),
      trigger: t.trigger,
      entry,
      self,
      position: { x: centre.x - PETRI_BAR_W / 2, y: centre.y - PETRI_BAR_H / 2 },
    })
    if (sourcePlace) arcs.push({ id: `arc-${t.id}-in`, source: sourcePlace.id, target: `pt-${t.id}` })
    if (targetPlace) arcs.push({ id: `arc-${t.id}-out`, source: `pt-${t.id}`, target: targetPlace.id })
  }

  const start = defaultStartStateId(m)
  return {
    places,
    transitions,
    arcs,
    initialMarking: start ? [`pl-${start}`] : [],
  }
}

/**
 * Derive an independent Petri model (chapter 7) from a state machine — the
 * standard embedding of a finite state machine into 1-safe Petri nets:
 *
 *   state       → place (initial states carry one token)
 *   transition  → transition with one input and one output place
 *   entry ([*]) → dropped: its effect *is* the initial marking
 *
 * Used to seed the chapter for documents that predate it (migration), for
 * the sample, and for files exported before chapter 7 existed. The result is
 * a normal, fully editable model — afterwards the two chapters live their
 * own lives (the Petri model can express concurrency the FSM cannot).
 */
export function derivePetriFromMachine(m: StateMachine): PetriModel {
  const start = defaultStartStateId(m)
  const known = new Set(m.states.map(s => s.id))
  const places = m.states.map((s, i) => ({
    id: `pl-${s.id}`,
    name: s.name,
    description: s.description,
    tokens: (start ? s.id === start : s.initial) ? 1 : 0,
    final: s.final,
    // Rough placement so the derived net is not a pile at (0,0); the user
    // (or Auto layout) fixes it up.
    position: { x: 80 + (i % 4) * 300, y: 120 + Math.floor(i / 4) * 220 },
  }))
  // Transitions referencing unknown states would dangle in the net — the
  // machine validation already flags them, so the derivation drops the bad
  // arc instead of importing the error. The arc endpoints are *place* ids
  // (`pl-<stateId>`), never the raw state ids.
  const transitions = m.transitions
    .filter(t => t.source !== START_ID)
    .map(t => ({
      id: `pt-${t.id}`,
      name: t.trigger,
      input: known.has(t.source) ? [`pl-${t.source}`] : [],
      output: known.has(t.target) ? [`pl-${t.target}`] : [],
      useCase: t.useCase,
      testRef: t.testRef,
    }))
  return { name: `${m.name} (petri)`, places, transitions }
}

/**
 * `pl-<stateId>` / `pt-<transitionId>` → `pl-01…` / `pt-01…` (order-preserving).
 * The file importers assign the sequential scheme; the samples derive their
 * chapter 7 the same way the importer would, so export → import stays
 * deep-equal.
 */
export function stablePetriIds(petri: PetriModel): PetriModel {
  const placeIds = new Map(petri.places.map((p, i) => [p.id, `pl-${String(i + 1).padStart(2, '0')}`]))
  const transitionIds = new Map(petri.transitions.map((t, i) => [t.id, `pt-${String(i + 1).padStart(2, '0')}`]))
  return {
    ...petri,
    places: petri.places.map(p => ({ ...p, id: placeIds.get(p.id)! })),
    transitions: petri.transitions.map(t => ({
      ...t,
      id: transitionIds.get(t.id)!,
      input: t.input.map(id => placeIds.get(id) ?? id),
      output: t.output.map(id => placeIds.get(id) ?? id),
    })),
  }
}

/**
 * Where the transition bars of an *independent* model sit: transitions carry
 * no position of their own — the bar is drawn at the centroid of its input and
 * output places, spread vertically when several bars share a spot, and pushed
 * to the side of the circle for self-loops. Shared by the chapter-6 canvas
 * and the PNML export, so both show (and publish) the same layout.
 */
export function deriveTransitionPositions(net: PetriModel): Record<string, { x: number; y: number }> {
  const centreOf = (id: string) => {
    const p = net.places.find(pl => pl.id === id)
    return p ? { x: p.position.x + PETRI_PLACE_SIZE / 2, y: p.position.y + PETRI_PLACE_SIZE / 2 } : undefined
  }
  const bySpot = new Map<string, number>()
  const positions: Record<string, { x: number; y: number }> = {}
  net.transitions.forEach((t, i) => {
    const centres = [...t.input, ...t.output].map(centreOf).filter((c): c is { x: number; y: number } => !!c)
    let centre: { x: number; y: number }
    if (centres.length > 0) {
      centre = {
        x: centres.reduce((sum, c) => sum + c.x, 0) / centres.length,
        y: centres.reduce((sum, c) => sum + c.y, 0) / centres.length,
      }
      // Self-loop (every connected place is the same one): the bar would sit
      // inside the circle — move it to the right, like chapter 5's view does.
      const allSame = [...t.input, ...t.output].every(id => id === t.input[0]) && t.input.length > 0
      if (allSame) centre.x += SIDE_OFFSET
    } else {
      // No connected place (unknown references — flagged by the analysis):
      // park the bar on the same grid the places use.
      centre = { x: 80 + (i % 4) * 300 + 150, y: 100 + Math.floor(i / 4) * 220 + 110 }
    }
    const spot = `${Math.round(centre.x / 60)}:${Math.round(centre.y / 60)}`
    const n = bySpot.get(spot) ?? 0
    bySpot.set(spot, n + 1)
    positions[t.id] = {
      x: Math.round(centre.x - PETRI_BAR_W / 2),
      y: Math.round(centre.y - PETRI_BAR_H / 2 + n * SPREAD),
    }
  })
  return positions
}
