import { useState } from 'react'
import { useSdd } from '../store'
import { toDbml } from '../dbml'
import { PlantUmlView } from '../PlantUmlView'

/**
 * The chapter-2 "DBML" tab: the generated DBML source plus its live Kroki
 * rendering — the proof that the model is valid DBML, and exactly what the
 * toolbar's "Export DBML" writes (same `toDbml`, same bytes). Read-only by
 * design: the structured editors own the model, the source is the derivative.
 */
export function DataModelSourcePanel() {
  const datamodel = useSdd(s => s.doc.datamodel)
  const [copied, setCopied] = useState(false)

  const dbml = toDbml(datamodel)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(dbml)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // clipboard blocked (e.g. non-secure context) — the user can select manually
    }
  }

  return (
    <div className="dm-source">
      <div className="dm-source-head">
        <h3>DBML source</h3>
        <button onClick={copy}>{copied ? 'Copied ✓' : 'Copy'}</button>
      </div>
      {datamodel.entities.length === 0 ? (
        <p className="hint">
          The model is empty — add entities on the canvas (or import a <code>.dbml</code> / SQL file) and the
          DBML source appears here.
        </p>
      ) : (
        <>
          <pre className="dm-source-code">{dbml.trimEnd()}</pre>
          <PlantUmlView
            source={dbml}
            title="ER diagram (rendered from the DBML above)"
            alt="Entity-relationship diagram rendered from the data model's DBML"
            diagramType="dbml"
          />
        </>
      )}
    </div>
  )
}
