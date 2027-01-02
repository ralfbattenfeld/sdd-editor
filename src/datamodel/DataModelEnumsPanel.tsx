import { useSdd } from '../store'
import type { DataModelEnum } from '../types'

/**
 * The "Enums" tab of the chapter 2 side panel — the first-class enums whose
 * values columns may be restricted to. An attribute's type names an enum
 * (`status order_status`); a functional rule references a single value as
 * `order_status.paid` (chapter 6, "Constrains (data model)"). The panel edits
 * the enum names and their value lists; the DBML export writes them as `Enum`
 * blocks (and the DDL hand-off as native enum types).
 */

/**
 * The editing form of one enum — name, value rows (name + description), add
 * and remove. Shared by the "Enums" tab's cards and the inspector (a violet
 * box clicked on the canvas), so both surfaces edit identically.
 */
export function EnumEditor({ enumDef, onDelete }: { enumDef: DataModelEnum; onDelete?: () => void }) {
  const updateEnum = useSdd(s => s.updateEnum)
  const addEnumValue = useSdd(s => s.addEnumValue)
  const updateEnumValue = useSdd(s => s.updateEnumValue)
  const removeEnumValue = useSdd(s => s.removeEnumValue)

  return (
    <>
      <div className="dm-attr-line">
        <input
          value={enumDef.name}
          onChange={e => updateEnum(enumDef.id, { name: e.target.value })}
          placeholder="enum name (e.g. order_status)"
          aria-label="Enum name"
        />
        {onDelete && (
          <button title="Remove enum (rules referencing its values are flagged)" onClick={onDelete}>✕</button>
        )}
      </div>
      {enumDef.values.map(value => (
        <div className="dm-attr-line" key={value.id}>
          <input
            value={value.name}
            onChange={e => updateEnumValue(enumDef.id, value.id, { name: e.target.value })}
            placeholder="value (e.g. paid)"
            aria-label="Enum value name"
          />
          <input
            value={value.note}
            onChange={e => updateEnumValue(enumDef.id, value.id, { note: e.target.value })}
            placeholder="description (travels as the DBML value note)"
            aria-label="Enum value description"
          />
          <button title="Remove value" onClick={() => removeEnumValue(enumDef.id, value.id)}>✕</button>
        </div>
      ))}
      <button className="add-row" onClick={() => addEnumValue(enumDef.id)}>+ Add value</button>
    </>
  )
}

function EnumCard({ enumDef }: { enumDef: DataModelEnum }) {
  const removeEnum = useSdd(s => s.removeEnum)

  return (
    <div className="dm-enum-card">
      <EnumEditor enumDef={enumDef} onDelete={() => removeEnum(enumDef.id)} />
      <p className="hint">
        Referenced by rules as <code>{enumDef.name.trim() || 'enum_name'}.value</code> — and by columns typed <code>{enumDef.name.trim() || 'enum_name'}</code>.
      </p>
    </div>
  )
}

export function DataModelEnumsPanel() {
  // the selector returns the store's own array (or undefined) — a `?? []`
  // inside it would mint a new array every render and loop forever
  const stored = useSdd(s => s.doc.datamodel.enums)
  const enums = stored ?? []
  const addEnum = useSdd(s => s.addEnum)

  return (
    <div className="dm-enums-panel">
      {enums.length === 0 ? (
        <div className="dm-enums-empty">
          <p className="hint">
            No enums yet — an enum gives a column's type a fixed set of values (e.g. <code>order_status</code>:
            new, paid, cancelled). Rules can then reference single values (<code>order_status.paid</code>) and the
            document check verifies them.
          </p>
          <button onClick={addEnum}>+ Add enum</button>
        </div>
      ) : (
        <>
          {enums.map(enumDef => <EnumCard key={enumDef.id} enumDef={enumDef} />)}
          <button className="add-row" onClick={addEnum}>+ Add enum</button>
        </>
      )}
    </div>
  )
}
