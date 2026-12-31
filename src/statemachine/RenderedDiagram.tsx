import { useSdd } from '../store'
import { toPlantUml } from '../exporters'
import { PlantUmlView } from '../PlantUmlView'

/**
 * The rendered PlantUML diagram of the current state machine — live, debounced,
 * rendered by a Kroki server (see src/plantuml.ts for the self-hosting note).
 */
export function RenderedDiagram() {
  const machine = useSdd(s => s.doc.machine)
  return (
    <PlantUmlView
      source={toPlantUml(machine)}
      title="Rendered diagram"
      alt="State machine diagram (PlantUML rendering)"
    />
  )
}
