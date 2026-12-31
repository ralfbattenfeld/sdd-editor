import { useSdd } from '../store'

/**
 * Chapter 5 — structured functional rules, aligned with the my-sdd Business
 * Rules table (rule ID | description | source). The ref accepts any
 * BR-/NFR- reference so non-functional requirements live here too.
 */
export function RulesChapter() {
  const rules = useSdd(s => s.doc.rules)
  const addRule = useSdd(s => s.addRule)
  const updateRule = useSdd(s => s.updateRule)
  const removeRule = useSdd(s => s.removeRule)
  const moveRule = useSdd(s => s.moveRule)
  const useCases = useSdd(s => s.doc.useCases)
  const issues = useSdd(s => s.issues)

  // Cross-chapter verification results about chapter 5 (errors/warnings only —
  // info notes live in the document check, top bar).
  const ruleIssues = issues.filter(i => i.severity !== 'info' && i.chapter === 'rules')

  // Which use cases exercise each rule — derived from chapter 2.
  const exercisedBy = (ref: string): string[] =>
    useCases
      .filter(uc => uc.ruleRefs.some(r => r.trim().toUpperCase() === ref.trim().toUpperCase()))
      .map(uc => uc.ref || uc.title)

  return (
    <div className="chapter-page">
      <div className="chapter-hint-line">
        ✎ Structured rules — one row per rule; everything auto-saves
      </div>

      {ruleIssues.map(issue => (
        <div key={issue.id} className={`entity-issue${issue.severity === 'warning' ? ' warn' : ''}`}>
          {issue.severity === 'error' ? '⛔' : '⚠'} {issue.message}
        </div>
      ))}

      <table className="rules-table">
        <thead>
          <tr>
            <th style={{ width: 110 }}>Rule ID</th>
            <th>Description</th>
            <th style={{ width: 240 }}>Source</th>
            <th style={{ width: 150 }}>Exercised by</th>
            <th style={{ width: 90 }} />
          </tr>
        </thead>
        <tbody>
          {rules.map((rule, index) => (
            <tr key={rule.id}>
              <td>
                <input
                  className="rule-ref"
                  value={rule.ref}
                  onChange={e => updateRule(rule.id, { ref: e.target.value })}
                  aria-label="Rule ID"
                  placeholder="BR-NN"
                />
              </td>
              <td>
                <textarea
                  value={rule.description}
                  onChange={e => updateRule(rule.id, { description: e.target.value })}
                  aria-label="Rule description"
                  placeholder="The rule, in business language"
                  rows={2}
                />
              </td>
              <td>
                <input
                  value={rule.source}
                  onChange={e => updateRule(rule.id, { source: e.target.value })}
                  aria-label="Rule source"
                  placeholder="regulation / stakeholder / decision"
                />
              </td>
              <td className="rule-exercised">
                {exercisedBy(rule.ref).length > 0
                  ? exercisedBy(rule.ref).join(', ')
                  : <span className="hint">—</span>}
              </td>
              <td className="rule-actions">
                <button title="Move up" disabled={index === 0} onClick={() => moveRule(rule.id, -1)}>↑</button>
                <button title="Move down" disabled={index === rules.length - 1} onClick={() => moveRule(rule.id, 1)}>↓</button>
                <button
                  className="danger"
                  title="Delete rule"
                  onClick={() => { if (window.confirm(`Delete ${rule.ref || 'this rule'}?`)) removeRule(rule.id) }}
                >
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {rules.length === 0 && <p className="hint">No rules yet — add the first one below.</p>}
      <button className="primary add-block" onClick={addRule}>+ Add rule</button>

      <p className="hint">
        The <strong>Exercised by</strong> column is derived from chapter 2 — add a rule reference
        to a use case and it shows up here.
      </p>
    </div>
  )
}
