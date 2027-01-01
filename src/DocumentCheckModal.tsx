import { useSdd } from './store'
import type { ChapterId, Issue } from './types'
import { nextStep } from './workflow'

const CHAPTER_LABEL: Record<ChapterId, string> = {
  intro: 'Introduction',
  datamodel: 'Data Model',
  usecases: 'Use Cases',
  sequences: 'Sequence Diagrams',
  statemachine: 'State Machine',
  rules: 'Functional Rules',
  petri: 'Petri Model',
}

/** Display order of the chapters; the introduction never carries issues. */
const CHAPTER_ORDER: ChapterId[] = ['datamodel', 'usecases', 'sequences', 'statemachine', 'rules', 'petri']
const SEVERITY_ORDER: Issue['severity'][] = ['error', 'warning', 'info']
const SEVERITY_LABEL: Record<Issue['severity'], string> = { error: 'Error', warning: 'Warning', info: 'Info' }

/** Issues that can focus their element: machine issues carry state/transition
 *  ids, Petri issues the place/transition ids of chapter 7, data-model issues
 *  the entity/attribute/relationship ids of chapter 2. */
function isFocusable(issue: Issue): boolean {
  return issue.stateIds.length > 0
    || issue.transitionIds.length > 0
    || (issue.chapter === 'petri' && (issue.targetIds?.length ?? 0) > 0)
    || (issue.chapter === 'datamodel' && (issue.targetIds?.length ?? 0) > 0)
}

/**
 * The document check — every verification result of the whole document
 * (data model, state machine and Petri model internals + cross-chapter
 * consistency), grouped by chapter. Opened from the top-bar issue summary;
 * "Show" jumps to the offending element on the canvas, "Go to …" to the
 * chapter that has to change. On top, the next-step box suggests what to
 * author next in the recommended order (workflow.ts).
 */
export function DocumentCheckModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const issues = useSdd(s => s.issues)
  const doc = useSdd(s => s.doc)
  const setChapter = useSdd(s => s.setChapter)
  const focusIssue = useSdd(s => s.focusIssue)

  if (!open) return null

  // The guided workflow: what the analyst should do next — resolve open
  // issues, or fill the next chapter in the recommended authoring order.
  const step = nextStep(doc, issues)

  const go = (issue: Issue) => {
    // Navigate to the chapter that carries the issue, then focus the element
    // where the canvas knows it (state machine, Petri model).
    setChapter(issue.chapter)
    if (isFocusable(issue)) focusIssue(issue)
    onClose()
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} role="dialog" aria-label="Document check">
        <div className="modal-head">
          <h2>Document check</h2>
          <button onClick={onClose} aria-label="Close">✕</button>
        </div>
        {step && (
          <div className="check-next-step">
            <span><strong>Next step</strong> — {step.text}</span>
            <button
              className="check-go"
              onClick={() => { setChapter(step.chapter); onClose() }}
            >
              Go to {CHAPTER_LABEL[step.chapter]}
            </button>
          </div>
        )}
        <p className="hint">
          The data model is verified within itself (names, keys, relationship endpoints), the state machine
          within itself, the Petri model by a reachable-state-space analysis (deadlocks, joins, conflicts),
          and every chapter is verified <em>against the others</em>:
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