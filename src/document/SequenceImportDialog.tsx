import { useMemo, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { useSdd } from '../store'
import { parseSequencePlantUml } from '../seqimport'
import type { SeqMessageKind } from '../types'

/** Arrow token shown per message kind in the preview (same tokens as the editor). */
const KIND_ARROW: Record<SeqMessageKind, string> = {
  sync: '->',
  return: '-->',
  async: '->>',
  lost: '->x',
  self: '-> (self)',
}

const MAX_PREVIEW_MESSAGES = 6

/**
 * "Import PlantUML…" — paste PlantUML or choose a `.puml` file; every
 * `@startuml` block becomes a new diagram of chapter 4. The parse result is
 * previewed live (participants, messages, fragments, and an honest list of
 * what could not be represented — notes, unsupported frames, …) before
 * anything is imported.
 */
export function SequenceImportDialog({ onClose }: { onClose: () => void }) {
  const importSequences = useSdd(s => s.importSequences)
  const [text, setText] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const result = useMemo(() => parseSequencePlantUml(text), [text])
  const hasInput = text.trim().length > 0
  const count = result.diagrams.length

  const onFileChosen = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      setText(await file.text())
    } catch {
      // unreadable file — the pasted text (if any) stays
    } finally {
      event.target.value = ''
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal seq-import-modal" onClick={e => e.stopPropagation()} role="dialog" aria-label="Import PlantUML">
        <div className="modal-head">
          <h2>Import PlantUML sequence diagrams</h2>
          <button onClick={onClose} aria-label="Close">✕</button>
        </div>

        <p className="hint">
          Paste PlantUML or choose a <code>.puml</code> file — every <code>@startuml</code> block becomes a new
          diagram of chapter 4. Participants, messages, titles and top-level <code>alt</code>/<code>opt</code>/<code>loop</code>{' '}
          fragments are parsed; notes and activation bars are skipped with a note.
        </p>

        <div className="seq-import-input">
          <textarea
            value={text}
            onChange={e => setText(e.target.value)}
            rows={8}
            aria-label="PlantUML source"
            placeholder={'@startuml\nactor "Customer" as C\nparticipant "Webshop" as W\nC -> W : Checkout cart\nW --> C : Confirmation\n@enduml'}
          />
          <button onClick={() => fileRef.current?.click()}>Choose file…</button>
          <input ref={fileRef} type="file" accept=".puml,.iuml,.plantuml,.txt" hidden onChange={onFileChosen} />
        </div>

        {hasInput && count === 0 && (
          <p className="seq-import-empty">
            No sequence diagram found — expected participant declarations or arrows like <code>A -&gt; B : label</code>.
          </p>
        )}

        {count > 0 && (
          <div className="seq-import-preview">
            {result.diagrams.map((diagram, i) => (
              <div className="seq-import-diagram" key={i}>
                <div className="seq-import-diagram-title">
                  {diagram.title || `Diagram ${i + 1}`}
                  <span className="hint"> — {diagram.participants.length} participant{diagram.participants.length === 1 ? '' : 's'}, {diagram.messages.length} message{diagram.messages.length === 1 ? '' : 's'}{diagram.fragments.length > 0 ? `, ${diagram.fragments.length} fragment${diagram.fragments.length === 1 ? '' : 's'}` : ''}</span>
                </div>
                <div className="seq-import-chips">
                  {diagram.participants.map((p, j) => (
                    <span className="seq-import-chip" key={j}>{p.name || '(unnamed)'} <em>{p.kind}</em></span>
                  ))}
                </div>
                {diagram.messages.length > 0 && (
                  <ul className="seq-import-msgs">
                    {diagram.messages.slice(0, MAX_PREVIEW_MESSAGES).map((m, j) => (
                      <li key={j}>{m.from} {KIND_ARROW[m.kind]} {m.to}{m.label ? ` : ${m.label}` : ''}</li>
                    ))}
                    {diagram.messages.length > MAX_PREVIEW_MESSAGES && (
                      <li className="hint">… and {diagram.messages.length - MAX_PREVIEW_MESSAGES} more</li>
                    )}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}

        {result.warnings.length > 0 && (
          <details className="seq-import-warnings">
            <summary>{result.warnings.length} note{result.warnings.length === 1 ? '' : 's'} about skipped or unclear lines</summary>
            <ul>
              {result.warnings.map((warning, i) => <li key={i}>{warning}</li>)}
            </ul>
          </details>
        )}

        <div className="seq-import-actions">
          <button onClick={onClose}>Cancel</button>
          <button
            className="primary"
            disabled={count === 0}
            onClick={() => {
              importSequences(result.diagrams)
              onClose()
            }}
          >
            {count > 0 ? `Import ${count} diagram${count === 1 ? '' : 's'}` : 'Import'}
          </button>
        </div>
      </div>
    </div>
  )
}