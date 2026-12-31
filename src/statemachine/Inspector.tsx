import { useSdd } from '../store'
import { START_ID } from '../types'

/** Form for the selected state or transition — the edit view of the model. */
export function Inspector() {
  const machine = useSdd(s => s.doc.machine)
  const selectedStateId = useSdd(s => s.selectedStateId)
  const selectedTransitionId = useSdd(s => s.selectedTransitionId)
  const updateState = useSdd(s => s.updateState)
  const updateTransition = useSdd(s => s.updateTransition)
  const removeState = useSdd(s => s.removeState)
  const removeTransition = useSdd(s => s.removeTransition)

  const state = machine.states.find(s => s.id === selectedStateId) ?? null
  const transition = machine.transitions.find(t => t.id === selectedTransitionId) ?? null

  if (state) {
    return (
      <div className="inspector">
        <h3>State</h3>
        <label>
          Name
          <input value={state.name} onChange={e => updateState(state.id, { name: e.target.value })} />
        </label>
        <label>
          Description
          <textarea rows={3} value={state.description} onChange={e => updateState(state.id, { description: e.target.value })} />
        </label>
        <label className="checkbox-row">
          <input type="checkbox" checked={state.initial} onChange={e => updateState(state.id, { initial: e.target.checked })} />
          Initial state (entry point of the lifecycle)
        </label>
        <label className="checkbox-row">
          <input type="checkbox" checked={state.final} onChange={e => updateState(state.id, { final: e.target.checked })} />
          Final state (the process ends here)
        </label>
        <button className="danger" onClick={() => removeState(state.id)}>Delete state</button>
        <p className="hint">Deleting a state also removes all of its transitions.</p>
      </div>
    )
  }

  if (transition) {
    return (
      <div className="inspector">
        <h3>Transition</h3>
        <div className="field-row">
          <label>
            Source
            <select value={transition.source} onChange={e => updateTransition(transition.id, { source: e.target.value })}>
              <option value={START_ID}>[*] (start)</option>
              {machine.states.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label>
            Target
            <select value={transition.target} onChange={e => updateTransition(transition.id, { target: e.target.value })}>
              {machine.states.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        </div>
        <label>
          Trigger (event)
          <input value={transition.trigger} onChange={e => updateTransition(transition.id, { trigger: e.target.value })} placeholder="e.g. Payment confirmed" />
        </label>
        <label>
          Guard (optional condition)
          <input value={transition.guard} onChange={e => updateTransition(transition.id, { guard: e.target.value })} placeholder="e.g. stock available" />
        </label>
        <label>
          Action (optional side effect)
          <input value={transition.action} onChange={e => updateTransition(transition.id, { action: e.target.value })} placeholder="e.g. Reserve stock" />
        </label>
        <div className="field-row">
          <label>
            Use case ref
            <input value={transition.useCase} onChange={e => updateTransition(transition.id, { useCase: e.target.value })} placeholder="UC-01" />
          </label>
          <label>
            Test ref
            <input value={transition.testRef} onChange={e => updateTransition(transition.id, { testRef: e.target.value })} placeholder="TC-01" />
          </label>
        </div>
        <button className="danger" onClick={() => removeTransition(transition.id)}>Delete transition</button>
        <p className="hint">Notation: the transition fires when the <strong>trigger</strong> occurs and the <strong>guard</strong> is true; then the <strong>action</strong> runs.</p>
      </div>
    )
  }

  return (
    <div className="inspector">
      <h3>Inspector</h3>
      <p className="hint">Select a state or a transition on the canvas (or a row in the Table tab) to edit it here.</p>
      <p className="hint">
        Create a transition by dragging from the right handle of a state onto another state —
        the inspector then opens so you can name the trigger, guard and action.
      </p>
    </div>
  )
}