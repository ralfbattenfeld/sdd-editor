import { useState } from 'react'
import { useSdd } from '../store'
import { START_ID } from '../types'

/**
 * The transition table — the second view of the same model.
 * Columns follow the my-sdd template:
 *   # | Source state | Trigger | Guard | Action | Target state | Use case | Test ref
 * plus a completeness matrix (state × trigger) as the second view.
 */
export function TransitionTable() {
  const machine = useSdd(s => s.doc.machine)
  const useCases = useSdd(s => s.doc.useCases)
  const selectedTransitionId = useSdd(s => s.selectedTransitionId)
  const selectTransition = useSdd(s => s.selectTransition)
  const selectState = useSdd(s => s.selectState)
  const updateTransition = useSdd(s => s.updateTransition)
  const removeTransition = useSdd(s => s.removeTransition)
  const addTransition = useSdd(s => s.addTransition)

  const [view, setView] = useState<'table' | 'matrix'>('table')
  const [newRow, setNewRow] = useState({ source: '', trigger: '', target: '' })

  const stateName = (id: string): string =>
    id === START_ID ? '[*]' : machine.states.find(s => s.id === id)?.name ?? '?'

  const stateOptions = machine.states.map(s => (
    <option key={s.id} value={s.id}>{s.name}</option>
  ))

  // Completeness matrix: unique triggers × states.
  const triggers: string[] = []
  for (const t of machine.transitions) {
    const trigger = t.trigger.trim()
    if (trigger && !triggers.includes(trigger)) triggers.push(trigger)
  }

  return (
    <div className="transition-table">
      <div className="tt-view-tabs">
        <button className={view === 'table' ? 'active' : ''} onClick={() => setView('table')}>Transitions</button>
        <button className={view === 'matrix' ? 'active' : ''} onClick={() => setView('matrix')}>Completeness matrix</button>
      </div>

      {view === 'table' ? (
        <>
          <div className="tt-scroll">
            <table className="tt-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Source</th>
                  <th>Trigger</th>
                  <th>Guard</th>
                  <th>Action</th>
                  <th>Target</th>
                  <th>UC</th>
                  <th>Test</th>
                  <th aria-label="delete" />
                </tr>
              </thead>
              <tbody>
                {machine.transitions.map((t, i) => (
                  <tr
                    key={t.id}
                    className={t.id === selectedTransitionId ? 'selected' : ''}
                    onClick={() => { selectTransition(t.id); selectState(null) }}
                  >
                    <td className="tt-ref">T-{String(i + 1).padStart(2, '0')}</td>
                    <td>
                      <select value={t.source} onChange={e => updateTransition(t.id, { source: e.target.value })}>
                        <option value={START_ID}>[*]</option>
                        {stateOptions}
                      </select>
                    </td>
                    <td>
                      <input
                        className={t.trigger.trim() ? '' : 'invalid'}
                        value={t.trigger}
                        onChange={e => updateTransition(t.id, { trigger: e.target.value })}
                        placeholder="required"
                      />
                    </td>
                    <td>
                      <input value={t.guard} onChange={e => updateTransition(t.id, { guard: e.target.value })} />
                    </td>
                    <td>
                      <input value={t.action} onChange={e => updateTransition(t.id, { action: e.target.value })} />
                    </td>
                    <td>
                      <select value={t.target} onChange={e => updateTransition(t.id, { target: e.target.value })}>
                        {stateOptions}
                      </select>
                    </td>
                    <td>
                      {/* suggest the chapter-2 UC refs so the link stays consistent */}
                      <input
                        value={t.useCase}
                        onChange={e => updateTransition(t.id, { useCase: e.target.value })}
                        placeholder="UC-…"
                        list="uc-ref-options"
                      />
                    </td>
                    <td>
                      <input value={t.testRef} onChange={e => updateTransition(t.id, { testRef: e.target.value })} placeholder="TC-…" />
                    </td>
                    <td>
                      <button
                        className="row-delete"
                        title="Delete transition"
                        onClick={e => { e.stopPropagation(); removeTransition(t.id) }}
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
                {machine.transitions.length === 0 && (
                  <tr><td colSpan={9} className="hint">No transitions yet — drag between states on the canvas, or add one below.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="tt-add">
            <select
              value={newRow.source}
              onChange={e => setNewRow({ ...newRow, source: e.target.value })}
              aria-label="source state"
            >
              <option value="">source…</option>
              <option value={START_ID}>[*] (start)</option>
              {stateOptions}
            </select>
            <input
              value={newRow.trigger}
              onChange={e => setNewRow({ ...newRow, trigger: e.target.value })}
              placeholder="trigger"
              aria-label="trigger"
            />
            <select
              value={newRow.target}
              onChange={e => setNewRow({ ...newRow, target: e.target.value })}
              aria-label="target state"
            >
              <option value="">target…</option>
              {stateOptions}
            </select>
            <button
              disabled={!newRow.source || !newRow.target}
              onClick={() => {
                addTransition({ source: newRow.source, target: newRow.target, trigger: newRow.trigger })
                setNewRow({ source: '', trigger: '', target: '' })
              }}
            >
              Add transition
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="tt-scroll">
            <table className="tt-matrix">
              <thead>
                <tr>
                  <th>State ╲ Trigger</th>
                  {triggers.map(tr => <th key={tr}>{tr}</th>)}
                </tr>
              </thead>
              <tbody>
                {machine.states.map(s => (
                  <tr key={s.id}>
                    <th>
                      {s.name}
                      {s.final && <span className="matrix-final"> (final)</span>}
                    </th>
                    {triggers.map(tr => {
                      const hits = machine.transitions.filter(t => t.source === s.id && t.trigger.trim() === tr)
                      const missing = hits.length === 0 && !s.final
                      return (
                        <td
                          key={tr}
                          className={missing ? 'missing' : hits.length > 0 ? 'defined' : ''}
                          title={missing ? 'No defined reaction for this trigger' : hits.map(h => `→ ${stateName(h.target)}`).join('\n')}
                        >
                          {hits.length > 0 ? hits.map(h => stateName(h.target)).join(', ') : missing ? '—' : ''}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">
            Rule of thumb (my-sdd): every trigger must have a defined reaction from every non-final state —
            or an explicit "ignored" entry. Cells without a reaction are highlighted.
          </p>
        </>
      )}

      {/* UC refs from chapter 3 — completion suggestions for the Use case column */}
      <datalist id="uc-ref-options">
        {useCases.map(uc => (
          <option key={uc.id} value={uc.ref}>{uc.title}</option>
        ))}
      </datalist>
    </div>
  )
}