import { useSdd } from '../store'
import type { DataModelCardinality, DataModelAttribute } from '../types'
import { EnumEditor } from './DataModelEnumsPanel'

/**
 * The chapter-2 inspector: the structured editing surface of the data model.
 *
 * Selecting an entity on the canvas (or a relationship edge) opens its form
 * here — the DBML column settings (pk / not null / unique / increment /
 * default / note) are plain fields, not markup, so a business analyst never
 * touches the interchange format. Adding a relationship offers the four
 * cardinalities and re-picks endpoint columns when an entity changes; the FK
 * column itself is created by the store (reusing `<entity>_id` when it
 * exists), never typed by hand.
 */

const CARDINALITIES: { value: DataModelCardinality; label: string }[] = [
  { value: 'many-to-one', label: 'many-to-one (N:1) — the from side is many' },
  { value: 'one-to-many', label: 'one-to-many (1:N) — the to side is many' },
  { value: 'one-to-one', label: 'one-to-one (1:1)' },
  { value: 'many-to-many', label: 'many-to-many (N:M) — junction table in the physical design' },
]

function AttributeEditor({ attr, index, total, onMove }: {
  attr: DataModelAttribute
  index: number
  total: number
  onMove: (direction: -1 | 1) => void
}) {
  const updateAttribute = useSdd(s => s.updateAttribute)
  const removeAttribute = useSdd(s => s.removeAttribute)
  const set = (patch: Partial<DataModelAttribute>) => updateAttribute(attr.id, patch)

  return (
    <div className="dm-attr-card">
      <div className="dm-attr-line">
        <input
          value={attr.name}
          onChange={e => set({ name: e.target.value })}
          placeholder="name"
          aria-label="Attribute name"
        />
        <input
          value={attr.type}
          onChange={e => set({ type: e.target.value })}
          placeholder="type (e.g. integer, varchar(255))"
          aria-label="Attribute type"
        />
        <input
          value={attr.default}
          onChange={e => set({ default: e.target.value })}
          placeholder="default (e.g. 42, 'direct', `now()`)"
          aria-label="Default value (DBML literal)"
          title="The default as a DBML literal — strings quoted, expressions in backticks"
        />
        <button
          title="Move attribute up"
          aria-label="Move attribute up"
          disabled={index === 0}
          onClick={() => onMove(-1)}
        >
          ↑
        </button>
        <button
          title="Move attribute down"
          aria-label="Move attribute down"
          disabled={index === total - 1}
          onClick={() => onMove(1)}
        >
          ↓
        </button>
        <button title="Remove attribute" onClick={() => removeAttribute(attr.id)}>✕</button>
      </div>
      <div className="dm-attr-flags">
        <label className="checkbox">
          <input type="checkbox" checked={attr.pk} onChange={e => set({ pk: e.target.checked })} />
          PK
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={attr.notNull} onChange={e => set({ notNull: e.target.checked })} />
          not null
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={attr.unique} onChange={e => set({ unique: e.target.checked })} />
          unique
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={attr.increment} onChange={e => set({ increment: e.target.checked })} />
          increment
        </label>
      </div>
      <input
        value={attr.note}
        onChange={e => set({ note: e.target.value })}
        placeholder="description (travels as the DBML column note)"
        aria-label="Attribute description"
      />
    </div>
  )
}

function EntityInspector({ entityId }: { entityId: string }) {
  const entity = useSdd(s => s.doc.datamodel.entities.find(e => e.id === entityId))
  const updateEntity = useSdd(s => s.updateEntity)
  const removeEntity = useSdd(s => s.removeEntity)
  const addAttribute = useSdd(s => s.addAttribute)
  const addRelationship = useSdd(s => s.addRelationship)
  const moveAttribute = useSdd(s => s.moveAttribute)

  if (!entity) return null
  return (
    <div className="dm-inspector-body">
      <h3>
        Entity
        <button className="row-delete" title="Remove entity (with its attributes and relationships)" onClick={() => removeEntity(entity.id)}>
          Delete entity
        </button>
      </h3>
      <label>
        Name (becomes the table name in the DBML export)
        <input
          value={entity.name}
          onChange={e => updateEntity(entity.id, { name: e.target.value })}
          placeholder="e.g. order_item"
        />
      </label>
      <label>
        Description
        <textarea
          value={entity.note}
          onChange={e => updateEntity(entity.id, { note: e.target.value })}
          rows={2}
          placeholder="What the entity represents (travels as the table note)"
        />
      </label>

      <h3>Attributes</h3>
      {entity.attributes.map((attr, index) => (
        <AttributeEditor
          key={attr.id}
          attr={attr}
          index={index}
          total={entity.attributes.length}
          onMove={direction => moveAttribute(entity.id, attr.id, direction)}
        />
      ))}
      <div className="dm-inspector-actions">
        <button onClick={() => addAttribute(entity.id)}>+ Add attribute</button>
        <button
          onClick={() => addRelationship(entity.id, undefined, 'many-to-one')}
          title="Connect this entity to another one (many-to-one) — the FK column is created automatically"
        >
          + Relationship from here
        </button>
      </div>
    </div>
  )
}

function RelationshipInspector({ relationshipId }: { relationshipId: string }) {
  const datamodel = useSdd(s => s.doc.datamodel)
  const updateRelationship = useSdd(s => s.updateRelationship)
  const removeRelationship = useSdd(s => s.removeRelationship)

  const rel = datamodel.relationships.find(r => r.id === relationshipId)
  if (!rel) return null

  const fromEntity = datamodel.entities.find(e => e.id === rel.fromEntity)
  const toEntity = datamodel.entities.find(e => e.id === rel.toEntity)

  return (
    <div className="dm-inspector-body">
      <h3>
        Relationship
        <button className="row-delete" title="Remove relationship" onClick={() => removeRelationship(rel.id)}>
          Delete relationship
        </button>
      </h3>
      <label>
        Cardinality
        <select
          value={rel.cardinality}
          onChange={e => updateRelationship(rel.id, { cardinality: e.target.value as DataModelCardinality })}
        >
          {CARDINALITIES.map(c => (
            <option key={c.value} value={c.value}>{c.label}</option>
          ))}
        </select>
      </label>
      <div className="dm-rel-endpoints">
        <div className="dm-rel-endpoint">
          <span className="dm-rel-side">from</span>
          <select
            value={rel.fromEntity}
            onChange={e => updateRelationship(rel.id, { fromEntity: e.target.value })}
            aria-label="From entity"
          >
            {datamodel.entities.map(e => (
              <option key={e.id} value={e.id}>{e.name || '(unnamed)'}</option>
            ))}
          </select>
          <span className="dm-rel-dot">.</span>
          <select
            value={rel.fromAttr}
            onChange={e => updateRelationship(rel.id, { fromAttr: e.target.value })}
            aria-label="From attribute"
          >
            {(fromEntity?.attributes ?? []).map(a => (
              <option key={a.id} value={a.id}>{a.name || '(unnamed)'}</option>
            ))}
          </select>
        </div>
        <div className="dm-rel-endpoint">
          <span className="dm-rel-side">to</span>
          <select
            value={rel.toEntity}
            onChange={e => updateRelationship(rel.id, { toEntity: e.target.value })}
            aria-label="To entity"
          >
            {datamodel.entities.map(e => (
              <option key={e.id} value={e.id}>{e.name || '(unnamed)'}</option>
            ))}
          </select>
          <span className="dm-rel-dot">.</span>
          <select
            value={rel.toAttr}
            onChange={e => updateRelationship(rel.id, { toAttr: e.target.value })}
            aria-label="To attribute"
          >
            {(toEntity?.attributes ?? []).map(a => (
              <option key={a.id} value={a.id}>{a.name || '(unnamed)'}</option>
            ))}
          </select>
        </div>
      </div>
      <p className="hint">
        The ref connects the two columns named above — for the directional cardinalities that is the FK column
        (on the many side) and the referenced key column. Changing an entity re-picks its column automatically.
      </p>
    </div>
  )
}

function EnumInspector({ enumId }: { enumId: string }) {
  const enumDef = useSdd(s => s.doc.datamodel.enums?.find(e => e.id === enumId))
  const removeEnum = useSdd(s => s.removeEnum)

  if (!enumDef) return null
  return (
    <div className="dm-inspector-body">
      <h3>
        Enum
        <button className="row-delete" title="Remove enum (rules referencing its values are flagged)" onClick={() => removeEnum(enumDef.id)}>
          Delete enum
        </button>
      </h3>
      <EnumEditor enumDef={enumDef} />
      <p className="hint">
        Referenced by rules as <code>{enumDef.name.trim() || 'enum_name'}.value</code> — and by columns typed{' '}
        <code>{enumDef.name.trim() || 'enum_name'}</code>. The violet box on the canvas is this enum.
      </p>
    </div>
  )
}

export function DataModelInspector() {
  const selectedEntityId = useSdd(s => s.selectedEntityId)
  const selectedRelationshipId = useSdd(s => s.selectedRelationshipId)
  const selectedEnumId = useSdd(s => s.selectedEnumId)

  if (selectedEntityId) return <EntityInspector entityId={selectedEntityId} />
  if (selectedEnumId) return <EnumInspector enumId={selectedEnumId} />
  if (selectedRelationshipId) return <RelationshipInspector relationshipId={selectedRelationshipId} />
  return (
    <div className="dm-inspector-body">
      <p className="hint">
        Select an entity (a box), an enum (a violet box) or a relationship (an edge) to edit it — name,
        description, columns with their DBML settings (pk, not null, unique, increment, default, note) and
        endpoints. Drag the canvas background to pan, scroll to zoom; drag boxes to move them.
      </p>
    </div>
  )
}
