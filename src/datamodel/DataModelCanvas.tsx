import { useMemo, useState } from 'react'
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
import { dataModelEnumGridPos, useSdd } from '../store'
import type { DataModelCardinality, DataModelAttribute, IssueSeverity } from '../types'

/**
 * The chapter-2 canvas: the logical data model as React Flow.
 *
 * Entities are boxes listing their attributes (name, type, and the column
 * settings as badges: PK / FK / NN / UQ / INC); enums are violet boxes listing
 * their values; relationships are edges labeled with their cardinality
 * (N:1, 1:N, 1:1, N:M) — click an entity, an enum or an edge to edit it in
 * the inspector below. The FK badge marks the endpoint column a directional
 * relationship hangs on (the many side; for one-to-one the second endpoint,
 * the DBML convention).
 *
 * Verification colors the boxes: an entity, enum or relationship whose
 * attributes (or the item itself) carry an error/warning issue gets the
 * matching border, so the document check and the canvas agree at a glance.
 */

interface EntityData {
  name: string
  note: string
  attributes: { id: string; name: string; type: string; badges: string[]; note: string }[]
  severity: IssueSeverity | null
}

interface EnumData {
  name: string
  values: { id: string; name: string; note: string }[]
  severity: IssueSeverity | null
}

const WORSE: Record<IssueSeverity, number> = { info: 0, warning: 1, error: 2 }

/** The edge label of each cardinality, from the endpoints' view. */
export const CARDINALITY_LABEL: Record<DataModelCardinality, string> = {
  'many-to-one': 'N:1',
  'one-to-many': '1:N',
  'one-to-one': '1:1',
  'many-to-many': 'N:M',
}

/** The short badges of a column's DBML settings. */
function badgesOf(attr: DataModelAttribute, isFk: boolean): string[] {
  const badges: string[] = []
  if (attr.pk) badges.push('PK')
  if (isFk) badges.push('FK')
  if (attr.notNull) badges.push('NN')
  if (attr.unique) badges.push('UQ')
  if (attr.increment) badges.push('INC')
  return badges
}

/** A box's top-left corner, as stored on the entity's canvas position. */
interface BoxPos { x: number; y: number }

/**
 * The handles an edge uses between two boxes: every endpoint anchors on the
 * side facing its partner — right→left when the partner sits to the right
 * (a left-column table's line leaves rightwards), left→right when it sits to
 * the left (a rightmost table's line anchors leftwards), and bottom/top when
 * the boxes are stacked in the same column. The dominant axis decides, so a
 * diagonal pair still connects on the side that reads straight.
 */
export function edgeHandleSides(from: BoxPos, to: BoxPos): { source: string; target: string } {
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? { source: 's-r', target: 't-l' } : { source: 's-l', target: 't-r' }
  }
  return dy >= 0 ? { source: 's-b', target: 't-t' } : { source: 's-t', target: 't-b' }
}

function EntityNodeView({ data, selected }: NodeProps) {
  const d = data as unknown as EntityData
  return (
    <div
      className={`dm-entity${d.severity === 'error' ? ' sev-error' : d.severity === 'warning' ? ' sev-warning' : ''}${selected ? ' selected' : ''}`}
      title={d.note || d.name}
    >
      {/* One source and one target handle per side: an edge anchors on the
          side facing its partner (edgeHandleSides), so a relationship to a
          box on the left leaves leftwards instead of looping round the box. */}
      <Handle id="s-l" type="source" position={Position.Left} />
      <Handle id="s-r" type="source" position={Position.Right} />
      <Handle id="s-t" type="source" position={Position.Top} />
      <Handle id="s-b" type="source" position={Position.Bottom} />
      <Handle id="t-l" type="target" position={Position.Left} />
      <Handle id="t-r" type="target" position={Position.Right} />
      <Handle id="t-t" type="target" position={Position.Top} />
      <Handle id="t-b" type="target" position={Position.Bottom} />
      <div className="dm-entity-head">{d.name || '(unnamed)'}</div>
      {d.attributes.map(attr => (
        <div className="dm-attr-row" key={attr.id} title={attr.note || undefined}>
          <span className="dm-attr-name">{attr.name || '(unnamed)'}</span>
          <span className="dm-attr-type">{attr.type}</span>
          <span className="dm-attr-badges">
            {attr.badges.map(b => (
              <span key={b} className={`dm-badge dm-badge-${b.toLowerCase()}`}>{b}</span>
            ))}
          </span>
        </div>
      ))}
      {d.attributes.length === 0 && <div className="dm-attr-empty">no attributes yet</div>}
    </div>
  )
}

/** How many value rows an enum box shows before collapsing into "+n more". */
const ENUM_VALUE_ROWS = 5

function EnumNodeView({ data, selected }: NodeProps) {
  const d = data as unknown as EnumData
  const shown = d.values.slice(0, ENUM_VALUE_ROWS)
  const hidden = d.values.length - shown.length
  return (
    <div
      className={`dm-enum-node${d.severity === 'error' ? ' sev-error' : d.severity === 'warning' ? ' sev-warning' : ''}${selected ? ' selected' : ''}`}
      title={d.name}
    >
      <div className="dm-enum-node-head">
        <span className="dm-enum-node-name">{d.name || '(unnamed)'}</span>
        <span className="dm-enum-count" title={`${d.values.length} value${d.values.length === 1 ? '' : 's'}`}>{d.values.length}</span>
      </div>
      {shown.map(value => (
        <div className="dm-enum-node-value" key={value.id} title={value.note || undefined}>
          {value.name || '(unnamed)'}
        </div>
      ))}
      {d.values.length === 0 && <div className="dm-attr-empty">no values yet</div>}
      {hidden > 0 && (
        <div className="dm-enum-node-more">+{hidden} more value{hidden === 1 ? '' : 's'}</div>
      )}
    </div>
  )
}

const nodeTypes = { 'dm-entity': EntityNodeView, 'dm-enum': EnumNodeView }

function DataModelCanvasInner() {
  const datamodel = useSdd(s => s.doc.datamodel)
  const issues = useSdd(s => s.issues)
  const selectedEntityId = useSdd(s => s.selectedEntityId)
  const selectedRelationshipId = useSdd(s => s.selectedRelationshipId)
  const selectedEnumId = useSdd(s => s.selectedEnumId)
  const selectEntity = useSdd(s => s.selectEntity)
  const selectRelationship = useSdd(s => s.selectRelationship)
  const selectEnum = useSdd(s => s.selectEnum)
  const setEntityPosition = useSdd(s => s.setEntityPosition)
  const setEnumPosition = useSdd(s => s.setEnumPosition)
  const [legendOpen, setLegendOpen] = useState(false)

  // Worst severity per id (entities, enums, relationships), from the
  // chapter-2 issues. Attribute issues carry their owning entity's id too,
  // so they color the box.
  const severityById = useMemo(() => {
    const map = new Map<string, IssueSeverity>()
    const bump = (id: string, severity: IssueSeverity) => {
      const current = map.get(id)
      if (!current || WORSE[severity] > WORSE[current]) map.set(id, severity)
    }
    for (const issue of issues) {
      if (issue.chapter !== 'datamodel' || issue.severity === 'info') continue
      for (const id of issue.targetIds ?? []) {
        if (
          datamodel.entities.some(e => e.id === id)
          || datamodel.relationships.some(r => r.id === id)
          || datamodel.enums?.some(e => e.id === id)
        ) bump(id, issue.severity)
      }
    }
    return map
  }, [issues, datamodel])

  // The FK column of a directional relationship (the many side; one-to-one
  // hangs it on the second endpoint — the DBML convention).
  const fkAttrIds = useMemo(() => {
    const ids = new Set<string>()
    for (const rel of datamodel.relationships) {
      if (rel.cardinality === 'many-to-many') continue
      ids.add(rel.cardinality === 'many-to-one' ? rel.fromAttr : rel.toAttr)
    }
    return ids
  }, [datamodel.relationships])

  const nodes: Node[] = [
    ...datamodel.entities.map(entity => ({
      id: entity.id,
      type: 'dm-entity',
      position: entity.position,
      selected: entity.id === selectedEntityId,
      data: {
        name: entity.name,
        note: entity.note,
        attributes: entity.attributes.map(attr => ({
          id: attr.id,
          name: attr.name,
          type: attr.type,
          badges: badgesOf(attr, fkAttrIds.has(attr.id)),
          note: attr.note,
        })),
        severity: severityById.get(entity.id) ?? null,
      } satisfies EntityData,
    })),
    // Enums stand in their own grid column to the right of the entities; an
    // enum without a stored position (older documents, parsed imports) falls
    // back to the same deterministic slot the auto layout would give it.
    ...(datamodel.enums ?? []).map((enumDef, index) => ({
      id: enumDef.id,
      type: 'dm-enum',
      position: enumDef.position ?? dataModelEnumGridPos(index),
      selected: enumDef.id === selectedEnumId,
      data: {
        name: enumDef.name,
        values: enumDef.values.map(value => ({ id: value.id, name: value.name, note: value.note })),
        severity: severityById.get(enumDef.id) ?? null,
      } satisfies EnumData,
    })),
  ]

  const edges: Edge[] = datamodel.relationships
    .filter(rel => datamodel.entities.some(e => e.id === rel.fromEntity) && datamodel.entities.some(e => e.id === rel.toEntity))
    .map(rel => {
      const severity = severityById.get(rel.id) ?? null
      const selected = rel.id === selectedRelationshipId
      // The edge anchors on the side of each box facing its partner.
      const from = datamodel.entities.find(e => e.id === rel.fromEntity)!.position
      const to = datamodel.entities.find(e => e.id === rel.toEntity)!.position
      const sides = edgeHandleSides(from, to)
      return {
        id: rel.id,
        source: rel.fromEntity,
        target: rel.toEntity,
        sourceHandle: sides.source,
        targetHandle: sides.target,
        selected,
        label: CARDINALITY_LABEL[rel.cardinality],
        labelStyle: { fontSize: 11, fontWeight: 700, fill: selected ? 'var(--accent-text)' : 'var(--text-2)' },
        labelBgStyle: { fill: 'var(--surface)', fillOpacity: 0.9 },
        labelBgPadding: [4, 2] as [number, number],
        labelBgBorderRadius: 4,
        style: {
          stroke: severity === 'error' ? 'var(--danger)' : selected ? 'var(--accent)' : 'var(--edge)',
          strokeWidth: selected ? 2.5 : 1.5,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 12,
          height: 12,
          color: severity === 'error' ? 'var(--danger)' : selected ? 'var(--accent)' : 'var(--edge)',
        },
      }
    })

  return (
    <div className="dm-view">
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
          if (node.type === 'dm-enum') selectEnum(node.id)
          else selectEntity(node.id)
        }}
        onEdgeClick={(_, edge) => selectRelationship(edge.id)}
        onPaneClick={() => { selectEntity(null); selectRelationship(null); selectEnum(null) }}
        onNodeDragStop={(_, node) => {
          if (node.type === 'dm-enum') setEnumPosition(node.id, node.position)
          else setEntityPosition(node.id, node.position)
        }}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>

      {/* The legend is collapsed by default so it never covers a box on load;
          the chip expands it into the full badge reference + editing hints. */}
      {legendOpen ? (
        <div className="dm-legend">
          <button className="dm-legend-close" onClick={() => setLegendOpen(false)} aria-label="Collapse the legend" title="Collapse the legend">
            ✕
          </button>
          <div className="row">
            <span className="dm-badge dm-badge-pk">PK</span> primary key
            <span className="dm-badge dm-badge-fk">FK</span> foreign key
            <span className="dm-badge dm-badge-nn">NN</span> not null
            <span className="dm-badge dm-badge-uq">UQ</span> unique
            <span className="dm-badge dm-badge-inc">INC</span> increment
          </div>
          <div className="row hint">
            Edit: drag entities and enums, drag the background to pan, scroll to zoom, click a box or an
            edge for the inspector. Relationships connect columns — the FK column is created (or reused)
            automatically when you add one.
          </div>
        </div>
      ) : (
        <button
          className="dm-legend-toggle"
          onClick={() => setLegendOpen(true)}
          title="Show the badge legend and the editing hints"
        >
          Legend
        </button>
      )}
    </div>
  )
}

export function DataModelCanvas() {
  return (
    <ReactFlowProvider>
      <DataModelCanvasInner />
    </ReactFlowProvider>
  )
}
