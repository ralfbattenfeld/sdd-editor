import { useState } from 'react'
import { useSdd } from '../store'
import { downloadText, toMermaid, toPlantUml, toSequencePlantUmlAll, toUseCasePlantUml } from '../exporters'
import { toAsciiDoc, toMarkdown } from '../serialization'

type Tab = 'markdown' | 'asciidoc' | 'usecase' | 'sequence' | 'plantuml' | 'mermaid'

/** Slug for file names derived from the document title. */
function docSlug(title: string): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return slug || 'sdd-document'
}

interface TabConfig {
  label: string
  content: (doc: import('../types').DocumentModel) => string
  fileName: (doc: import('../types').DocumentModel) => string
  mime: string
  hint: string
}

/**
 * Export dialog. Two groups:
 *  - the whole document (all seven chapters) as Markdown or AsciiDoc;
 *  - diagrams: the use case diagram (chapter 3), the sequence diagrams
 *    (chapter 4) and the state machine (chapter 5) as PlantUML / Mermaid.
 * The document files can be loaded back via "Load…" (round-trip); the diagram
 * snippets are derived and regenerated on export.
 */
export function ExportModal() {
  const open = useSdd(s => s.exportOpen)
  const setExportOpen = useSdd(s => s.setExportOpen)
  const doc = useSdd(s => s.doc)
  const [tab, setTab] = useState<Tab>('markdown')
  const [copied, setCopied] = useState(false)

  if (!open) return null

  const configs: Record<Tab, TabConfig> = {
    markdown: {
      label: 'Markdown',
      content: d => toMarkdown(d),
      fileName: d => `${docSlug(d.title)}.md`,
      mime: 'text/markdown',
      hint: 'The whole specification — all seven chapters — in one Markdown file. Load it back via “Load…” (round-trip); the data model travels as a DBML block, the state machine as a PlantUML block plus the my-sdd transition table, and chapters 3 and 4 open with their diagrams.',
    },
    asciidoc: {
      label: 'AsciiDoc',
      content: d => toAsciiDoc(d),
      fileName: d => `${docSlug(d.title)}.adoc`,
      mime: 'text/asciidoc',
      hint: 'The whole specification — all seven chapters — in one AsciiDoc file. Load it back via “Load…” (round-trip); the diagrams are PlantUML listings.',
    },
    usecase: {
      label: 'Use case diagram',
      content: d => toUseCasePlantUml(d),
      fileName: () => 'use-case-diagram.puml',
      mime: 'text/plain',
      hint: 'PlantUML use case diagram generated from chapter 3 — actors (primary + secondary, de-duplicated) linked to each use case inside a system boundary. Paste into any PlantUML tool, or self-host Kroki and render it live in chapter 3.',
    },
    sequence: {
      label: 'Sequence diagrams',
      content: d => toSequencePlantUmlAll(d.diagrams),
      fileName: () => 'sequence-diagrams.puml',
      mime: 'text/plain',
      hint: 'Every sequence diagram of chapter 4 as PlantUML — one @startuml/@enduml block per diagram, generated from the participants and messages tables. Rendered live in chapter 4 (“Rendered” view).',
    },
    plantuml: {
      label: 'State machine',
      content: d => toPlantUml(d.machine),
      fileName: () => 'state-machine.puml',
      mime: 'text/plain',
      hint: 'State machine (chapter 5) as PlantUML, following the my-sdd skeleton (<<initial>> / <<final>> stereotypes, [*] entry and exit).',
    },
    mermaid: {
      label: 'Mermaid',
      content: d => toMermaid(d.machine),
      fileName: () => 'state-machine.mmd',
      mime: 'text/plain',
      hint: 'State machine (chapter 5) as Mermaid stateDiagram-v2 — renders natively in Markdown on GitHub/GitLab.',
    },
  }

  const config = configs[tab]
  const content = config.content(doc)
  const fileName = config.fileName(doc)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(content)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // clipboard blocked (e.g. non-secure context) — the user can select manually
    }
  }

  return (
    <div className="modal-backdrop" onClick={() => setExportOpen(false)}>
      <div className="modal" onClick={e => e.stopPropagation()} role="dialog" aria-label="Export">
        <div className="modal-head">
          <h2>Export</h2>
          <button onClick={() => setExportOpen(false)} aria-label="Close">✕</button>
        </div>
        <div className="modal-tabs">
          {(Object.keys(configs) as Tab[]).map(key => (
            <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>
              {configs[key].label}
            </button>
          ))}
          <span className="spacer" />
          <button onClick={copy}>{copied ? 'Copied ✓' : 'Copy'}</button>
          <button className="primary" onClick={() => downloadText(fileName, content, config.mime)}>
            Download {fileName}
          </button>
          <button onClick={() => downloadText('sdd-document.json', JSON.stringify(doc, null, 2), 'application/json')}>
            Document JSON
          </button>
        </div>
        <pre className="modal-code">{content}</pre>
        <p className="hint">{config.hint}</p>
      </div>
    </div>
  )
}
