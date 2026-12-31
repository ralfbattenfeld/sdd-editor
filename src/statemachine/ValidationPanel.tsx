import { useSdd } from '../store'
import type { IssueSeverity } from '../types'

const ORDER: IssueSeverity[] = ['error', 'warning', 'info']
const LABEL: Record<IssueSeverity, string> = { error: 'Error', warning: 'Warning', info: 'Info' }

/** Live state machine verification — click an issue to jump to the offending element. */
export function ValidationPanel() {
  const issues = useSdd(s => s.issues)
  const focusIssue = useSdd(s => s.focusIssue)

  // This panel verifies the state machine; the cross-chapter checks (use
  // cases, rules, sequence diagrams) live in the document check, top bar.
  const machineIssues = issues.filter(i => i.chapter === 'statemachine')
  const sorted = ORDER.flatMap(severity => machineIssues.filter(i => i.severity === severity))

  return (
    <div className="validation-panel">
      <h3>Verification</h3>
      {sorted.length === 0 ? (
        <p className="validation-ok">✓ The state machine passes all checks.</p>
      ) : (
        <ul>
          {sorted.map(issue => (
            <li key={issue.id}>
              <button className={`issue issue-${issue.severity}`} onClick={() => focusIssue(issue)}>
                <span className="issue-sev">{LABEL[issue.severity]}</span>
                <span className="issue-msg">{issue.message}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="hint">
        Checks: single initial state · every transition has a trigger · no dead ends ·
        final states end the process · unambiguous triggers (guards) · all states reachable ·
        every non-final state can reach a final state · traceability (use case / test refs).
        <br />
        Cross-chapter checks (use cases ↔ rules, transitions ↔ UCs, diagrams ↔ UCs) run too —
        open the <strong>document check</strong> via the summary in the top bar.
      </p>
    </div>
  )
}