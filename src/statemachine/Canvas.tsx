import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Handle,
  Position,
  MarkerType,
  useReactFlow,
  applyNodeChanges,
  applyEdgeChanges,
} from '@xyflow/react'
import type { Node, Edge, NodeChange, EdgeChange, Connection, NodeProps } from '@xyflow/react'
import { useSdd } from '../store'
import { severityByTarget } from '../validation'
import { autoLayoutPositions } from '../layout'
import { START_ID, transitionLabel } from '../types'
import type { Severity } from '../types'

interface StateData {
  name: string
  description: string
  initial: boolean
  final: boolean
  severity: Severity | null
  /** The simulation token sits here. */
  simCurrent: boolean
}

type SmNode = Node<{ name: string; description: string; initial: boolean; final: boolean; severity: Severity | null; simCurrent: boolean }>

function StateNodeView({ data, selected }: NodeProps) {
  const d = data as unknown as StateData
  return (
    <div className={`state-node sev-${d.severity ?? 'none'}${selected ? ' selected' : ''}${d.simCurrent ? ' sim-current' : ''}`}>
      <Handle type="target" position={Position.Left} />
      <div className="state-node-head">
        {d.initial && <span className="badge-initial" title="initial state">initial</span>}
        {d.final && <span className="badge-final" title="final state">final</span>}
      </div>
      <div className="state-node-name">{d.name}</div>
      {d.description && <div className="state-node-desc">{d.description}</div>}
      <Handle type="source" position={Position.Right} />
    </div>
  )
}

function StartNodeView() {
  return (
    <div className="start-node" title="start ([*])">
      <Handle type="source" position={Position.Right} />
    </div>
  )
}

const nodeTypes = { state: StateNodeView, start: StartNodeView }

function CanvasInner() {
  const machine = useSdd(s => s.doc.machine)
  const issues = useSdd(s => s.issues)
  const selectedStateId = useSdd(s => s.selectedStateId)
  const selectedTransitionId = useSdd(s => s.selectedTransitionId)
  const focus = useSdd(s => s.focus)
  const selectState = useSdd(s => s.selectState)
  const selectTransition = useSdd(s => s.selectTransition)
  const removeState = useSdd(s => s.removeState)
  const removeTransition = useSdd(s => s.removeTransition)
  const addTransition = useSdd(s => s.addTransition)
  const setPosition = useSdd(s => s.setPosition)
  const applyLayout = useSdd(s => s.applyLayout)
  const sim = useSdd(s => s.sim)

  const sev = useMemo(() => severityByTarget(issues), [issues])

  // The model is the source of truth; these are the rendered views.
  const [nodes, setNodes] = useState<SmNode[]>([])
  const [edges, setEdges] = useState<Edge[]>([])
  const nodesRef = useRef<SmNode[]>(nodes)
  nodesRef.current = nodes

  // Rebuild state nodes whenever the model changes (positions live in the model).
  useEffect(() => {
    const stateNodes: SmNode[] = machine.states.map(s => ({
      id: s.id,
      type: 'state',
      position: s.position,
      selected: s.id === selectedStateId,
      data: {
        name: s.name,
        description: s.description,
        initial: s.initial,
        final: s.final,
        severity: sev.states.get(s.id) ?? null,
        simCurrent: sim.running && s.id === sim.currentStateId,
      },
    }))
    if (machine.transitions.some(t => t.source === START_ID)) {
      const anchor = stateNodes[0]
      stateNodes.unshift({
        id: START_ID,
        type: 'start',
        position: anchor ? { x: anchor.position.x - 170, y: anchor.position.y + 46 } : { x: 0, y: 0 },
        selectable: false,
        data: { name: '', description: '', initial: false, final: false, severity: null, simCurrent: false },
      })
    }
    setNodes(stateNodes)
  }, [machine, sev, selectedStateId, sim.running, sim.currentStateId])

  // Rebuild edges from the transitions.
  useEffect(() => {
    setEdges(machine.transitions.map(t => {
      const severity = sev.transitions.get(t.id) ?? null
      const classes: string[] = []
      if (severity === 'error') classes.push('edge-error')
      else if (severity === 'warning') classes.push('edge-warning')
      if (sim.running) {
        if (t.id === sim.lastTransitionId) classes.push('edge-sim-last')
        else if (t.source !== sim.currentStateId) classes.push('edge-dimmed')
      }
      return {
        id: t.id,
        source: t.source,
        target: t.target,
        type: 'default',
        label: transitionLabel(t) || undefined,
        selected: t.id === selectedTransitionId,
        className: classes.length > 0 ? classes.join(' ') : undefined,
        markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18, color: 'var(--text-3)' },
        labelStyle: { fontSize: 11, fill: 'var(--text-2)' },
        labelBgStyle: { fill: 'var(--surface)', fillOpacity: 0.92 },
      }
    }))
  }, [machine, sev, selectedTransitionId, sim.running, sim.currentStateId, sim.lastTransitionId])

  const onNodesChange = useCallback((changes: NodeChange<SmNode>[]) => {
    for (const change of changes) {
      if (change.type === 'remove') {
        removeState(change.id)
      } else if (change.type === 'position' && change.position && change.dragging === false) {
        setPosition(change.id, change.position)
      } else if (change.type === 'select' && change.selected && change.id !== START_ID) {
        selectState(change.id)
        selectTransition(null)
      }
    }
    setNodes(ns => applyNodeChanges(changes, ns))
  }, [removeState, setPosition, selectState, selectTransition])

  const onEdgesChange = useCallback((changes: EdgeChange<Edge>[]) => {
    for (const change of changes) {
      if (change.type === 'remove') {
        removeTransition(change.id)
      } else if (change.type === 'select' && change.selected) {
        selectTransition(change.id)
        selectState(null)
      }
    }
    setEdges(es => applyEdgeChanges(changes, es))
  }, [removeTransition, selectTransition, selectState])

  const onConnect = useCallback((connection: Connection) => {
    if (connection.source && connection.target) {
      addTransition({ source: connection.source, target: connection.target })
    }
  }, [addTransition])

  const onPaneClick = useCallback(() => {
    selectState(null)
    selectTransition(null)
  }, [selectState, selectTransition])

  // Center the view on an element referenced by a verification issue.
  const { setCenter, fitView } = useReactFlow()
  const focusTs = focus?.ts
  useEffect(() => {
    if (!focus) return
    if (focus.kind === 'state') {
      const node = nodesRef.current.find(n => n.id === focus.id)
      if (node) setCenter(node.position.x + 100, node.position.y + 40, { zoom: 1.1, duration: 400 })
    } else {
      const transition = machine.transitions.find(t => t.id === focus.id)
      if (transition) {
        const from = nodesRef.current.find(n => n.id === transition.source)
        const to = nodesRef.current.find(n => n.id === transition.target)
        if (from && to) {
          setCenter((from.position.x + to.position.x) / 2 + 90, (from.position.y + to.position.y) / 2 + 40, { zoom: 1.0, duration: 400 })
        }
      }
    }
    // Only re-center when a new focus request arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTs])

  // Fit once after the first nodes have rendered.
  const didFit = useRef(false)
  useEffect(() => {
    if (!didFit.current && nodes.length > 0) {
      didFit.current = true
      fitView({ padding: 0.25, duration: 250 })
    }
  }, [nodes, fitView])

  // Arrange states left-to-right by their depth from the initial state.
  const onAutoLayout = useCallback(() => {
    applyLayout(autoLayoutPositions(machine))
  }, [machine, applyLayout])

  return (
    <div className="canvas-wrap">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onPaneClick={onPaneClick}
        minZoom={0.15}
        maxZoom={2.5}
        deleteKeyCode={null}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} />
        <Controls showInteractive={false} />
        <MiniMap
          pannable
          zoomable
          nodeColor={n => {
            if (n.type === 'start') return 'var(--node-border)'
            const d = n.data as unknown as StateData
            return d.severity === 'error' ? 'var(--danger)' : d.severity === 'warning' ? 'var(--warn)' : 'var(--accent-bright)'
          }}
        />
      </ReactFlow>
      <div className="canvas-floating">
        <button onClick={onAutoLayout} title="Arrange states left-to-right by depth">Auto layout</button>
      </div>
      <div className="canvas-hint">
        Drag from a state's right handle onto another state to create a transition · click a state or edge to edit it in the Inspector
      </div>
    </div>
  )
}

export function StateMachineCanvas() {
  return (
    <ReactFlowProvider>
      <CanvasInner />
    </ReactFlowProvider>
  )
}