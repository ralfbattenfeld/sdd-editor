import { useState } from 'react'
import { useSdd } from '../store'
import { defaultStartStateId, transitionsFrom, uniqueTriggers } from '../simulation'

/**
 * Simulation mode: walk the state machine event by event.
 *
 * The current state glows green on the canvas; edges that cannot fire from
 * it are dimmed. Triggers without a transition from the current state are
 * shown as "ignored" — the my-sdd rule that every trigger needs a defined
 * reaction (or an explicit ignored entry) becomes visible during review.
 */
export function SimulationPanel() {
  const machine = useSdd(s => s.doc.machine)
  const sim = useSdd(s => s.sim)
  const startSimulation = useSdd(s => s.startSimulation)
  const simFire = useSdd(s => s.simFire)
  const simIgnore = useSdd(s => s.simIgnore)
  const simUndo = useSdd(s => s.simUndo)
  const stopSimulation = useSdd(s => s.stopSimulation)

  const [pendingTrigger, setPendingTrigger] = useState<string | null>(null)

  const stateName = (id?: string | null): string =>
    machine.states.find(s => s.id === id)?.name ?? '—'

  if (!sim.running) {
    const startId = defaultStartStateId(machine)
    return (
      <div className="simulation">
        <h3>Simulation</h3>
        <p className="hint">
          Walk the state machine event by event: pick a trigger, watch the token move,
          and see which events are <em>ignored</em> in each state. Useful for reviewing
          the spec with stakeholders — and for finding dead ends before the tests do.
        </p>
        {startId ? (
          <button className="primary" onClick={() => startSimulation(startId)}>
            ▶ Start in “{stateName(startId)}”
          </button>
        ) : (
          <label>
            Start state
            <select defaultValue="" onChange={e => e.target.value && startSimulation(e.target.value)}>
              <option value="" disabled>choose a state…</option>
              {machine.states.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
      </div>
    )
  }

  const currentState = machine.states.find(s => s.id === sim.currentStateId) ?? null
  const currentId = sim.currentStateId
  const triggers = uniqueTriggers(machine)
  const guardCandidates =
    pendingTrigger && currentId ? transitionsFrom(machine, currentId, pendingTrigger) : []

  return (
    <div className="simulation">
      <h3>Simulation</h3>

      <div className={`sim-current-state${currentState?.final ? ' final' : ''}`}>
        <span className="sim-token">●</span>
        <div>
          <strong>{stateName(currentId)}</strong>
          {currentState?.description && <div className="hint">{currentState.description}</div>}
          {currentState?.final && (
            <div className="sim-final-note">Final state reached — the process ends here.</div>
          )}
        </div>
      </div>

      <div className="sim-section-title">Send an event</div>
      <div className="sim-triggers">
        {triggers.map(trigger => {
          const matches = currentId ? transitionsFrom(machine, currentId, trigger) : []
          const handled = matches.length > 0
          return (
            <button
              key={trigger}
              className={`sim-trigger ${handled ? 'handled' : 'ignored'}${pendingTrigger === trigger ? ' pending' : ''}`}
              title={handled
                ? matches.map(t => [t.trigger, t.guard.trim() ? `[${t.guard.trim()}]` : '', t.action.trim() ? `/ ${t.action.trim()}` : ''].filter(Boolean).join(' ')).join('  ·  ')
                : `No reaction defined — “${trigger}” would be ignored in “${stateName(currentId)}”`}
              onClick={() => {
                if (!handled) {
                  simIgnore(trigger)
                  setPendingTrigger(null)
                  return
                }
                if (matches.length === 1) {
                  simFire(matches[0].id)
                  setPendingTrigger(null)
                } else {
                  setPendingTrigger(pendingTrigger === trigger ? null : trigger)
                }
              }}
            >
              {trigger}
              {!handled && <span className="sim-ignored-tag">ignored</span>}
              {handled && matches.length > 1 && <span className="sim-count">{matches.length}</span>}
            </button>
          )
        })}
        {triggers.length === 0 && <p className="hint">No transitions with triggers yet.</p>}
      </div>

      {guardCandidates.length > 1 && (
        <div className="sim-guard-choice">
          <div className="sim-section-title">
            “{pendingTrigger}” matches {guardCandidates.length} transitions from {stateName(currentId)} — pick the one whose guard holds:
          </div>
          {guardCandidates.map(t => (
            <button
              key={t.id}
              className="sim-guard-option"
              onClick={() => { simFire(t.id); setPendingTrigger(null) }}
            >
              {t.guard.trim() ? `[${t.guard.trim()}]` : '(no guard)'} → {stateName(t.target)}
              {t.action.trim() && <span className="hint"> / {t.action.trim()}</span>}
            </button>
          ))}
        </div>
      )}

      <div className="sim-actions">
        <button onClick={simUndo} disabled={sim.log.length <= 1}>Undo</button>
        <button onClick={() => currentId && startSimulation(currentId)}>Restart</button>
        <button onClick={() => { stopSimulation(); setPendingTrigger(null) }}>Stop</button>
      </div>

      <div className="sim-section-title">Log</div>
      <ol className="sim-log">
        {sim.log.map(entry => (
          <li key={entry.id} className={`sim-log-${entry.kind}`}>
            {entry.kind === 'start' && <>Started in <strong>{stateName(entry.toId)}</strong></>}
            {entry.kind === 'fire' && (
              <>
                <strong>{stateName(entry.fromId)}</strong>
                {' — '}
                <span className="sim-log-trigger">{entry.trigger}</span>
                {entry.guard?.trim() && <> [{entry.guard.trim()}]</>}
                {entry.action?.trim() && <> / {entry.action.trim()}</>}
                {' → '}
                <strong>{stateName(entry.toId)}</strong>
              </>
            )}
            {entry.kind === 'ignored' && (
              <>
                Event <strong>{entry.trigger}</strong> ignored in <strong>{stateName(entry.fromId)}</strong> — no transition defined
              </>
            )}
          </li>
        ))}
      </ol>
      <p className="hint">
        The current state glows green on the canvas; dimmed edges cannot fire from it.
      </p>
    </div>
  )
}