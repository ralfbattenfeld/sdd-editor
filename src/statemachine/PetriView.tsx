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
import type { Node, Edge, NodeProps } from '@xyflow/react'
import { useSdd } from '../store'
import { severityByTarget } from '../validation'
import { buildPetriNet } from '../petri'
import { defaultStartStateId } from '../simulation'
import type { Severity } from '../types'

/**
 * The Petri view of chapter 5 — the derived net (src/petri.ts) rendered as
 * React Flow: places are circles (double ring = final), transitions are bars,
 * and the *token* sits on the place of the current marking.
 *
 * The token is live: while the simulation runs (Simulate tab) it sits on the
 * simulated state and moves with every event; when idle it previews the
 * initial marking. That is the point of the view — stepping through a process
 * and watching the marking move makes concurrency and synchronization visible
 * in a way the single-token state walk hides.
 *
 * Read-only: clicking a place/transition selects it in the store (the
 * inspector and the table pick it up); editing stays in the state-machine
 * canvas, table or inspector — the net is always derived, never stored.
 */

interface PlaceData {
  name: string
  description: string
  final: boolean
  marked: boolean
  /** True while a simulation runs — the token is the simulated state. */
  live: boolean
  severity: Severity | null
}

interface TransitionData {
  label: string
  trigger: string
  entry: boolean
  /** The transition that fired last in the running simulation. */
  fired: boolean
  severity: Severity | null
}

function PlaceNodeView({ data, selected }: NodeProps) {
  const d = data as unknown as PlaceData
  return (
    <div
      className={`petri-place${d.final ? ' final' : ''}${d.severity === 'error' ? ' sev-error' : d.severity === 'warning' ? ' sev-warning' : ''}${selected ? ' selected' : ''}`}
      title={d.description || d.name}
    >
      <Handle type="target" position={Position.Left} />
      {d.marked && <span className={`petri-token${d.live ? ' live' : ''}`} title="token — current marking" />}
      <span className="petri-place-name">{d.name}</span>
      <Handle type="source" position={Position.Right} />
    </div>
  )
}

function TransitionNodeView({ data, selected }: NodeProps) {
  const d = data as unknown as TransitionData
  return (
    <div
      className={`petri-trans${d.fired ? ' fired' : ''}${d.severity === 'error' ? ' sev-error' : d.severity === 'warning' ? ' sev-warning' : ''}${selected ? ' selected' : ''}`}
      title={d.trigger || d.label}
    >
      {d.entry && <span className="petri-start-dot" title="entry transition ([*])" />}
      {!d.entry && <Handle type="target" position={Position.Left} />}
      <Handle type="source" position={Position.Right} />
      <span className="petri-trans-label">
        <span className="petri-tid">{d.label}</span>
        {d.trigger}
      </span>
    </div>
  )
}

const nodeTypes = { place: PlaceNodeView, 'petri-transition': TransitionNodeView }

function PetriViewInner() {
  const machine = useSdd(s => s.doc.machine)
  const issues = useSdd(s => s.issues)
  const sim = useSdd(s => s.sim)
  const selectedStateId = useSdd(s => s.selectedStateId)
  const selectedTransitionId = useSdd(s => s.selectedTransitionId)
  const selectState = useSdd(s => s.selectState)
  const selectTransition = useSdd(s => s.selectTransition)

  const net = useMemo(() => buildPetriNet(machine), [machine])
  const sev = useMemo(() => severityByTarget(issues), [issues])

  // The marking: the simulated state while running, the initial mark otherwise.
  const markedStateId = sim.running && sim.currentStateId ? sim.currentStateId : defaultStartStateId(machine)

  const nodes: Node[] = [
    ...net.places.map(p => ({
      id: p.id,
      type: 'place',
      position: p.position,
      selected: p.stateId === selectedStateId,
      data: {
        name: p.name,
        description: p.description,
        final: p.final,
        marked: p.stateId === markedStateId,
        live: sim.running,
        severity: sev.states.get(p.stateId) ?? null,
      } satisfies PlaceData,
    })),
    ...net.transitions.map(t => ({
      id: t.id,
      type: 'petri-transition',
      position: t.position,
      selected: t.transitionId === selectedTransitionId,
      data: {
        label: t.label,
        trigger: t.trigger,
        entry: t.entry,
        fired: sim.running && t.transitionId === sim.lastTransitionId,
        severity: sev.transitions.get(t.transitionId) ?? null,
      } satisfies TransitionData,
    })),
  ]

  const edges: Edge[] = net.arcs.map(a => ({
    id: a.id,
    source: a.source,
    target: a.target,
    type: 'default',
    style: { stroke: 'var(--edge)', strokeWidth: 1.5 },
    markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12, color: 'var(--edge)' },
  }))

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
          if (node.type === 'place') {
            const stateId = node.id.slice(3) // 'pl-<stateId>'
            selectState(stateId)
          } else if (node.type === 'petri-transition') {
            selectTransition(node.id.slice(3)) // 'pt-<transitionId>'
          }
        }}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>

      <div className="petri-legend">
        <div className="row"><span className="lg-place" /> place = state <span className="lg-place double" /> final</div>
        <div className="row"><span className="lg-trans" /> transition = event <span className="lg-start" /> entry ([*])</div>
        <div className="row"><span className="lg-token" /> token = current marking</div>
        <div className="row hint">
          {sim.running
            ? 'Simulation running — the token moves with every event (Simulate tab).'
            : 'Preview of the initial marking — start the simulation (Simulate tab) to move the token.'}
        </div>
      </div>
    </div>
  )
}

export function PetriView() {
  return (
    <ReactFlowProvider>
      <PetriViewInner />
    </ReactFlowProvider>
  )
}
