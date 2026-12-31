import { useSdd } from './store'
import type { ChapterId, Issue } from './types'

const CHAPTER_LABEL: Record<ChapterId, string> = {
  intro: 'Introduction',
  usecases: 'Use Cases',
  sequences: 'Sequence Diagrams',
  statemachine: 'State Machine',
  rules: 'Functional Rules',
}

/** Display order of the chapters; the introduction never carries issues. */
const CHAPTER_ORDER: ChapterId[] = ['usecases', 'sequences', 'statemachine', 'rules']
const SEVERITY_ORDER: Issue['severity'][] = ['error', 'warning', 'info']
const SEVERITY_LABEL: Record<Issue['severity'], string> = { error: 'Error', warning: 'Warning', info: 'Info' }

/** Machine issues can focus their element on the canvas; everything else just navigates. */
function isFocusable(issue: Issue): boolean {
  return issue.stateIds.length > 0 || issue.transitionIds.length > 0
}

/**
 * The document check — every verification result of the whole document
 * (state machine internals + cross-chapter consistency), grouped by chapter.
 * Opened from the top-bar issue summary; "Show" jumps to the offending
 * element on the canvas, "Go to …" to the chapter that has to change.
 */
export function DocumentCheckModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const issues = useSdd(s => s.issues)
  const setChapter = useSdd(s => s.setChapter)
  const focusIssue = useSdd(s => s.focusIssue)

  if (!open) return null

  const go = (issue: Issue) => {
    if (isFocusable(issue)) {
      setChapter('statemachine')
      focusIssue(issue)
    } else {
      setChapter(issue.chapter)
    }
    onClose()
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} role="dialog" aria-label="Document check">
        <div className="modal-head">
          <h2>Document check</h2>
          <button onClick={onClose} aria-label="Close">✕</button>
        </div>
        <p className="hint">
          The state machine is verified within itself, and every chapter is verified <em>against the others</em>:
          use cases ↔ business rules, transition ↔ use case refs, sequence diagrams ↔ use cases and their primary
          actor. Results update live with every edit.
        </p>
        {issues.length === 0 ? (
          <p className="validation-ok">✓ No issues — all chapters are consistent.</p>
        ) : (
          <div className="check-list">
            {CHAPTER_ORDER.flatMap(chapter => {
              const chapterIssues = SEVERITY_ORDER.flatMap(severity =>
                issues.filter(i => i.chapter === chapter && i.severity === severity),
              )
              if (chapterIssues.length === 0) return []
              return [
                <div className="check-group" key={chapter}>
                  <h3>{CHAPTER_LABEL[chapter]} <span className="hint">({chapterIssues.length})</span></h3>
                  <ul>
                    {chapterIssues.map(issue => (
                      <li key={issue.id}>
                        <div className={`issue issue-${issue.severity}`}>
                          <span className="issue-sev">{SEVERITY_LABEL[issue.severity]}</span>
                          <span className="issue-msg">{issue.message}</span>
                          <button className="check-go" onClick={() => go(issue)}>
                            {isFocusable(issue) ? 'Show' : `Go to ${CHAPTER_LABEL[issue.chapter]}`}
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>,
              ]
            })}
          </div>
        )}
      </div>
    </div>
  )
}