import { useSdd } from '../store'
import { useBaseLoader } from '../useBaseLoader'

/**
 * The "Base" tab of the chapter 2 side panel — the embedded base data model,
 * read-only. Big projects share one base data model across their business
 * parts; this panel shows the foundation the local model builds on. Local
 * entities must not redefine these tables (the document check enforces it).
 */
export function DataModelBasePanel() {
  const layer = useSdd(s => s.doc.base?.dataModel)
  const clearBaseDataModel = useSdd(s => s.clearBaseDataModel)
  const { fileRef, open, onFile } = useBaseLoader('dataModel')

  return (
    <div className="dm-base-panel">
      {layer ? (
        <>
          <header className="base-panel-header">
            <span className="base-panel-title">
              Base data model — <strong>{layer.title}</strong>
              <span className="base-version" title="The base revision this snapshot was synced against">version {layer.version}</span>
              {layer.source && <span className="hint"> · {layer.source}</span>}
            </span>
            <span className="spacer" />
            <button onClick={open} title="Replace the base data model with another document's chapter 2">Re-sync…</button>
            <button className="danger" onClick={clearBaseDataModel} title="Remove the base data model from this document">Clear</button>
          </header>
          <div className="base-entities">
            {layer.content.entities.length === 0 && <p className="hint">The base data model has no entities.</p>}
            {layer.content.entities.map(entity => (
              <div className="base-entity" key={entity.id}>
                <div className="base-entity-name">{entity.name}</div>
                {entity.note && <div className="hint">{entity.note}</div>}
                <ul className="base-entity-attrs">
                  {entity.attributes.map(attr => (
                    <li key={attr.id}>
                      {attr.name}: {attr.type}
                      {attr.pk && <span className="base-pk">PK</span>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <p className="hint">
            Read-only — owned by the base spec. Local entities must not redefine these tables.
          </p>
        </>
      ) : (
        <div className="base-empty">
          <p className="hint">
            No base data model embedded — this spec's data model is standalone. Big projects often share one base
            model across business parts; embed it here to see the foundation and keep local tables from colliding.
          </p>
          <button onClick={open}>Set base data model…</button>
        </div>
      )}
      <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={onFile} />
    </div>
  )
}