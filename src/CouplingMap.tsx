import { useEffect, useMemo, useRef } from 'react'
import type { MouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Handle,
  PanOnScrollMode,
  Position,
  MarkerType,
  useReactFlow,
  useStore,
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
  valid: { stroke: 'var(--ok)', strokeWidth: 2 },
  dangling: { stroke: 'var(--danger)', strokeWidth: 2, strokeDasharray: '6 4' },
}
const EDGE_MARKER = {
  valid: { type: MarkerType.ArrowClosed, color: 'var(--ok)', width: 16, height: 16 },
  dangling: { type: MarkerType.ArrowClosed, color: 'var(--danger)', width: 16, height: 16 },
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

/**
 * Scrollbar geometry for one axis of the map: the graph's content on screen,
 * how big the thumb is (the visible fraction of the content) and where the
 * content sits on the scroll range (u = 0 shows the content's start edge,
 * u = 1 its end edge). `tMin`/`tMax` are the viewport translate the thumb
 * maps onto, so dragging the thumb is a plain lerp between them.
 */
export function axisGeometry(origin: number, size: number, t: number, z: number, view: number) {
  const span = size * z
  if (view <= 0 || span <= 0 || span <= view) {
    // Everything fits on this axis (or nothing is measured yet) — no scrolling.
    return { visible: false, sizeFrac: 1, u: 0, tMin: t, tMax: t }
  }
  const tMax = -origin * z // content's start edge at the viewport's start edge
  const tMin = view - (origin + size) * z // content's end edge at the viewport's end edge
  return { visible: true, sizeFrac: view / span, u: clamp01((tMax - t) / (tMax - tMin)), tMin, tMax }
}

/**
 * The graph's extent in graph coordinates: every node's position plus its
 * measured size. Computed here rather than via getNodesBounds, which warns
 * in development unless a nodeLookup is handed to it.
 */
function nodesBounds(nodes: Node[]) {
  if (nodes.length === 0) return { x: 0, y: 0, width: 0, height: 0 }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const n of nodes) {
    const w = n.measured?.width ?? 0
    const h = n.measured?.height ?? 0
    minX = Math.min(minX, n.position.x)
    minY = Math.min(minY, n.position.y)
    maxX = Math.max(maxX, n.position.x + w)
    maxY = Math.max(maxY, n.position.y + h)
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

/** Both axes' geometry from the live React Flow store: content bounds, transform, viewport size. */
function useMapGeometry() {
  const nodes = useStore(s => s.nodes)
  const transform = useStore(s => s.transform)
  const width = useStore(s => s.width)
  const height = useStore(s => s.height)
  return useMemo(() => {
    const bounds = nodesBounds(nodes)
    const [tx, ty, tz] = transform
    return {
      horizontal: axisGeometry(bounds.x, bounds.width, tx, tz, width),
      vertical: axisGeometry(bounds.y, bounds.height, ty, tz, height),
    }
  }, [nodes, transform, width, height])
}

/**
 * A real scroll bar for one axis of the map: drag the thumb (or click the
 * track) to move the viewport. The thumb's position mirrors the live
 * viewport transform, so wheel-panning and node dragging keep it in sync.
 */
function ViewportScrollbar({ orientation, geometry, onTranslate }: {
  orientation: 'horizontal' | 'vertical'
  geometry: ReturnType<typeof axisGeometry>
  onTranslate: (t: number) => void
}) {
  const trackRef = useRef<HTMLDivElement>(null)
  const thumbRef = useRef<HTMLDivElement>(null)

  const beginPointer = (event: ReactPointerEvent, jumpU?: number) => {
    const track = trackRef.current
    if (!track || !geometry.visible) return
    event.preventDefault()
    const rect = track.getBoundingClientRect()
    const trackPx = orientation === 'vertical' ? rect.height : rect.width
    const travelPx = trackPx * (1 - geometry.sizeFrac)
    const startPointer = orientation === 'vertical' ? event.clientY : event.clientX
    const startU = jumpU ?? geometry.u
    const apply = (u: number) => onTranslate(geometry.tMax - u * (geometry.tMax - geometry.tMin))
    if (jumpU !== undefined) apply(jumpU)
    const move = (ev: globalThis.PointerEvent) => {
      const current = orientation === 'vertical' ? ev.clientY : ev.clientX
      apply(clamp01(startU + (current - startPointer) / (travelPx || 1)))
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const onTrackPointerDown = (event: ReactPointerEvent) => {
    const track = trackRef.current
    if (!track || !geometry.visible) return
    // A press on the track (not the thumb) jumps the view there first, then
    // the drag continues from the new position.
    if (event.target !== thumbRef.current) {
      const rect = track.getBoundingClientRect()
      const trackPx = orientation === 'vertical' ? rect.height : rect.width
      const thumbPx = geometry.sizeFrac * trackPx
      const pos = (orientation === 'vertical' ? event.clientY : event.clientX)
        - (orientation === 'vertical' ? rect.top : rect.left)
      beginPointer(event, clamp01((pos - thumbPx / 2) / ((trackPx - thumbPx) || 1)))
      return
    }
    beginPointer(event)
  }

  const fraction = geometry.visible ? geometry : null
  const thumbStyle = fraction && (orientation === 'vertical'
    ? { top: `${fraction.u * (1 - fraction.sizeFrac) * 100}%`, height: `${fraction.sizeFrac * 100}%` }
    : { left: `${fraction.u * (1 - fraction.sizeFrac) * 100}%`, width: `${fraction.sizeFrac * 100}%` })

  return (
    <div
      ref={trackRef}
      className={`cpl-sb cpl-sb-${orientation === 'vertical' ? 'v' : 'h'}${geometry.visible ? '' : ' cpl-sb-idle'}`}
      onPointerDown={onTrackPointerDown}
      role="scrollbar"
      aria-orientation={orientation}
      aria-valuenow={geometry.visible ? Math.round(geometry.u * 100) : undefined}
    >
      {thumbStyle && <div ref={thumbRef} className="cpl-sb-thumb" style={thumbStyle} />}
    </div>
  )
}

/** The map's scroll bar for one axis, wired to the React Flow viewport. */
function MapScrollbar({ orientation }: { orientation: 'horizontal' | 'vertical' }) {
  const geometry = useMapGeometry()[orientation]
  const { getViewport, setViewport } = useReactFlow()
  const onTranslate = (t: number) => {
    const vp = getViewport()
    setViewport(orientation === 'vertical' ? { x: vp.x, y: t, zoom: vp.zoom } : { x: t, y: vp.y, zoom: vp.zoom })
  }
  return <ViewportScrollbar orientation={orientation} geometry={geometry} onTranslate={onTranslate} />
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
          <span><span className="dot" style={{ background: 'var(--ok)' }} /> consistent</span>
          <span><span className="dot" style={{ background: 'var(--warn)' }} /> warning</span>
          <span><span className="dot" style={{ background: 'var(--danger)' }} /> error</span>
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
        {/* The provider lets the scroll bars below read and steer the map's
            viewport; they sit as layout siblings of the canvas, so they never
            overlap the minimap or the controls. */}
        <ReactFlowProvider>
          <div className="cpl-map-main">
            <div className="cpl-flow">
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
            <MapScrollbar orientation="vertical" />
          </div>
          <MapScrollbar orientation="horizontal" />
        </ReactFlowProvider>
      </div>
    </div>
  )
}
