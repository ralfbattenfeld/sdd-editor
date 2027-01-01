import { useEffect, useMemo } from 'react'
import type { MouseEvent } from 'react'
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Handle,
  PanOnScrollMode,
  Position,
  MarkerType,
} from '@xyflow/react'
import type { Node, Edge, NodeProps } from '@xyflow/react'
import { useSdd } from './store'
import { buildCouplingGraph } from './coupling'
import type { CouplingKind } from './coupling'
import type { IssueSeverity } from './types'

/**
 * The coupling map — the whole document as one graph: functional rules, use
 * cases, sequence diagrams and the state machine's transitions, wired by the
 * reference columns between them. Green wires are valid references; red dashed
 * wires name an entity that does not exist and end in a red stub. Node colors
 * mirror the verification (red error, amber warning, blue info chips, green
 * otherwise). Clicking a node jumps to the chapter where it is edited.
 */

interface CplData {
  kind: CouplingKind
  label: string
  title: string
  sub: string
  severity: IssueSeverity | null
  notes: string[]
}

function CouplingNodeView({ data, selected }: NodeProps) {
  const d = data as unknown as CplData

  if (d.kind === 'header') {
    return <div className="cpl-header-node">{d.label}</div>
  }

  const sevClass = d.kind === 'missing' ? ' missing' : d.severity === 'error' ? ' sev-error' : d.severity === 'warning' ? ' sev-warning' : ''

  return (
    <div className={`cpl-node${sevClass}${selected ? ' selected' : ''}`}>
      {/* Handle sides follow the layout: rules column left, use cases center,
          diagrams right, transitions in the band below. */}
      {d.kind === 'usecase' && (
        <>
          <Handle type="source" id="out-rule" position={Position.Left} />
          <Handle type="target" id="in-diag" position={Position.Right} />
          <Handle type="target" id="in-tr" position={Position.Bottom} />
        </>
      )}
      {d.kind === 'rule' && <Handle type="target" id="in-uc" position={Position.Right} />}
      {d.kind === 'diagram' && <Handle type="source" id="out-uc" position={Position.Left} />}
      {d.kind === 'transition' && <Handle type="source" id="out-uc" position={Position.Top} />}
      {d.kind === 'missing' && (
        <>
          <Handle type="target" id="in-missing" position={Position.Bottom} />
          <Handle type="target" id="in-missing-side" position={Position.Right} />
        </>
      )}
      <div className="cpl-label">{d.label}</div>
      {d.title && <div className="cpl-title" title={d.title}>{d.title}</div>}
      {d.sub && <div className="cpl-sub">{d.sub}</div>}
      {d.notes.length > 0 && (
        <div className="cpl-notes">
          {d.notes.map(note => (
            <span key={note} className="cpl-chip">{note}</span>
          ))}
        </div>
      )}
    </div>
  )
}

const nodeTypes = {
  header: CouplingNodeView,
  rule: CouplingNodeView,
  usecase: CouplingNodeView,
  diagram: CouplingNodeView,
  transition: CouplingNodeView,
  missing: CouplingNodeView,
}

const EDGE_STYLE = {
  valid: { stroke: '#16a34a', strokeWidth: 2 },
  dangling: { stroke: '#e5484d', strokeWidth: 2, strokeDasharray: '6 4' },
}
const EDGE_MARKER = {
  valid: { type: MarkerType.ArrowClosed, color: '#16a34a', width: 16, height: 16 },
  dangling: { type: MarkerType.ArrowClosed, color: '#e5484d', width: 16, height: 16 },
}

export function CouplingMap({ onClose, onOpenCheck }: { onClose: () => void; onOpenCheck: () => void }) {
  const doc = useSdd(s => s.doc)
  const issues = useSdd(s => s.issues)
  const setChapter = useSdd(s => s.setChapter)
  const selectTransition = useSdd(s => s.selectTransition)

  const graph = useMemo(() => buildCouplingGraph(doc, issues), [doc, issues])

  // Escape closes the map — it is an overlay, not a chapter.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const errorCount = issues.filter(i => i.severity === 'error').length
  const warningCount = issues.filter(i => i.severity === 'warning').length
  const infoCount = issues.filter(i => i.severity === 'info').length

  const rfNodes: Node[] = graph.nodes.map(n => ({
    id: n.id,
    position: n.position,
    type: n.kind,
    data: n as unknown as Record<string, unknown>,
    draggable: n.kind !== 'header',
    selectable: n.kind !== 'header',
  }))

  const rfEdges: Edge[] = graph.edges.map(e => ({
    id: e.id,
    source: e.source,
    target: e.target,
    sourceHandle: e.sourceHandle ?? null,
    targetHandle: e.targetHandle ?? null,
    style: EDGE_STYLE[e.status],
    markerEnd: EDGE_MARKER[e.status],
  }))

  const onNodeClick = (_: MouseEvent, node: Node) => {
    const data = node.data as unknown as CplData & { target?: { chapter: 'usecases' | 'rules' | 'sequences' | 'statemachine'; transitionId?: string } }
    if (node.type === 'missing') {
      // A stub means "this reference dangles" — open the document check.
      onOpenCheck()
      return
    }
    if (!data.target) return
    if (data.target.transitionId) selectTransition(data.target.transitionId)
    setChapter(data.target.chapter)
    onClose()
  }

  return (
    <div className="cpl-overlay" role="dialog" aria-label="Coupling map">
      <div className="cpl-head">
        <h2>🗺 Coupling map</h2>
        <div className="cpl-legend">
          <span><span className="swatch" /> valid reference</span>
          <span><span className="swatch dangling" /> dangling → missing entity</span>
          <span><span className="dot" style={{ background: '#16a34a' }} /> consistent</span>
          <span><span className="dot" style={{ background: '#f59e0b' }} /> warning</span>
          <span><span className="dot" style={{ background: '#e5484d' }} /> error</span>
          <span><span className="cpl-chip">note</span> info</span>
          <span className="hint">click a node to jump to its chapter · scroll pans · Ctrl/⌘+scroll zooms</span>
        </div>
        <span className="spacer" />
        <span className="hint">
          {errorCount > 0 && `${errorCount} error${errorCount > 1 ? 's' : ''} · `}
          {warningCount > 0 && `${warningCount} warning${warningCount > 1 ? 's' : ''} · `}
          {infoCount} info
        </span>
        <button onClick={onClose} aria-label="Close coupling map">✕ Close</button>
      </div>
      <div className="cpl-canvas">
        <ReactFlow
          nodes={rfNodes}
          edges={rfEdges}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.12 }}
          // A big document (a dozen rules and up per column) grows the graph
          // beyond any screen: fitView would shrink it to a thumbnail, so the
          // zoom is floored at a size where the nodes stay recognizable —
          // the minimap carries the overview, the canvas the readable view.
          minZoom={0.5}
          maxZoom={1.5}
          // The wheel scrolls the map (free = both axes); Ctrl/⌘+wheel and
          // trackpad pinch zoom — see zoomActivationKeyCode / zoomOnPinch.
          panOnScroll
          panOnScrollMode={PanOnScrollMode.Free}
          nodesConnectable={false}
          proOptions={{ hideAttribution: true }}
          onNodeClick={onNodeClick}
        >
          <Background variant={BackgroundVariant.Dots} gap={24} size={1} />
          <Controls showInteractive={false} />
          <MiniMap pannable zoomable />
        </ReactFlow>
      </div>
    </div>
  )
}
