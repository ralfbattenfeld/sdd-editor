import { useSdd } from '../store'
import type { Issue, IssueSeverity } from '../types'

/**
 * The chapter-2 "Issues" tab: the data model's verification results
 * (validation.ts — names, keys, types, relationship endpoints) with the
 * same "Show" jump the document check uses: clicking it selects the
 * offending entity / relationship on the canvas.
 */

const SEVERITY_ORDER: Issue['severity'][] = ['error', 'warning', 'info']
const SEVERITY_LABEL: Record<IssueSeverity, string> = { error: 'Error', warning: 'Warning', info: 'Info' }

export function DataModelIssuesPanel() {
  const issues = useSdd(s => s.issues)
  const focusIssue = useSdd(s => s.focusIssue)

  const dmIssues = SEVERITY_ORDER.flatMap(severity =>
    issues.filter(i => i.chapter === 'datamodel' && i.severity === severity),
  )

  if (dmIssues.length === 0) {
    return (
      <div className="dm-inspector-body">
        <p className="validation-ok">✓ No issues — the data model is consistent.</p>
      </div>
    )
  }

  return (
    <div className="dm-inspector-body">
      <ul className="dm-issue-list">
        {dmIssues.map(issue => (
          <li key={issue.id}>
            <div className={`issue issue-${issue.severity}`}>
              <span className="issue-sev">{SEVERITY_LABEL[issue.severity]}</span>
              <span className="issue-msg">{issue.message}</span>
              <button className="check-go" onClick={() => focusIssue(issue)}>Show</button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
