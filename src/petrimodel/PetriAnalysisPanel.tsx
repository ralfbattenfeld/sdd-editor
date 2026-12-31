import { useSdd } from '../store'
import type { IssueSeverity } from '../types'

const ORDER: IssueSeverity[] = ['error', 'warning', 'info']
const LABEL: Record<IssueSeverity, string> = { error: 'Error', warning: 'Warning', info: 'Info' }

/**
 * The net analysis — what the reachable-state-space exploration found. Click
 * an issue to select the offending place/transition on the canvas. The
 * analysis runs live with every edit (it is part of the document check, top
 * bar); cross-chapter references (transition ↔ use case) are checked there.
 */
export function PetriAnalysisPanel() {
  const issues = useSdd(s => s.issues)
  const focusIssue = useSdd(s => s.focusIssue)

  const petriIssues = issues.filter(i => i.chapter === 'petri')
  const sorted = ORDER.flatMap(severity => petriIssues.filter(i => i.severity === severity))

  return (
    <div className="validation-panel">
      <h3>Net analysis</h3>
      {sorted.length === 0 ? (
        <p className="validation-ok">✓ The Petri model passes all checks.</p>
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
        Checks: structural sanity (names, unknown place refs, token producers/consumers) ·
        deadlocks (reachable markings where nothing fires while tokens sit outside end places) ·
        joins that can never complete · never-enabled transitions · choice points (conflicts) ·
        token accumulation on resources. The exploration covers the full reachable state space
        (capped at 2000 markings).
      </p>
    </div>
  )
}
