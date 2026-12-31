import { useSdd } from '../store'

/**
 * The chapter-6 inspector — edits whatever is selected on the canvas.
 *
 * Places: name, description, initial tokens (the marking the simulation
 * starts from), the final-place flag. Transitions: name (the event), the
 * traceability columns (use case / test ref — with a dropdown of the real UC
 * refs so chapter 3 stays consistent), and the arcs as checkbox lists: tick
 * the input places (preconditions) and output places (postconditions).
 */
export function PetriInspector() {
  const petri = useSdd(s => s.doc.petri)
  const useCases = useSdd(s => s.doc.useCases)
  const selectedPlaceId = useSdd(s => s.selectedPetriPlaceId)
  const selectedTransitionId = useSdd(s => s.selectedPetriTransitionId)
  const updatePetriPlace = useSdd(s => s.updatePetriPlace)
  const updatePetriTransition = useSdd(s => s.updatePetriTransition)
  const removePetriPlace = useSdd(s => s.removePetriPlace)
  const removePetriTransition = useSdd(s => s.removePetriTransition)
  const selectPetriPlace = useSdd(s => s.selectPetriPlace)
  const selectPetriTransition = useSdd(s => s.selectPetriTransition)

  const place = petri.places.find(p => p.id === selectedPlaceId) ?? null
  const transition = petri.transitions.find(t => t.id === selectedTransitionId) ?? null

  if (!place && !transition) {
    return (
      <div className="validation-panel">
        <h3>Inspector</h3>
        <p className="hint">
          Click a <strong>place</strong> (circle) or a <strong>transition</strong> (bar) on the canvas to edit
          it here. New elements: <strong>+ Place</strong> / <strong>+ Transition</strong> in the toolbar above.
          Arcs connect a transition to its input and output places — tick them in the transition's arc lists.
        </p>
      </div>
    )
  }

  const toggleArc = (which: 'input' | 'output', placeId: string) => {
    if (!transition) return
    const current = transition[which]
    const next = current.includes(placeId) ? current.filter(id => id !== placeId) : [...current, placeId]
    updatePetriTransition(transition.id, { [which]: next })
  }

  return (
    <div className="validation-panel petri-inspector">
      {place && (
        <>
          <h3>
            Place <span className="hint">{place.id}</span>
            <button className="row-delete" onClick={() => { removePetriPlace(place.id); selectPetriPlace(null) }} title="Delete the place — its arcs die with it">
              ✕ delete
            </button>
          </h3>
          <label>
            Name
            <input value={place.name} onChange={e => updatePetriPlace(place.id, { name: e.target.value })} placeholder="e.g. Order paid" />
          </label>
          <label>
            Description
            <textarea
              value={place.description}
              onChange={e => updatePetriPlace(place.id, { description: e.target.value })}
              placeholder="What is true when this place holds a token?"
              rows={2}
            />
          </label>
          <div className="petri-place-row">
            <label>
              Initial tokens
              <input
                type="number"
                min={0}
                step={1}
                value={place.tokens}
                onChange={e => updatePetriPlace(place.id, { tokens: Math.max(0, Math.trunc(Number(e.target.value) || 0)) })}
              />
            </label>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={place.final}
                onChange={e => updatePetriPlace(place.id, { final: e.target.checked })}
              />
              End place — tokens arriving here complete the process (no deadlock note)
            </label>
          </div>
        </>
      )}

      {transition && (
        <>
          <h3>
            Transition <span className="hint">{transition.id}</span>
            <button className="row-delete" onClick={() => { removePetriTransition(transition.id); selectPetriTransition(null) }} title="Delete the transition">
              ✕ delete
            </button>
          </h3>
          <label>
            Name (the event that fires it)
            <input value={transition.name} onChange={e => updatePetriTransition(transition.id, { name: e.target.value })} placeholder="e.g. Pay" />
          </label>
          <div className="petri-place-row">
            <label>
              Use case
              <input
                value={transition.useCase}
                onChange={e => updatePetriTransition(transition.id, { useCase: e.target.value })}
                placeholder="UC-01"
                list="petri-uc-refs"
              />
              <datalist id="petri-uc-refs">
                {useCases.map(uc => <option key={uc.id} value={uc.ref}>{uc.title}</option>)}
              </datalist>
            </label>
            <label>
              Test ref
              <input value={transition.testRef} onChange={e => updatePetriTransition(transition.id, { testRef: e.target.value })} placeholder="TC-01" />
            </label>
          </div>

          <div className="petri-arc-block">
            <div className="sim-section-title">Input places — preconditions (all must hold a token)</div>
            <div className="petri-arc-grid">
              {petri.places.length === 0 && <span className="hint">No places yet — add one first.</span>}
              {petri.places.map(p => (
                <label className="checkbox" key={p.id}>
                  <input
                    type="checkbox"
                    checked={transition.input.includes(p.id)}
                    onChange={() => toggleArc('input', p.id)}
                  />
                  {p.name || p.id}
                  {p.tokens > 0 && <span className="hint"> (starts with {p.tokens})</span>}
                </label>
              ))}
            </div>
          </div>

          <div className="petri-arc-block">
            <div className="sim-section-title">Output places — postconditions (each gets one token)</div>
            <div className="petri-arc-grid">
              {petri.places.length === 0 && <span className="hint">No places yet — add one first.</span>}
              {petri.places.map(p => (
                <label className="checkbox" key={p.id}>
                  <input
                    type="checkbox"
                    checked={transition.output.includes(p.id)}
                    onChange={() => toggleArc('output', p.id)}
                  />
                  {p.name || p.id}
                </label>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
