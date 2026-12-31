import { useSdd } from '../store'
import { enabledTransitions } from '../petrianalysis'

/**
 * The firing simulation — walk the net marking by marking.
 *
 * Start sets the marking to the initial one (the places' token counts); every
 * click on an *enabled* transition (on the canvas or here) consumes one token
 * from each input place and produces one on each output place. The panel shows
 * the live marking, the enabled transitions, the firing log, and — the point
 * of the exercise — whether the process reached a dead end or completed.
 */
export function PetriSimPanel() {
  const petri = useSdd(s => s.doc.petri)
  const sim = useSdd(s => s.petriSim)
  const startPetriSim = useSdd(s => s.startPetriSim)
  const petriFire = useSdd(s => s.petriFire)
  const petriSimUndo = useSdd(s => s.petriSimUndo)
  const stopPetriSim = useSdd(s => s.stopPetriSim)

  if (!sim.running) {
    const initial = petri.places.reduce((sum, p) => sum + Math.max(0, p.tokens), 0)
    return (
      <div className="simulation">
        <h3>Firing simulation</h3>
        <p className="hint">
          Fire the net token by token: a transition is <em>enabled</em> when every input place holds a token;
          firing consumes one token from each input and produces one on each output. Watch for dead ends —
          markings where nothing can fire anymore — before the tests do.
        </p>
        {petri.places.length === 0 ? (
          <p className="hint">The model has no places yet — add them first.</p>
        ) : (
          <button className="primary" onClick={startPetriSim}>
            ▶ Start — initial marking ({initial} token{initial === 1 ? '' : 's'})
          </button>
        )}
      </div>
    )
  }

  const enabled = enabledTransitions(petri, sim.marking)
  const finalIds = new Set(petri.places.filter(p => p.final).map(p => p.id))
  const stuck = petri.places.filter(p => (sim.marking[p.id] ?? 0) > 0 && !finalIds.has(p.id))
  const complete = enabled.length === 0 && stuck.length === 0
  const deadEnd = enabled.length === 0 && stuck.length > 0

  return (
    <div className="simulation">
      <h3>Firing simulation</h3>

      {deadEnd && (
        <div className="petri-deadend" role="alert">
          <strong>Dead end.</strong> No transition can fire, and tokens sit in
          {' '}{stuck.map(p => `"${p.name || p.id}"`).join(', ')} — not in an end place. The process is stuck:
          add the missing event, or mark the end places final.
        </div>
      )}
      {complete && (
        <div className="petri-complete">
          <strong>✓ Process complete.</strong> Every token sits in an end place and nothing can fire.
        </div>
      )}

      <div className="sim-section-title">Current marking</div>
      <div className="petri-marking">
        {petri.places.map(p => {
          const tokens = sim.marking[p.id] ?? 0
          return (
            <span key={p.id} className={`petri-marking-item${tokens > 0 ? ' marked' : ''}${p.final ? ' final' : ''}`}>
              {p.name || p.id}
              <strong>{tokens > 0 ? `●${tokens > 1 ? `×${tokens}` : ''}` : '○'}</strong>
            </span>
          )
        })}
      </div>

      <div className="sim-section-title">Fire an enabled transition</div>
      {enabled.length === 0 ? (
        <p className="hint">Nothing is enabled in this marking{deadEnd ? ' — see the dead end above.' : '.'}</p>
      ) : (
        <div className="sim-triggers">
          {enabled.map(t => (
            <button key={t.id} className="sim-trigger handled" onClick={() => petriFire(t.id)} title={t.name}>
              {t.name || t.id}
            </button>
          ))}
        </div>
      )}

      <div className="sim-section-title">Firing log ({sim.log.length})</div>
      {sim.log.length === 0 ? (
        <p className="hint">No firings yet.</p>
      ) : (
        <ol className="petri-sim-log">
          {sim.log.map(entry => (
            <li key={entry.id}>{entry.name || entry.transitionId}</li>
          ))}
        </ol>
      )}

      <div className="petri-sim-controls">
        <button onClick={petriSimUndo} disabled={sim.history.length === 0}>↩ Undo</button>
        <button onClick={stopPetriSim}>■ Stop</button>
      </div>
    </div>
  )
}
