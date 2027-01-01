import { useState } from 'react'
import { useSdd } from '../store'
import { toSequencePlantUml } from '../exporters'
import { PlantUmlView } from '../PlantUmlView'
import { SEQ_PARTICIPANT_KINDS } from '../types'
import type { SeqMessageKind, SeqParticipantKind, SequenceDiagram } from '../types'
import { SequenceImportDialog } from './SequenceImportDialog'
import { StartHere } from './StartHere'

/** Message kinds offered in the editor, with the PlantUML arrow they produce. */
const MESSAGE_KIND_OPTIONS: { value: SeqMessageKind; label: string; arrow: string }[] = [
  { value: 'sync', label: 'Sync call', arrow: '->' },
  { value: 'return', label: 'Return', arrow: '-->' },
  { value: 'async', label: 'Async', arrow: '->>' },
  { value: 'lost', label: 'Lost', arrow: '->x' },
  { value: 'self', label: 'Self call', arrow: 'A -> A' },
]

/**
 * Chapter 4 — sequence diagrams, structured like the use cases: each diagram
 * has participants (typed lifelines) and messages (arrows), and the PlantUML
 * snippet is *derived* from them — the editor never touches the source text,
 * so the diagram cannot drift out of sync with its model. A "Rendered" view
 * shows the live Kroki rendering of every diagram.
 */
export function SequencesChapter() {
  const diagrams = useSdd(s => s.doc.diagrams)
  const useCases = useSdd(s => s.doc.useCases)
  const addDiagram = useSdd(s => s.addDiagram)
  const addDiagramFromUseCase = useSdd(s => s.addDiagramFromUseCase)
  const [view, setView] = useState<'edit' | 'rendered'>('edit')
  const [importOpen, setImportOpen] = useState(false)

  return (
    <div className="chapter-page chapter-page-wide">
      {/* UC refs offered by the per-card "use case" link fields */}
      <datalist id="seq-uc-refs">
        {useCases.map(uc => (
          <option key={uc.id} value={uc.ref}>{uc.title}</option>
        ))}
      </datalist>

      <div className="chapter-view-bar">
        <div className="chapter-view-toggle" role="tablist" aria-label="Sequence diagram view">
          <button role="tab" aria-selected={view === 'edit'} className={view === 'edit' ? 'active' : ''} onClick={() => setView('edit')}>
            Diagrams
          </button>
          <button role="tab" aria-selected={view === 'rendered'} className={view === 'rendered' ? 'active' : ''} onClick={() => setView('rendered')}>
            Rendered
          </button>
        </div>
        <button onClick={() => setImportOpen(true)} title="Paste PlantUML or choose a .puml file — every @startuml block becomes a new diagram">
          ⭳ Import PlantUML…
        </button>
        {view === 'edit' && (
          <select
            className="seq-scaffold"
            aria-label="New diagram from use case"
            title="Pre-fill a new diagram from a use case's main flow: one lifeline per actor plus a System placeholder, one arrow per flow step — then refine everything"
            value=""
            disabled={useCases.length === 0}
            onChange={e => {
              if (e.target.value) addDiagramFromUseCase(e.target.value)
            }}
          >
            <option value="" disabled>
              {useCases.length === 0 ? 'New from use case… (no use cases yet)' : 'New from use case…'}
            </option>
            {useCases.map(uc => (
              <option key={uc.id} value={uc.id}>
                {uc.ref ? `${uc.ref} · ${uc.title || '(untitled)'}` : uc.title || '(untitled)'}
              </option>
            ))}
          </select>
        )}
        <span className="hint">
          {view === 'edit'
            ? '✎ Participants and messages are the source of truth — the PlantUML snippet is generated from them, everything auto-saves'
            : 'Rendered by a Kroki server from the generated PlantUML — same source as the export file'}
        </span>
      </div>

      {view === 'rendered' ? (
        <div className="seq-rendered-list">
          {diagrams.length === 0 && <p className="hint">No sequence diagrams yet — add the first one in the “Diagrams” view.</p>}
          {diagrams.map(diagram => (
            <div className="seq-rendered-card" key={diagram.id}>
              <PlantUmlView
                source={toSequencePlantUml(diagram)}
                title={diagram.title || 'Sequence diagram'}
                alt={`Sequence diagram: ${diagram.title}`}
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="seq-list">
          {diagrams.map((diagram, index) => (
            <DiagramCard key={diagram.id} diagram={diagram} index={index} total={diagrams.length} />
          ))}
          {diagrams.length === 0 ? (
            <StartHere
              title="Sequence diagrams — how a use case plays out"
              bullets={[
                'One diagram per use case — "New from use case…" in the toolbar turns a main flow into lifelines and arrows you then refine.',
                'Participants and messages are the source of truth — the PlantUML snippet and the Rendered view are generated from them, they cannot drift.',
                'Already have PlantUML? Import it with "Import PlantUML…".',
              ]}
              actions={<button className="primary" onClick={addDiagram}>+ Add sequence diagram</button>}
            />
          ) : (
            <button className="primary add-block" onClick={addDiagram}>+ Add sequence diagram</button>
          )}
        </div>
      )}

      {importOpen && <SequenceImportDialog onClose={() => setImportOpen(false)} />}
    </div>
  )
}

function DiagramCard({ diagram, index, total }: { diagram: SequenceDiagram; index: number; total: number }) {
  const updateDiagram = useSdd(s => s.updateDiagram)
  const removeDiagram = useSdd(s => s.removeDiagram)
  const moveDiagram = useSdd(s => s.moveDiagram)
  const addParticipant = useSdd(s => s.addParticipant)
  const updateParticipant = useSdd(s => s.updateParticipant)
  const removeParticipant = useSdd(s => s.removeParticipant)
  const moveParticipant = useSdd(s => s.moveParticipant)
  const addMessage = useSdd(s => s.addMessage)
  const updateMessage = useSdd(s => s.updateMessage)
  const removeMessage = useSdd(s => s.removeMessage)
  const moveMessage = useSdd(s => s.moveMessage)
  const issues = useSdd(s => s.issues)

  // Cross-chapter verification results about *this* diagram (errors/warnings
  // only — info notes live in the document check, top bar).
  const diagramIssues = issues.filter(i => i.severity !== 'info' && i.chapter === 'sequences' && i.targetIds?.includes(diagram.id))
  const diagramIssue = diagramIssues[0]

  const set = (patch: Partial<Omit<SequenceDiagram, 'id'>>) => updateDiagram(diagram.id, patch)

  // A message's From/To selects offer the participant names; the model stores ids.
  const participantName = (id: string): string =>
    diagram.participants.find(p => p.id === id)?.name ?? ''

  const onKindChange = (message: { id: string; from: string }, kind: SeqMessageKind) => {
    // a self call always targets its own lifeline
    if (kind === 'self') updateMessage(diagram.id, message.id, { kind, to: message.from })
    else updateMessage(diagram.id, message.id, { kind })
  }

  return (
    <section className="seq-card">
      <header className="usecase-header">
        <span className="seq-badge">SD-{String(index + 1).padStart(2, '0')}</span>
        <input
          className="uc-title"
          value={diagram.title}
          onChange={e => set({ title: e.target.value })}
          aria-label="Sequence diagram title"
          placeholder="e.g. Place order — main flow"
        />
        <input
          className={`seq-uc${diagramIssue ? ' has-issue' : ''}`}
          list="seq-uc-refs"
          value={diagram.useCase}
          onChange={e => set({ useCase: e.target.value })}
          placeholder="Use case, e.g. UC-01"
          aria-label="Sequence diagram use case"
          title="The use case (chapter 3) this diagram illustrates — verified against the use case refs"
        />
        <span className="spacer" />
        <button title="Move up" disabled={index === 0} onClick={() => moveDiagram(diagram.id, -1)}>↑</button>
        <button title="Move down" disabled={index === total - 1} onClick={() => moveDiagram(diagram.id, 1)}>↓</button>
        <button
          className="danger"
          title="Delete sequence diagram"
          onClick={() => { if (window.confirm(`Delete "${diagram.title || 'this sequence diagram'}"?`)) removeDiagram(diagram.id) }}
        >
          ✕
        </button>
      </header>

      {diagramIssue && (
        <div className={`entity-issue${diagramIssue.severity === 'warning' ? ' warn' : ''}`}>
          {diagramIssue.severity === 'error' ? '⛔' : '⚠'} {diagramIssue.message}
          {diagramIssues.length > 1 && ` (+${diagramIssues.length - 1} more — see the document check, top bar)`}
        </div>
      )}

      <div className="uc-field">
        <div className="uc-field-title">Participants (lifelines)</div>
        {diagram.participants.length === 0 && (
          <p className="hint">None yet — add the actors and systems that interact, in the order they should appear.</p>
        )}
        {diagram.participants.map((participant, i) => (
          <div className="seq-participant-row" key={participant.id}>
            <span className="uc-row-index">{i + 1}</span>
            <input
              value={participant.name}
              onChange={e => updateParticipant(diagram.id, participant.id, { name: e.target.value })}
              placeholder="Name, e.g. Customer"
              aria-label={`Participant ${i + 1} name`}
            />
            <select
              value={participant.kind}
              onChange={e => updateParticipant(diagram.id, participant.id, { kind: e.target.value as SeqParticipantKind })}
              aria-label={`Participant ${i + 1} kind`}
            >
              {SEQ_PARTICIPANT_KINDS.map(kind => <option key={kind} value={kind}>{kind}</option>)}
            </select>
            <button title="Move up" disabled={i === 0} onClick={() => moveParticipant(diagram.id, participant.id, -1)}>↑</button>
            <button title="Move down" disabled={i === diagram.participants.length - 1} onClick={() => moveParticipant(diagram.id, participant.id, 1)}>↓</button>
            <button
              title="Remove participant (and its messages)"
              onClick={() => removeParticipant(diagram.id, participant.id)}
            >
              ✕
            </button>
          </div>
        ))}
        <button className="add-row" onClick={() => addParticipant(diagram.id)}>+ Add participant</button>
      </div>

      <div className="uc-field">
        <div className="uc-field-title">Messages (arrows, in diagram order)</div>
        {diagram.messages.length === 0 && (
          <p className="hint">
            {diagram.participants.length === 0
              ? 'Add participants first — messages connect them.'
              : 'None yet — add the first interaction.'}
          </p>
        )}
        {diagram.messages.length > 0 && (
          <table className="uc-table seq-messages">
            <thead>
              <tr><th>#</th><th>From</th><th>To</th><th>Type</th><th>Message</th><th /></tr>
            </thead>
            <tbody>
              {diagram.messages.map((message, i) => (
                <tr key={message.id}>
                  <td className="uc-step">{i + 1}</td>
                  <td>
                    <select
                      value={message.from}
                      onChange={e => {
                        const from = e.target.value
                        // keep the arrow valid: a message may not dangle on a removed participant
                        const patch: { from: string; to?: string } = { from }
                        if (message.kind === 'self') patch.to = from
                        updateMessage(diagram.id, message.id, patch)
                      }}
                      aria-label={`Message ${i + 1} source`}
                    >
                      {diagram.participants.map(p => <option key={p.id} value={p.id}>{p.name || '(unnamed)'}</option>)}
                    </select>
                  </td>
                  <td>
                    <select
                      value={message.to}
                      disabled={message.kind === 'self'}
                      onChange={e => updateMessage(diagram.id, message.id, { to: e.target.value })}
                      aria-label={`Message ${i + 1} target`}
                    >
                      {message.kind === 'self'
                        ? <option value={message.to}>{participantName(message.to) || '(self)'}</option>
                        : diagram.participants.map(p => <option key={p.id} value={p.id}>{p.name || '(unnamed)'}</option>)}
                    </select>
                  </td>
                  <td>
                    <select
                      value={message.kind}
                      onChange={e => onKindChange(message, e.target.value as SeqMessageKind)}
                      aria-label={`Message ${i + 1} type`}
                      title={MESSAGE_KIND_OPTIONS.find(o => o.value === message.kind)?.arrow}
                    >
                      {MESSAGE_KIND_OPTIONS.map(option => (
                        <option key={option.value} value={option.value}>{option.label} ({option.arrow})</option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      value={message.label}
                      onChange={e => updateMessage(diagram.id, message.id, { label: e.target.value })}
                      placeholder="What is sent, e.g. Checkout cart"
                      aria-label={`Message ${i + 1} label`}
                    />
                  </td>
                  <td className="seq-msg-actions">
                    <button title="Move up" disabled={i === 0} onClick={() => moveMessage(diagram.id, message.id, -1)}>↑</button>
                    <button title="Move down" disabled={i === diagram.messages.length - 1} onClick={() => moveMessage(diagram.id, message.id, 1)}>↓</button>
                    <button title="Remove message" onClick={() => removeMessage(diagram.id, message.id)}>✕</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <button className="add-row" onClick={() => addMessage(diagram.id)} disabled={diagram.participants.length === 0}>
          + Add message
        </button>
      </div>

      <details className="seq-source">
        <summary>PlantUML source (generated — copy into any PlantUML tool)</summary>
        <pre><code>{toSequencePlantUml(diagram)}</code></pre>
      </details>
    </section>
  )
}