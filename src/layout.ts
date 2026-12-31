import { START_ID } from './types'
import type { StateMachine } from './types'

/**
 * Arrange states left-to-right by their depth from the initial state
 * (BFS over the transitions). Used by the canvas "Auto layout" button and by
 * the document importers, which recover states from Markdown/AsciiDoc files
 * that carry no position information.
 */
export function autoLayoutPositions(machine: StateMachine): Record<string, { x: number; y: number }> {
  const depth = new Map<string, number>()
  const queue: string[] = []
  for (const s of machine.states) {
    if (s.initial) {
      depth.set(s.id, 0)
      queue.push(s.id)
    }
  }
  for (const t of machine.transitions) {
    if (t.source === START_ID && !depth.has(t.target)) {
      depth.set(t.target, 0)
      queue.push(t.target)
    }
  }
  while (queue.length > 0) {
    const current = queue.shift()!
    const currentDepth = depth.get(current) ?? 0
    for (const t of machine.transitions) {
      if (t.source !== current) continue
      const candidate = currentDepth + 1
      const known = depth.get(t.target)
      if (known === undefined || known > candidate) {
        depth.set(t.target, candidate)
        queue.push(t.target)
      }
    }
  }
  const byDepth = new Map<number, string[]>()
  for (const s of machine.states) {
    const d = depth.get(s.id) ?? machine.states.length
    const group = byDepth.get(d) ?? []
    group.push(s.id)
    byDepth.set(d, group)
  }
  const positions: Record<string, { x: number; y: number }> = {}
  for (const [d, ids] of byDepth) {
    ids.forEach((id, i) => {
      positions[id] = { x: 60 + d * 300, y: 60 + i * 180 }
    })
  }
  return positions
}
