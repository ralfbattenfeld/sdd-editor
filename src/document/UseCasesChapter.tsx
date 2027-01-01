import { useState } from 'react'
import { useSdd } from '../store'
import { toUseCasePlantUml } from '../exporters'
import { PlantUmlView } from '../PlantUmlView'
import type { FlowExtension, FlowStep, UseCase } from '../types'
import { StartHere } from './StartHere'

/**
 * Chapter 3 — structured use cases, aligned with my-sdd/templates/use-case.md:
 * UC ID, actors, goal, preconditions, main-flow step table, postcondition,
 * extensions, the business rules exercised and the «include»/«extend»
 * relations to other use cases.
 *
 * The "Triggered state transitions" section is *derived* from chapter 5 (the
 * transitions whose Use case column references this UC) — it can never drift
 * out of sync with the machine. A "Diagram" view renders the use case diagram
 * (actors → use cases) via PlantUML/Kroki.
 */
export function UseCasesChapter() {
  const useCases = useSdd(s => s.doc.useCases)
  const doc = useSdd(s => s.doc)
  const addUseCase = useSdd(s => s.addUseCase)
  const [view, setView] = useState<'edit' | 'diagram'>('edit')

  return (
    <div className="chapter-page chapter-page-wide">
      <div className="chapter-view-bar">
        <div className="chapter-view-toggle" role="tablist" aria-label="Use case view">
          <button role="tab" aria-selected={view === 'edit'} className={view === 'edit' ? 'active' : ''} onClick={() => setView('edit')}>
            Use cases
          </button>
          <button role="tab" aria-selected={view === 'diagram'} className={view === 'diagram' ? 'active' : ''} onClick={() => setView('diagram')}>
            Diagram
          </button>
        </div>
        <span className="hint">
          {view === 'edit'
            ? '✎ The fields mirror the my-sdd use-case template; everything auto-saves'
            : 'Rendered from the actors, use cases and their «include»/«extend» relations — a PlantUML use case diagram'}
        </span>
      </div>

      {view === 'diagram' ? (
        <div className="usecase-diagram">
          <PlantUmlView
            source={toUseCasePlantUml(doc)}
            title="Use case diagram"
            alt="Use case diagram (PlantUML rendering)"
          />
        </div>
      ) : (
        <div className="usecase-list">
          {useCases.map((useCase, index) => (
            <UseCaseCard key={useCase.id} useCase={useCase} index={index} total={useCases.length} />
          ))}
          {useCases.length === 0 ? (
            <StartHere
              title="Use cases — what users do with the system"
              bullets={[
                'One card per thing a user wants to achieve — in business language: actor, trigger, goal, main flow, extensions, postcondition.',
                'Business rules (chapter 6) can be referenced afterwards — the rule list on each card links both chapters, and unexercised rules are flagged.',
                'Stuck? Load a sample document from the top bar and edit it.',
              ]}
              actions={<button className="primary" onClick={addUseCase}>+ Add use case</button>}
            />
          ) : (
            <button className="primary add-block" onClick={addUseCase}>+ Add use case</button>
          )}
        </div>
      )}
    </div>
  )
}

function UseCaseCard({ useCase, index, total }: { useCase: UseCase; index: number; total: number }) {
  const updateUseCase = useSdd(s => s.updateUseCase)
  const removeUseCase = useSdd(s => s.removeUseCase)
  const moveUseCase = useSdd(s => s.moveUseCase)
  const transitions = useSdd(s => s.doc.machine.transitions)
  const rules = useSdd(s => s.doc.rules)
  const useCases = useSdd(s => s.doc.useCases)
  const issues = useSdd(s => s.issues)

  const set = (patch: Partial<UseCase>) => updateUseCase(useCase.id, patch)

  // Derived from chapter 5: transitions whose Use case column names this UC.
  const linkedTransitions = transitions.filter(t => t.useCase.trim().toUpperCase() === useCase.ref.trim().toUpperCase())

  // Cross-chapter verification results about *this* use case (errors/warnings
  // only — info notes live in the document check, top bar).
  const ucIssues = issues.filter(i => i.severity !== 'info' && i.chapter === 'usecases' && i.targetIds?.includes(useCase.id))
  const ucIssue = ucIssues[0]
  // Rule refs that name a rule that does not exist in chapter 6.
  const knownRuleRefs = new Set(rules.map(r => r.ref.trim()))
  const isDanglingRuleRef = (ref: string): boolean => ref.trim() !== '' && !knownRuleRefs.has(ref.trim())
  // «include»/«extend» targets that name a use case that does not exist
  // (self-references pass here — the cross-check flags them).
  const isDanglingUcRef = (ref: string): boolean =>
    ref.trim() !== '' && !useCases.some(uc => uc.ref.trim() === ref.trim())

  return (
    <section className="usecase-card">
      <header className="usecase-header">
        <input
          className="uc-ref"
          value={useCase.ref}
          onChange={e => set({ ref: e.target.value })}
          aria-label="UC ID"
          placeholder="UC-NN"
        />
        <input
          className="uc-title"
          value={useCase.title}
          onChange={e => set({ title: e.target.value })}
          aria-label="Use case title"
          placeholder="Use case title"
        />
        <span className="spacer" />
        <button title="Move up" disabled={index === 0} onClick={() => moveUseCase(useCase.id, -1)}>↑</button>
        <button title="Move down" disabled={index === total - 1} onClick={() => moveUseCase(useCase.id, 1)}>↓</button>
        <button
          className="danger"
          title="Delete use case"
          onClick={() => { if (window.confirm(`Delete ${useCase.ref || 'this use case'}?`)) removeUseCase(useCase.id) }}
        >
          ✕
        </button>
      </header>

      {ucIssue && (
        <div className={`entity-issue${ucIssue.severity === 'warning' ? ' warn' : ''}`}>
          {ucIssue.severity === 'error' ? '⛔' : '⚠'} {ucIssue.message}
          {ucIssues.length > 1 && ` (+${ucIssues.length - 1} more — see the document check, top bar)`}
        </div>
      )}

      <div className="uc-grid">
        <label>Primary actor
          <input value={useCase.primaryActor} onChange={e => set({ primaryActor: e.target.value })} placeholder="e.g. Customer" />
        </label>
        <label>Secondary actors
          <input value={useCase.secondaryActors} onChange={e => set({ secondaryActors: e.target.value })} placeholder="e.g. Payment Service (or none)" />
        </label>
        <label>Trigger (business event)
          <input value={useCase.trigger} onChange={e => set({ trigger: e.target.value })} placeholder="What starts the use case?" />
        </label>
      </div>

      <label className="uc-field">Goal
        <input value={useCase.goal} onChange={e => set({ goal: e.target.value })} placeholder="One sentence: what the actor wants to achieve." />
      </label>

      <div className="uc-field">
        <div className="uc-field-title">Preconditions</div>
        {useCase.preconditions.map((pre, i) => (
          <div className="uc-row" key={i}>
            <span className="uc-row-index">P-{i + 1}</span>
            <input
              value={pre}
              onChange={e => set({ preconditions: useCase.preconditions.map((p, j) => (j === i ? e.target.value : p)) })}
              placeholder="Condition that must hold before the main flow starts"
            />
            <button title="Remove" onClick={() => set({ preconditions: useCase.preconditions.filter((_, j) => j !== i) })}>✕</button>
          </div>
        ))}
        <button className="add-row" onClick={() => set({ preconditions: [...useCase.preconditions, ''] })}>+ Add precondition</button>
      </div>

      <div className="uc-field">
        <div className="uc-field-title">Main flow</div>
        <table className="uc-table">
          <thead>
            <tr><th>Step</th><th>Actor</th><th>Action</th><th>System response</th><th /></tr>
          </thead>
          <tbody>
            {useCase.mainFlow.map((step, i) => (
              <tr key={step.id}>
                <td className="uc-step">{i + 1}</td>
                <td><input value={step.actor} onChange={e => patchStep(useCase, set, step.id, { actor: e.target.value })} placeholder="actor" /></td>
                <td><input value={step.action} onChange={e => patchStep(useCase, set, step.id, { action: e.target.value })} placeholder="what the actor does" /></td>
                <td><input value={step.systemResponse} onChange={e => patchStep(useCase, set, step.id, { systemResponse: e.target.value })} placeholder="what the system does" /></td>
                <td><button title="Remove step" onClick={() => set({ mainFlow: useCase.mainFlow.filter(s => s.id !== step.id) })}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <button className="add-row" onClick={() => set({ mainFlow: [...useCase.mainFlow, { id: `step-${Date.now()}`, actor: '', action: '', systemResponse: '' }] })}>+ Add step</button>
      </div>

      <label className="uc-field">Postcondition
        <input value={useCase.postcondition} onChange={e => set({ postcondition: e.target.value })} placeholder="State the system is in after a successful main flow" />
      </label>

      <div className="uc-field">
        <div className="uc-field-title">Extensions (alternative / exception flows)</div>
        {useCase.extensions.length === 0 && <p className="hint">None.</p>}
        <table className="uc-table">
          <thead>
            <tr><th>Step</th><th>Condition (guard)</th><th>Behavior</th><th>Back to step</th><th /></tr>
          </thead>
          <tbody>
            {useCase.extensions.map(ext => (
              <tr key={ext.id}>
                <td><input className="uc-ext-step" value={ext.step} onChange={e => patchExtension(useCase, set, ext.id, { step: e.target.value })} placeholder="3a" /></td>
                <td><input value={ext.condition} onChange={e => patchExtension(useCase, set, ext.id, { condition: e.target.value })} placeholder="[guard]" /></td>
                <td><input value={ext.behavior} onChange={e => patchExtension(useCase, set, ext.id, { behavior: e.target.value })} placeholder="alternative behavior" /></td>
                <td><input value={ext.backTo} onChange={e => patchExtension(useCase, set, ext.id, { backTo: e.target.value })} placeholder="— (end)" /></td>
                <td><button title="Remove extension" onClick={() => set({ extensions: useCase.extensions.filter(x => x.id !== ext.id) })}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <button className="add-row" onClick={() => set({ extensions: [...useCase.extensions, { id: `ext-${Date.now()}`, step: '', condition: '', behavior: '', backTo: '— (end)' }] })}>+ Add extension</button>
      </div>

      <div className="uc-field">
        <div className="uc-field-title">Business rules exercised</div>
        {useCase.ruleRefs.length === 0 && <p className="hint">No rule references yet.</p>}
        {useCase.ruleRefs.map((ref, i) => (
          <div className="uc-row" key={i}>
            <input
              className={`uc-ref-input${isDanglingRuleRef(ref) ? ' has-issue' : ''}`}
              value={ref}
              onChange={e => set({ ruleRefs: useCase.ruleRefs.map((r, j) => (j === i ? e.target.value : r)) })}
              placeholder="BR-NN"
              title={isDanglingRuleRef(ref) ? `No functional rule "${ref.trim()}" exists (chapter 6)` : undefined}
            />
            <button title="Remove" onClick={() => set({ ruleRefs: useCase.ruleRefs.filter((_, j) => j !== i) })}>✕</button>
          </div>
        ))}
        <button className="add-row" onClick={() => set({ ruleRefs: [...useCase.ruleRefs, ''] })}>+ Add rule reference</button>
      </div>

      <div className="uc-field">
        <div className="uc-field-title">Included use cases («include»)</div>
        {useCase.includes.length === 0 && (
          <p className="hint">
            None — «include» folds the behaviour of another use case into this one
            (e.g. «include» Login from Register); the diagram draws the arrow.
          </p>
        )}
        {/* the UC refs this card may relate to — its own ref excluded (a use
            case cannot include or extend itself) */}
        <datalist id={`uc-rel-opts-${useCase.id}`}>
          {useCases
            .filter(other => other.id !== useCase.id && other.ref.trim())
            .map(uc => (
              <option key={uc.id} value={uc.ref}>{uc.title}</option>
            ))}
        </datalist>
        {useCase.includes.map((ref, i) => (
          <div className="uc-row" key={i}>
            <input
              className={`uc-ref-input${isDanglingUcRef(ref) ? ' has-issue' : ''}`}
              list={`uc-rel-opts-${useCase.id}`}
              value={ref}
              onChange={e => set({ includes: useCase.includes.map((r, j) => (j === i ? e.target.value : r)) })}
              placeholder="UC-NN"
              aria-label={`Included use case ${i + 1} ref`}
              title={isDanglingUcRef(ref) ? `No use case "${ref.trim()}" exists (chapter 3)` : undefined}
            />
            <button title="Remove include" onClick={() => set({ includes: useCase.includes.filter((_, j) => j !== i) })}>✕</button>
          </div>
        ))}
        <button className="add-row" onClick={() => set({ includes: [...useCase.includes, ''] })}>+ Add include</button>
      </div>

      <div className="uc-field">
        <div className="uc-field-title">Extends («extend»)</div>
        {useCase.extends.trim() === '' && (
          <p className="hint">
            None — «extend» adds this use case's behaviour to another one at its
            extension point (e.g. Pay with coupon «extend» Checkout).
          </p>
        )}
        <div className="uc-row">
          <input
            className={`uc-ref-input${isDanglingUcRef(useCase.extends) ? ' has-issue' : ''}`}
            list={`uc-rel-opts-${useCase.id}`}
            value={useCase.extends}
            onChange={e => set({ extends: e.target.value })}
            placeholder="UC-NN"
            aria-label="Extended use case ref"
            title={isDanglingUcRef(useCase.extends) ? `No use case "${useCase.extends.trim()}" exists (chapter 3)` : undefined}
          />
        </div>
      </div>

      <div className="uc-field uc-linked">
        <div className="uc-field-title">Triggered state transitions</div>
        {linkedTransitions.length === 0 ? (
          <p className="hint">
            None linked yet — set the <strong>Use case</strong> column of a chapter-4 transition to{' '}
            <code>{useCase.ref || 'UC-NN'}</code> and it appears here automatically.
          </p>
        ) : (
          <ul className="uc-linked-list">
            {linkedTransitions.map(t => (
              <li key={t.id}>
                <code>{t.id}</code> — <strong>{t.trigger || '(no trigger)'}</strong>
                {t.guard.trim() && <> [{t.guard.trim()}]</>}
                {t.action.trim() && <> / {t.action.trim()}</>}
                {t.testRef.trim() && <> <span className="hint">({t.testRef})</span></>}
              </li>
            ))}
          </ul>
        )}
        <p className="hint">Derived from chapter 5 — keep the transition's Use case column in sync.</p>
      </div>
    </section>
  )
}

function patchStep(useCase: UseCase, set: (patch: Partial<UseCase>) => void, id: string, patch: Partial<FlowStep>): void {
  set({ mainFlow: useCase.mainFlow.map(s => (s.id === id ? { ...s, ...patch } : s)) })
}

function patchExtension(useCase: UseCase, set: (patch: Partial<UseCase>) => void, id: string, patch: Partial<FlowExtension>): void {
  set({ extensions: useCase.extensions.map(x => (x.id === id ? { ...x, ...patch } : x)) })
}
