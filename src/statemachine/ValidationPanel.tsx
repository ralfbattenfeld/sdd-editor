import { useSdd } from '../store'
import type { IssueSeverity } from '../types'

const ORDER: IssueSeverity[] = ['error', 'warning', 'info']
const LABEL: Record<IssueSeverity, string> = { error: 'Error', warning: 'Warning', info: 'Info' }

/** Live verification results — click an issue to jump to the offending element. */
export function ValidationPanel() {
  const issues = useSdd(s => s.issues)
  const focusIssue = useSdd(s => s.focusIssue)

  const sorted = ORDER.flatMap(severity => issues.filter(i => i.severity === severity))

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
      </p>
    </div>
  )
}