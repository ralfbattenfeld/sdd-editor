import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import { useSdd } from '../store'
import { downloadPnml } from '../pnml'
import { PetriCanvas } from './PetriCanvas'
import { PetriInspector } from './PetriInspector'
import { PetriSimPanel } from './PetriSimPanel'
import { PetriAnalysisPanel } from './PetriAnalysisPanel'

const PANEL_HEIGHT_KEY = 'sdd-editor-prototype:petri-side-height'
const MIN_HEIGHT = 160
const MAX_HEIGHT = 640
const DEFAULT_HEIGHT = 300

function clamp(value: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, value)))
}

function readSaved(key: string, fallback: number, min: number, max: number): number {
  const saved = Number(localStorage.getItem(key))
  return saved >= min && saved <= max ? saved : fallback
}

type PanelTab = 'inspector' | 'simulate' | 'analysis'

/**
 * Chapter 7 workspace: the *independent* Petri model — its own places,
 * transitions and initial marking, no longer tied to the state machine of
 * chapter 5 (which it may have been derived from once).
 *
 * Layout mirrors chapter 5: canvas on top, panel below (inspector /
 * firing simulation / net analysis). The canvas edits the model by direct
 * manipulation (drag places, click nodes); the simulation fires the net
 * token by token; the analysis reports deadlocks, impossible joins and
 * choice points from a reachable-state-space exploration.
 */
export function PetriWorkspace() {
  const petri = useSdd(s => s.doc.petri)
  const issues = useSdd(s => s.issues)
  const petriSim = useSdd(s => s.petriSim)
  const setPetriName = useSdd(s => s.setPetriName)
  const addPetriPlace = useSdd(s => s.addPetriPlace)
  const addPetriTransition = useSdd(s => s.addPetriTransition)
  const autoLayoutPetri = useSdd(s => s.autoLayoutPetri)
  const derivePetriFromStateMachine = useSdd(s => s.derivePetriFromStateMachine)

  const [panelTab, setPanelTab] = useState<PanelTab>('inspector')
  const [panelHeight, setPanelHeight] = useState<number>(() =>
    readSaved(PANEL_HEIGHT_KEY, DEFAULT_HEIGHT, MIN_HEIGHT, MAX_HEIGHT))
  const [resizing, setResizing] = useState(false)
  const mainRef = useRef<HTMLDivElement>(null)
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

  const onDerive = () => {
    if (
      (petri.places.length > 0 || petri.transitions.length > 0) &&
      !window.confirm('Replace the current Petri model with the embedding of the state machine? Edits made in this chapter will be lost.')
    ) {
      return
    }
    derivePetriFromStateMachine()
  }

  const petriIssues = issues.filter(i => i.chapter === 'petri')
  const errorCount = petriIssues.filter(i => i.severity === 'error').length

  return (
    <div className="sm-workspace petri-workspace">
      <div className="sm-toolbar">
        <input
          className="machine-name"
          value={petri.name}
          onChange={e => setPetriName(e.target.value)}
          placeholder="Net name (e.g. Order lifecycle)"
          aria-label="Petri net name"
        />
        <button onClick={addPetriPlace} title="Add a place — a condition the process holds tokens in">+ Place</button>
        <button onClick={() => addPetriTransition()} title="Add a transition — an event that fires when all its input places hold a token">+ Transition</button>
        <button onClick={autoLayoutPetri} title="Lay the places out on a grid">Auto layout</button>
        <button
          onClick={onDerive}
          title="Replace this model with the standard embedding of the chapter-4 state machine (one-shot — the chapters then live their own lives)"
        >
          From state machine
        </button>
        <button onClick={() => downloadPnml(petri)} title="Export as PNML — open the net in Renew, WoPeR or CPN Tools">
          Export PNML
        </button>
        <span className="spacer" />
        <div className="sm-tabs" role="tablist" aria-label="Chapter 7 panel">
          <button role="tab" aria-selected={panelTab === 'inspector'} className={panelTab === 'inspector' ? 'active' : ''} onClick={() => setPanelTab('inspector')}>
            Inspector
          </button>
          <button role="tab" aria-selected={panelTab === 'simulate'} className={panelTab === 'simulate' ? 'active' : ''} onClick={() => setPanelTab('simulate')}>
            Simulate
            {petriSim.running && <span className="badge badge-sim">●</span>}
          </button>
          <button role="tab" aria-selected={panelTab === 'analysis'} className={panelTab === 'analysis' ? 'active' : ''} onClick={() => setPanelTab('analysis')}>
            Analysis
            {petriIssues.length > 0 && (
              <span className={`badge ${errorCount > 0 ? 'badge-errors' : ''}`}>
                {errorCount > 0 ? `${errorCount}✕` : `${petriIssues.length}`}
              </span>
            )}
          </button>
        </div>
      </div>

      <div
        className={`sm-main${resizing ? ' resizing' : ''}`}
        ref={mainRef}
        style={{ '--sm-side-height': `${panelHeight}px` } as CSSProperties}
      >
        <div className="sm-canvas">
          <PetriCanvas />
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
          {panelTab === 'inspector' && <PetriInspector />}
          {panelTab === 'simulate' && <PetriSimPanel />}
          {panelTab === 'analysis' && <PetriAnalysisPanel />}
        </aside>
      </div>
    </div>
  )
}
