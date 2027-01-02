import { useSdd } from '../store'
import { StartHere } from './StartHere'
import { useBaseLoader } from '../useBaseLoader'
import { resolveDataModelRef } from '../base'

/**
 * Chapter 6 — structured functional rules, aligned with the my-sdd Business
 * Rules table (rule ID | description | source). The ref accepts any
 * BR-/NFR- reference so non-functional requirements live here too.
 *
 * One full-width card per rule (chapter 3's design language) instead of a
 * table row: the description and source text areas span the whole page, so
 * the rules are comfortable to write and read.
 */
export function RulesChapter() {
  const doc = useSdd(s => s.doc)
  const rules = useSdd(s => s.doc.rules)
  const addRule = useSdd(s => s.addRule)
  const updateRule = useSdd(s => s.updateRule)
  const removeRule = useSdd(s => s.removeRule)
  const moveRule = useSdd(s => s.moveRule)
  const useCases = useSdd(s => s.doc.useCases)
  const issues = useSdd(s => s.issues)
  const baseRulesLayer = useSdd(s => s.doc.base?.rules)
  const clearBaseRules = useSdd(s => s.clearBaseRules)
  const { fileRef, open: openBase, onFile: onBaseFile } = useBaseLoader('rules')

  // Cross-chapter verification results about chapter 6 (errors/warnings only —
  // info notes live in the document check, top bar).
  const ruleIssues = issues.filter(i => i.severity !== 'info' && i.chapter === 'rules')

  // Which use cases exercise each rule — derived from chapter 3.
  const exercisedBy = (ref: string): string[] =>
    useCases
      .filter(uc => uc.ruleRefs.some(r => r.trim().toUpperCase() === ref.trim().toUpperCase()))
      .map(uc => uc.ref || uc.title)

  return (
    <div className="chapter-page chapter-page-wide">
      <div className="chapter-hint-line">
        ✎ Structured rules — one card per rule, full width; everything auto-saves
      </div>

      {ruleIssues.map(issue => (
        <div key={issue.id} className={`entity-issue${issue.severity === 'warning' ? ' warn' : ''}`}>
          {issue.severity === 'error' ? '⛔' : '⚠'} {issue.message}
        </div>
      ))}

      {baseRulesLayer ? (
        <section className="base-panel">
          <header className="base-panel-header">
            <span className="base-panel-title">
              Base rules — <strong>{baseRulesLayer.title}</strong>
              <span className="base-version" title="The base revision this snapshot was synced against">version {baseRulesLayer.version}</span>
              {baseRulesLayer.source && <span className="hint"> · {baseRulesLayer.source}</span>}
            </span>
            <span className="spacer" />
            <button onClick={openBase} title="Replace the base rules with another document's chapter 6">Re-sync…</button>
            <button className="danger" onClick={clearBaseRules} title="Remove the base rules from this document">Clear</button>
          </header>
          <div className="base-rules-list">
            {baseRulesLayer.content.map(rule => {
              const exercised = exercisedBy(rule.ref)
              return (
                <div className="base-rule" key={rule.id}>
                  <span className="base-rule-ref">{rule.ref}</span>
                  <span className="base-rule-body">
                    {rule.description}
                    {rule.source && <span className="hint"> — Source: {rule.source}</span>}
                    {exercised.length > 0 && <span className="hint"> — Exercised by {exercised.join(', ')}</span>}
                  </span>
                </div>
              )
            })}
          </div>
          <p className="hint">
            Read-only — these rules belong to the base spec. Use cases (chapter 3) can reference them under "rules exercised".
          </p>
        </section>
      ) : (
        <div className="base-set-bar">
          <span className="hint">Shared foundations? Embed the base rules so use cases can reference them.</span>
          <button onClick={openBase}>Set base rules…</button>
        </div>
      )}
      <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={onBaseFile} />

      <div className="rules-list">
        {rules.map((rule, index) => {
          const exercised = exercisedBy(rule.ref)
          return (
            <section className="rule-card" key={rule.id}>
              <header className="rule-header">
                <input
                  className="rule-ref"
                  value={rule.ref}
                  onChange={e => updateRule(rule.id, { ref: e.target.value })}
                  aria-label="Rule ID"
                  placeholder="BR-NN"
                />
                <span className="rule-exercised">
                  {exercised.length > 0
                    ? <>Exercised by <strong>{exercised.join(', ')}</strong></>
                    : <span className="hint">not referenced by any use case yet</span>}
                </span>
                <span className="spacer" />
                <button title="Move up" disabled={index === 0} onClick={() => moveRule(rule.id, -1)}>↑</button>
                <button title="Move down" disabled={index === rules.length - 1} onClick={() => moveRule(rule.id, 1)}>↓</button>
                <button
                  className="danger"
                  title="Delete rule"
                  onClick={() => { if (window.confirm(`Delete ${rule.ref || 'this rule'}?`)) removeRule(rule.id) }}
                >
                  ✕
                </button>
              </header>

              <label className="uc-field">Description
                <textarea
                  value={rule.description}
                  onChange={e => updateRule(rule.id, { description: e.target.value })}
                  aria-label="Rule description"
                  placeholder="The rule, in business language"
                  rows={3}
                />
              </label>

              <label className="uc-field">Source
                <textarea
                  value={rule.source}
                  onChange={e => updateRule(rule.id, { source: e.target.value })}
                  aria-label="Rule source"
                  placeholder="regulation / stakeholder / decision"
                  rows={2}
                />
              </label>

              <div className="uc-field">
                <div className="uc-field-title">Constrains (data model)</div>
                {(rule.dataModelRefs ?? []).length === 0 && (
                  <p className="hint">No data-model references yet — name a table (order), a column (order.status) or an enum value (order_status.paid) this rule constrains.</p>
                )}
                {(rule.dataModelRefs ?? []).map((ref, i) => {
                  const dangling = ref.trim() !== '' && !resolveDataModelRef(doc, ref).ok
                  return (
                    <div className="uc-row" key={i}>
                      <input
                        className={`uc-ref-input${dangling ? ' has-issue' : ''}`}
                        value={ref}
                        onChange={e => updateRule(rule.id, { dataModelRefs: (rule.dataModelRefs ?? []).map((r, j) => (j === i ? e.target.value : r)) })}
                        placeholder="order.status"
                        aria-label="Data model reference"
                        title={dangling ? `"${ref.trim()}" is not a table, column or enum value of the data model (chapter 2)` : undefined}
                      />
                      <button title="Remove" onClick={() => updateRule(rule.id, { dataModelRefs: (rule.dataModelRefs ?? []).filter((_, j) => j !== i) })}>✕</button>
                    </div>
                  )
                })}
                <button className="add-row" onClick={() => updateRule(rule.id, { dataModelRefs: [...(rule.dataModelRefs ?? []), ''] })}>+ Add data-model reference</button>
              </div>
            </section>
          )
        })}
      </div>

      {rules.length === 0 ? (
        <StartHere
          title="Functional rules — the constraints behind the flows"
          bullets={[
            'One card per constraint the use cases (chapter 3) run into — required, unique, well-formed, allowed. BR- for business rules, NFR- for quality goals and SLAs.',
            'Then reference each rule from the use case that exercises it — "Exercised by" lights up here, and rules no use case references are flagged.',
            'Write rules in business language; the source (regulation, stakeholder, decision) keeps them traceable.',
          ]}
          actions={<button className="primary" onClick={addRule}>+ Add rule</button>}
        />
      ) : (
        <button className="primary add-block" onClick={addRule}>+ Add rule</button>
      )}

      <p className="hint">
        The <strong>Exercised by</strong> list in each card header is derived from chapter 3 — add a
        rule reference to a use case and it shows up here.
      </p>
    </div>
  )
}