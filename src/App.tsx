import { useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { SAMPLES, useSdd } from './store'
import type { SampleId } from './store'
import type { ChapterId } from './types'
import { importDocument } from './serialization'
import { ChapterEditor } from './document/ChapterEditor'
import { UseCasesChapter } from './document/UseCasesChapter'
import { SequencesChapter } from './document/SequencesChapter'
import { RulesChapter } from './document/RulesChapter'
import { StateMachineWorkspace } from './statemachine/StateMachineWorkspace'
import { PetriWorkspace } from './petrimodel/PetriWorkspace'
import { DataModelWorkspace } from './datamodel/DataModelWorkspace'
import { ExportModal } from './statemachine/ExportModal'
import { DocumentCheckModal } from './DocumentCheckModal'
import { CouplingMap } from './CouplingMap'

const CHAPTERS: { id: ChapterId; title: string }[] = [
  { id: 'intro', title: '1 · Introduction' },
  { id: 'datamodel', title: '2 · Data Model' },
  { id: 'usecases', title: '3 · Use Cases' },
  { id: 'sequences', title: '4 · Sequence Diagrams' },
  { id: 'statemachine', title: '5 · State Machine' },
  { id: 'rules', title: '6 · Functional Rules' },
  { id: 'petri', title: '7 · Petri Model' },
]

export default function App() {
  const doc = useSdd(s => s.doc)
  const chapter = useSdd(s => s.chapter)
  const issues = useSdd(s => s.issues)
  const setChapter = useSdd(s => s.setChapter)
  const setIntro = useSdd(s => s.setIntro)
  const setTitle = useSdd(s => s.setTitle)
  const setExportOpen = useSdd(s => s.setExportOpen)
  const loadDoc = useSdd(s => s.loadDoc)
  const loadSample = useSdd(s => s.loadSample)
  const [checkOpen, setCheckOpen] = useState(false)
  const [mapOpen, setMapOpen] = useState(false)
  // The sample picker is a momentary action, not a state: it always falls back
  // to the placeholder option after a choice (confirmed or cancelled).
  const [sampleChoice, setSampleChoice] = useState('')

  const errorCount = issues.filter(i => i.severity === 'error').length
  const warningCount = issues.filter(i => i.severity === 'warning').length

  const fileInputRef = useRef<HTMLInputElement>(null)

  const onFileChosen = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      // JSON (current export), Markdown or AsciiDoc — all seven chapters
      const parsed = importDocument(text, file.name)
      if (!parsed) {
        throw new Error('not an SDD document')
      }
      loadDoc(parsed)
    } catch {
      window.alert('Could not load the file — expected an SDD document exported from this tool (.json, .md or .adoc).')
    } finally {
      event.target.value = ''
    }
  }

  return (
    <div className="app">
      <header className="topbar">
        <input
          className="title-input"
          value={doc.title}
          onChange={e => setTitle(e.target.value)}
          placeholder="Document title"
          aria-label="Document title"
        />
        <span className="spacer" />
        <button
          className={`issue-summary ${errorCount > 0 ? 'has-errors' : warningCount > 0 ? 'has-warnings' : ''}`}
          onClick={() => setCheckOpen(true)}
          title="Open the document check — data model, state machine, Petri model and cross-chapter consistency"
        >
          {errorCount > 0
            ? `${errorCount} error${errorCount > 1 ? 's' : ''}${warningCount > 0 ? `, ${warningCount} warning${warningCount > 1 ? 's' : ''}` : ''}`
            : warningCount > 0
              ? `${warningCount} warning${warningCount > 1 ? 's' : ''}`
              : '✓ document consistent'}
        </button>
        <button onClick={() => setMapOpen(true)} title="Visualize the coupling between chapters — use cases, sequence diagrams, transitions and rules">
          🗺 Coupling map
        </button>
        <button onClick={() => setExportOpen(true)}>Export…</button>
        <button onClick={() => fileInputRef.current?.click()}>Load…</button>
        <select
          className="sample-select"
          aria-label="Load a sample document"
          title="Replace the current document with one of the built-in sample specifications"
          value={sampleChoice}
          onChange={e => {
            const id = e.target.value as SampleId
            setSampleChoice('')
            const sample = SAMPLES.find(s => s.id === id)
            if (sample && window.confirm(`Replace the current document with the "${sample.label}" sample?`)) loadSample(id)
          }}
        >
          <option value="" disabled>Sample…</option>
          {SAMPLES.map(s => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
        <input ref={fileInputRef} type="file" accept="application/json,.json,.md,.markdown,.adoc,.txt" hidden onChange={onFileChosen} />
      </header>

      <div className="body">
        <nav className="sidebar" aria-label="Chapters">
          <div className="sidebar-heading">SDD chapters</div>
          {CHAPTERS.map(c => (
            <button
              key={c.id}
              className={chapter === c.id ? 'active' : ''}
              onClick={() => setChapter(c.id)}
            >
              {c.title}
            </button>
          ))}
          <div className="sidebar-foot">
            Prototype — the document is persisted in your browser (localStorage). Use <strong>Export… → Document JSON</strong> to keep a copy.
          </div>
        </nav>

        <main className="content">
          {chapter === 'datamodel' && <DataModelWorkspace />}
          {chapter === 'statemachine' && <StateMachineWorkspace />}
          {chapter === 'petri' && <PetriWorkspace />}
          {chapter === 'intro' && (
            <div className="chapter-page">
              <div className="chapter-hint-line">✎ Editable rich text — click into the text and type; changes are saved automatically</div>
              <ChapterEditor
                key="intro"
                html={doc.intro}
                onChange={html => setIntro(html)}
              />
            </div>
          )}
          {chapter === 'usecases' && <UseCasesChapter />}
          {chapter === 'sequences' && <SequencesChapter />}
          {chapter === 'rules' && <RulesChapter />}
        </main>
      </div>

      <ExportModal />
      <DocumentCheckModal open={checkOpen} onClose={() => setCheckOpen(false)} />
      {mapOpen && (
        <CouplingMap
          onClose={() => setMapOpen(false)}
          onOpenCheck={() => { setMapOpen(false); setCheckOpen(true) }}
        />
      )}
    </div>
  )
}