import { useMemo } from 'react'
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  Position,
  MarkerType,
} from '@xyflow/react'
import type { Edge, Node, NodeProps } from '@xyflow/react'
import { useSdd } from '../store'
import { deriveTransitionPositions } from '../petri'
import { enabledTransitions } from '../petrianalysis'
import type { IssueSeverity } from '../types'

/**
 * The chapter-6 canvas: the *independent* Petri model as React Flow.
 *
 * Places are circles (double ring = final place), transitions are bars at the
 * centroid of their connected places (src/petri.ts — deriveTransitionPositions),
 * arcs are place→bar / bar→place edges. Editing happens through the inspector
 * (arcs are checkbox lists there); the canvas drags places around and clicks
 * nodes to select them.
 *
 * While the firing simulation runs, the canvas becomes the simulation board:
 * places show the *current marking* (token count), enabled transitions turn
 * green and fire on click — the token walk makes concurrency, synchronization
 * and choice points visible step by step.
 */

interface PlaceData {
  name: string
  description: string
  final: boolean
  /** Tokens to display: the live marking while simulating, the initial count otherwise. */
  tokens: number
  /** True while the simulation runs — the marking is live. */
  live: boolean
  severity: IssueSeverity | null
}

interface TransitionData {
  ref: string
  name: string
  /** Enabled in the current marking (simulation mode). */
  enabled: boolean
  /** The transition that fired last in the running simulation. */
  fired: boolean
  severity: IssueSeverity | null
}

const WORSE: Record<IssueSeverity, number> = { info: 0, warning: 1, error: 2 }

function PlaceNodeView({ data, selected }: NodeProps) {
  const d = data as unknown as PlaceData
  return (
    <div
      className={`petri-place${d.final ? ' final' : ''}${d.severity === 'error' ? ' sev-error' : d.severity === 'warning' ? ' sev-warning' : ''}${selected ? ' selected' : ''}`}
      title={d.description || d.name}
    >
      <Handle type="target" position={Position.Left} />
      {d.tokens === 1 && <span className={`petri-token${d.live ? ' live' : ''}`} title="token — current marking" />}
      {d.tokens > 1 && (
        <span className={`petri-token-count${d.live ? ' live' : ''}`} title={`${d.tokens} tokens — current marking`}>
          {d.tokens}
        </span>
      )}
      <span className="petri-place-name">{d.name}</span>
      <Handle type="source" position={Position.Right} />
    </div>
  )
}

function TransitionNodeView({ data, selected }: NodeProps) {
  const d = data as unknown as TransitionData
  const clickable = d.enabled
  return (
    <div
      className={`petri-trans${d.enabled ? ' enabled' : ''}${d.fired ? ' fired' : ''}${d.severity === 'error' ? ' sev-error' : d.severity === 'warning' ? ' sev-warning' : ''}${selected ? ' selected' : ''}${clickable ? ' clickable' : ''}`}
      title={d.name || d.ref}
    >
      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />
      <span className="petri-trans-label">
        <span className="petri-tid">{d.ref}</span>
        {d.name}
      </span>
    </div>
  )
}

const nodeTypes = { 'pl-node': PlaceNodeView, 'pt-node': TransitionNodeView }

function PetriCanvasInner() {
  const petri = useSdd(s => s.doc.petri)
  const issues = useSdd(s => s.issues)
  const sim = useSdd(s => s.petriSim)
  const selectedPlaceId = useSdd(s => s.selectedPetriPlaceId)
  const selectedTransitionId = useSdd(s => s.selectedPetriTransitionId)
  const selectPetriPlace = useSdd(s => s.selectPetriPlace)
  const selectPetriTransition = useSdd(s => s.selectPetriTransition)
  const setPetriPlacePosition = useSdd(s => s.setPetriPlacePosition)
  const petriFire = useSdd(s => s.petriFire)

  // Worst severity per place/transition id, from the chapter-6 issues.
  const severityById = useMemo(() => {
    const map = new Map<string, IssueSeverity>()
    for (const issue of issues) {
      if (issue.chapter !== 'petri') continue
      for (const id of issue.targetIds ?? []) {
        const current = map.get(id)
        if (!current || WORSE[issue.severity] > WORSE[current]) map.set(id, issue.severity)
      }
    }
    return map
  }, [issues])

  // The marking: live while simulating, the initial marking otherwise.
  const marking = sim.running ? sim.marking : undefined
  const tokensOf = (placeId: string, initial: number) =>
    marking ? (marking[placeId] ?? 0) : Math.max(0, initial)
  const enabled = useMemo(
    () => new Set(sim.running ? enabledTransitions(petri, sim.marking).map(t => t.id) : []),
    [petri, sim],
  )
  const barPositions = useMemo(() => deriveTransitionPositions(petri), [petri])

  const nodes: Node[] = [
    ...petri.places.map(p => ({
      id: p.id,
      type: 'pl-node',
      position: p.position,
      selected: p.id === selectedPlaceId,
      data: {
        name: p.name,
        description: p.description,
        final: p.final,
        tokens: tokensOf(p.id, p.tokens),
        live: sim.running,
        severity: severityById.get(p.id) ?? null,
      } satisfies PlaceData,
    })),
    ...petri.transitions.map((t, i) => ({
      id: t.id,
      type: 'pt-node',
      position: barPositions[t.id] ?? { x: 0, y: 0 },
      selected: t.id === selectedTransitionId,
      draggable: false, // bars follow their places — only places move
      data: {
        ref: `PT-${String(i + 1).padStart(2, '0')}`,
        name: t.name,
        enabled: enabled.has(t.id),
        fired: sim.running && sim.log[sim.log.length - 1]?.transitionId === t.id,
        severity: severityById.get(t.id) ?? null,
      } satisfies TransitionData,
    })),
  ]

  const edges: Edge[] = []
  for (const t of petri.transitions) {
    t.input.forEach((placeId, i) => {
      edges.push({
        id: `in-${t.id}-${i}`,
        source: placeId,
        target: t.id,
        style: { stroke: 'var(--edge)', strokeWidth: 1.5 },
        markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12, color: 'var(--edge)' },
      })
    })
    t.output.forEach((placeId, i) => {
      edges.push({
        id: `out-${t.id}-${i}`,
        source: t.id,
        target: placeId,
        style: { stroke: 'var(--edge)', strokeWidth: 1.5 },
        markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12, color: 'var(--edge)' },
      })
    })
  }

  return (
    <div className="petri-view">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.15 }}
        minZoom={0.15}
        maxZoom={2}
        nodesConnectable={false}
        proOptions={{ hideAttribution: true }}
        onNodeClick={(_, node) => {
          if (node.type === 'pl-node') {
            selectPetriPlace(node.id)
          } else if (node.type === 'pt-node') {
            // During the simulation a click on an enabled transition fires it;
            // otherwise clicks only select (the inspector edits the arcs).
            if (sim.running && enabled.has(node.id)) petriFire(node.id)
            else selectPetriTransition(node.id)
          }
        }}
        onNodeDragStop={(_, node) => {
          if (node.type === 'pl-node') {
            setPetriPlacePosition(node.id, node.position)
          }
        }}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>

      <div className="petri-legend">
        <div className="row"><span className="lg-place" /> place = condition <span className="lg-place double" /> end place</div>
        <div className="row"><span className="lg-trans" /> transition = event <span className="lg-token" /> token{sim.running ? 's = current marking' : ' = initial marking'}</div>
        <div className="row hint">
          {sim.running
            ? 'Simulation running — green transitions are enabled; click one to fire it (or use the Simulate tab).'
            : 'Edit: drag places, click nodes for the inspector. Arcs are checkbox lists in the inspector.'}
        </div>
      </div>
    </div>
  )
}

export function PetriCanvas() {
  return (
    <ReactFlowProvider>
      <PetriCanvasInner />
    </ReactFlowProvider>
  )
}
