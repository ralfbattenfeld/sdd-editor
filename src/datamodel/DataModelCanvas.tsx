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
import type { DataModelCardinality, DataModelAttribute, IssueSeverity } from '../types'

/**
 * The chapter-2 canvas: the logical data model as React Flow.
 *
 * Entities are boxes listing their attributes (name, type, and the column
 * settings as badges: PK / FK / NN / UQ / INC), relationships are edges
 * labeled with their cardinality (N:1, 1:N, 1:1, N:M) — click an entity or an
 * edge to edit it in the inspector below. The FK badge marks the endpoint
 * column a directional relationship hangs on (the many side; for one-to-one
 * the second endpoint, the DBML convention).
 *
 * Verification colors the boxes: an entity whose attributes (or the entity
 * itself) carry an error/warning issue gets the matching border, so the
 * document check and the canvas agree at a glance.
 */

interface EntityData {
  name: string
  note: string
  attributes: { id: string; name: string; type: string; badges: string[]; note: string }[]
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

function EntityNodeView({ data, selected }: NodeProps) {
  const d = data as unknown as EntityData
  return (
    <div
      className={`dm-entity${d.severity === 'error' ? ' sev-error' : d.severity === 'warning' ? ' sev-warning' : ''}${selected ? ' selected' : ''}`}
      title={d.note || d.name}
    >
      <Handle type="target" position={Position.Left} />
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
      <Handle type="source" position={Position.Right} />
    </div>
  )
}

const nodeTypes = { 'dm-entity': EntityNodeView }

function DataModelCanvasInner() {
  const datamodel = useSdd(s => s.doc.datamodel)
  const issues = useSdd(s => s.issues)
  const selectedEntityId = useSdd(s => s.selectedEntityId)
  const selectedRelationshipId = useSdd(s => s.selectedRelationshipId)
  const selectEntity = useSdd(s => s.selectEntity)
  const selectRelationship = useSdd(s => s.selectRelationship)
  const setEntityPosition = useSdd(s => s.setEntityPosition)

  // Worst severity per entity / relationship id, from the chapter-2 issues.
  // Attribute issues carry their owning entity's id too, so they color the box.
  const severityByEntity = useMemo(() => {
    const map = new Map<string, IssueSeverity>()
    const bump = (id: string, severity: IssueSeverity) => {
      const current = map.get(id)
      if (!current || WORSE[severity] > WORSE[current]) map.set(id, severity)
    }
    for (const issue of issues) {
      if (issue.chapter !== 'datamodel' || issue.severity === 'info') continue
      for (const id of issue.targetIds ?? []) {
        if (datamodel.entities.some(e => e.id === id)) bump(id, issue.severity)
      }
    }
    return map
  }, [issues, datamodel.entities])

  const severityByRelationship = useMemo(() => {
    const map = new Map<string, IssueSeverity>()
    for (const issue of issues) {
      if (issue.chapter !== 'datamodel' || issue.severity === 'info') continue
      for (const id of issue.targetIds ?? []) {
        if (datamodel.relationships.some(r => r.id === id)) {
          const current = map.get(id)
          if (!current || WORSE[issue.severity] > WORSE[current]) map.set(id, issue.severity)
        }
      }
    }
    return map
  }, [issues, datamodel.relationships])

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

  const nodes: Node[] = datamodel.entities.map(entity => ({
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
      severity: severityByEntity.get(entity.id) ?? null,
    } satisfies EntityData,
  }))

  const edges: Edge[] = datamodel.relationships
    .filter(rel => datamodel.entities.some(e => e.id === rel.fromEntity) && datamodel.entities.some(e => e.id === rel.toEntity))
    .map(rel => {
      const severity = severityByRelationship.get(rel.id) ?? null
      const selected = rel.id === selectedRelationshipId
      return {
        id: rel.id,
        source: rel.fromEntity,
        target: rel.toEntity,
        label: CARDINALITY_LABEL[rel.cardinality],
        labelStyle: { fontSize: 11, fontWeight: 700, fill: selected ? '#1d4ed8' : '#475569' },
        labelBgStyle: { fill: '#ffffff', fillOpacity: 0.9 },
        labelBgPadding: [4, 2] as [number, number],
        labelBgBorderRadius: 4,
        style: {
          stroke: severity === 'error' ? '#e5484d' : selected ? '#1d4ed8' : '#94a3b8',
          strokeWidth: selected ? 2.5 : 1.5,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 12,
          height: 12,
          color: severity === 'error' ? '#e5484d' : selected ? '#1d4ed8' : '#94a3b8',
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
        onNodeClick={(_, node) => selectEntity(node.id)}
        onEdgeClick={(_, edge) => selectRelationship(edge.id)}
        onPaneClick={() => { selectEntity(null); selectRelationship(null) }}
        onNodeDragStop={(_, node) => setEntityPosition(node.id, node.position)}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>

      <div className="dm-legend">
        <div className="row">
          <span className="dm-badge dm-badge-pk">PK</span> primary key
          <span className="dm-badge dm-badge-fk">FK</span> foreign key
          <span className="dm-badge dm-badge-nn">NN</span> not null
          <span className="dm-badge dm-badge-uq">UQ</span> unique
          <span className="dm-badge dm-badge-inc">INC</span> increment
        </div>
        <div className="row hint">
          Edit: drag entities, click a box or an edge for the inspector. Relationships connect columns —
          the FK column is created (or reused) automatically when you add one.
        </div>
      </div>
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
