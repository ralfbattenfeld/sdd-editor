import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, CSSProperties, KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import { useSdd } from '../store'
import {
  SQL_DIALECTS, downloadDbml, downloadSql, exportSqlDdl, importSqlDdl, parseDbml, toDbml,
} from '../dbml'
import type { SqlDialect } from '../dbml'
import { DataModelCanvas } from './DataModelCanvas'
import { DataModelInspector } from './DataModelInspector'
import { DataModelSourcePanel } from './DataModelSourcePanel'
import { DataModelIssuesPanel } from './DataModelIssuesPanel'
import { DataModelBasePanel } from './DataModelBasePanel'
import { DataModelEnumsPanel } from './DataModelEnumsPanel'

const PANEL_HEIGHT_KEY = 'sdd-editor-prototype:datamodel-side-height'
const MIN_HEIGHT = 160
const MAX_HEIGHT = 640
const DEFAULT_HEIGHT = 320

function clamp(value: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, value)))
}

function readSaved(key: string, fallback: number, min: number, max: number): number {
  const saved = Number(localStorage.getItem(key))
  return saved >= min && saved <= max ? saved : fallback
}

type PanelTab = 'inspector' | 'enums' | 'source' | 'issues' | 'base'

/** Does this content look like SQL DDL rather than DBML? */
function looksLikeSql(text: string, filename: string): boolean {
  if (filename.toLowerCase().endsWith('.sql')) return true
  return /\b(CREATE|ALTER|DROP)\s+TABLE\b/i.test(text)
}

/**
 * Chapter 2 workspace: the logical data model — entities (tables) with their
 * attributes and relationships, plus the enums whose values columns may be
 * restricted to, edited structurally on a canvas and in the panels below.
 * DBML is the interchange format, not the editing surface:
 * the "DBML" tab shows the generated source (and its Kroki rendering), the
 * toolbar imports `.dbml` / SQL DDL files and exports both formats (the SQL
 * DDL is the hand-off to the developers, in the selected dialect).
 *
 * Layout mirrors chapter 5: canvas on top, resizable panel below
 * (inspector / DBML source / issues).
 */
export function DataModelWorkspace() {
  const doc = useSdd(s => s.doc)
  const datamodel = doc.datamodel
  const issues = useSdd(s => s.issues)
  const setDatamodelName = useSdd(s => s.setDatamodelName)
  const addEntity = useSdd(s => s.addEntity)
  const addEnum = useSdd(s => s.addEnum)
  const addRelationship = useSdd(s => s.addRelationship)
  const autoLayoutDataModel = useSdd(s => s.autoLayoutDataModel)
  const replaceDataModel = useSdd(s => s.replaceDataModel)
  const hasBaseDataModel = useSdd(s => !!s.doc.base?.dataModel)

  const [panelTab, setPanelTab] = useState<PanelTab>('inspector')
  const selectedEntityId = useSdd(s => s.selectedEntityId)
  const selectedEnumId = useSdd(s => s.selectedEnumId)
  const selectedRelationshipId = useSdd(s => s.selectedRelationshipId)

  // Clicking a box or an edge on the canvas always brings the inspector to
  // the front — the editing surface follows the selection, whatever tab the
  // panel was on before.
  useEffect(() => {
    if (selectedEntityId || selectedEnumId || selectedRelationshipId) setPanelTab('inspector')
  }, [selectedEntityId, selectedEnumId, selectedRelationshipId])
  const [panelHeight, setPanelHeight] = useState<number>(() =>
    readSaved(PANEL_HEIGHT_KEY, DEFAULT_HEIGHT, MIN_HEIGHT, MAX_HEIGHT))
  const [resizing, setResizing] = useState(false)
  const [dialect, setDialect] = useState<SqlDialect>('postgres')
  const mainRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const heightRef = useRef(panelHeight)
  useEffect(() => { heightRef.current = panelHeight }, [panelHeight])

  const persist = (value: number) => {
    try {
      localStorage.setItem(PANEL_HEIGHT_KEY, String(value))
    } catch {
      // storage blocked — the size just won't persist
    }
  }

  // Window-level drag listeners — same reliable pattern as chapter 5.
  useEffect(() => {
    if (!resizing) return
    const onMove = (event: globalThis.PointerEvent) => {
      if (!mainRef.current) return
      const rect = mainRef.current.getBoundingClientRect()
      setPanelHeight(clamp(rect.bottom - event.clientY, MIN_HEIGHT, MAX_HEIGHT))
    }
    const onUp = () => {
      setResizing(false)
      persist(heightRef.current)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    const prevCursor = document.body.style.cursor
    const prevSelect = document.body.style.userSelect
    document.body.style.cursor = 'row-resize'
    document.body.style.userSelect = 'none'
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      document.body.style.cursor = prevCursor
      document.body.style.userSelect = prevSelect
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resizing])

  const onResizePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    setResizing(true)
  }

  const onResizeKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowUp' || event.key === 'ArrowDown'
      ? (event.key === 'ArrowDown' ? 16 : -16)
      : 0
    if (step === 0 && event.key !== 'Home') return
    event.preventDefault()
    if (event.key === 'Home') {
      setPanelHeight(DEFAULT_HEIGHT)
      persist(DEFAULT_HEIGHT)
      return
    }
    const next = clamp(panelHeight + step, MIN_HEIGHT, MAX_HEIGHT)
    setPanelHeight(next)
    persist(next)
  }

  // --- import: sniff DBML vs SQL DDL, replace the model on success ----------
  const onFileChosen = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      const result = looksLikeSql(text, file.name)
        ? importSqlDdl(text, dialect)
        : parseDbml(text)
      if (!result.ok) {
        throw new Error(result.errors.join('\n'))
      }
      if (
        (datamodel.entities.length > 0 || datamodel.relationships.length > 0) &&
        !window.confirm('Replace the current data model with the imported one? Edits made in this chapter will be lost.')
      ) {
        return
      }
      replaceDataModel(result.model)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      window.alert(`Could not import the file as DBML or SQL DDL:\n\n${message.slice(0, 600)}`)
    } finally {
      event.target.value = ''
    }
  }

  // --- exports ----------------------------------------------------------------
  const onExportDbml = () => downloadDbml(datamodel, doc.title)

  const onExportDdl = () => {
    if (datamodel.entities.length === 0) {
      window.alert('The data model is empty — add an entity (or import a .dbml / SQL file) first.')
      return
    }
    const result = exportSqlDdl(toDbml(datamodel), dialect)
    if (!result.ok) {
      window.alert(`The DDL compiler rejected the model:\n\n${result.errors.join('\n').slice(0, 600)}`)
      return
    }
    downloadSql(result.sql, datamodel, doc.title)
  }

  const dmIssues = issues.filter(i => i.chapter === 'datamodel')
  const errorCount = dmIssues.filter(i => i.severity === 'error').length

  return (
    <div className="sm-workspace dm-workspace">
      <div className="sm-toolbar">
        <input
          className="machine-name"
          value={datamodel.name}
          onChange={e => setDatamodelName(e.target.value)}
          placeholder="Model name (e.g. Order lifecycle (data))"
          aria-label="Data model name"
        />
        <button onClick={addEntity} title="Add an entity — a table of the logical model">+ Entity</button>
        <button onClick={addEnum} title="Add an enum — a fixed set of values a column's type can be restricted to">+ Enum</button>
        <button
          onClick={() => addRelationship()}
          disabled={datamodel.entities.length < 2}
          title={datamodel.entities.length < 2
            ? 'A relationship needs two entities — add one more first'
            : 'Add a relationship — the FK column is created (or reused) automatically'}
        >
          + Relationship
        </button>
        <button onClick={autoLayoutDataModel} title="Lay the entities out on a grid — related tables next to each other">Auto layout</button>
        <span className="spacer" />
        <div className="sm-tabs" role="tablist" aria-label="Chapter 2 panel">
          <button role="tab" aria-selected={panelTab === 'inspector'} className={panelTab === 'inspector' ? 'active' : ''} onClick={() => setPanelTab('inspector')}>
            Inspector
          </button>
          <button
            role="tab"
            aria-selected={panelTab === 'enums'}
            className={panelTab === 'enums' ? 'active' : ''}
            onClick={() => setPanelTab('enums')}
            title="The enums whose values columns may be restricted to — rules reference single values"
          >
            Enums
          </button>
          <button role="tab" aria-selected={panelTab === 'source'} className={panelTab === 'source' ? 'active' : ''} onClick={() => setPanelTab('source')}>
            DBML
          </button>
          <button role="tab" aria-selected={panelTab === 'issues'} className={panelTab === 'issues' ? 'active' : ''} onClick={() => setPanelTab('issues')}>
            Issues
            {dmIssues.length > 0 && (
              <span className={`badge ${errorCount > 0 ? 'badge-errors' : ''}`}>
                {errorCount > 0 ? `${errorCount}✕` : `${dmIssues.length}`}
              </span>
            )}
          </button>
          <button
            role="tab"
            aria-selected={panelTab === 'base'}
            className={panelTab === 'base' ? 'active' : ''}
            onClick={() => setPanelTab('base')}
            title={hasBaseDataModel ? 'The embedded base data model — read-only context' : 'Embed a base data model this spec builds on'}
          >
            Base{hasBaseDataModel && <span className="base-tab-dot" aria-hidden="true" />}
          </button>
        </div>
        <button onClick={() => fileInputRef.current?.click()} title="Import a .dbml file, or a SQL DDL script (CREATE TABLE …) — converts through DBML">
          Import…
        </button>
        <button onClick={onExportDbml} title="Download the model as DBML — the common interchange format (dbdiagram.io, Kroki, @dbml tooling)">
          Export DBML
        </button>
        <select
          value={dialect}
          onChange={e => setDialect(e.target.value as SqlDialect)}
          aria-label="SQL dialect for the DDL export"
          title="SQL dialect of the DDL export"
        >
          {SQL_DIALECTS.map(d => (
            <option key={d.value} value={d.value}>{d.label}</option>
          ))}
        </select>
        <button onClick={onExportDdl} title="Download the model as SQL DDL for the developers — the physical hand-off layer">
          Export DDL
        </button>
        <input ref={fileInputRef} type="file" accept=".dbml,.sql,.txt,application/json" hidden onChange={onFileChosen} />
      </div>

      <div
        className={`sm-main${resizing ? ' resizing' : ''}`}
        ref={mainRef}
        style={{ '--sm-side-height': `${panelHeight}px` } as CSSProperties}
      >
        <div className="sm-canvas">
          <DataModelCanvas />
        </div>
        <div
          className="sm-resizer"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize the panel below — drag, or use the arrow keys; double-click resets"
          aria-valuenow={panelHeight}
          tabIndex={0}
          title="Drag to resize — double-click resets"
          onPointerDown={onResizePointerDown}
          onDoubleClick={() => {
            setPanelHeight(DEFAULT_HEIGHT)
            persist(DEFAULT_HEIGHT)
          }}
          onKeyDown={onResizeKeyDown}
        />
        <aside className="sm-side">
          {panelTab === 'inspector' && <DataModelInspector />}
          {panelTab === 'enums' && <DataModelEnumsPanel />}
          {panelTab === 'source' && <DataModelSourcePanel />}
          {panelTab === 'issues' && <DataModelIssuesPanel />}
          {panelTab === 'base' && <DataModelBasePanel />}
        </aside>
      </div>
    </div>
  )
}
