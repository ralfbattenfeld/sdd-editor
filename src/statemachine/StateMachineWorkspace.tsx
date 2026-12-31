import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import { useSdd } from '../store'
import type { IssueSeverity } from '../types'
import { StateMachineCanvas } from './Canvas'
import { PetriView } from './PetriView'
import { Inspector } from './Inspector'
import { TransitionTable } from './TransitionTable'
import { ValidationPanel } from './ValidationPanel'
import { SimulationPanel } from './SimulationPanel'
import { RenderedDiagram } from './RenderedDiagram'

const SIDE_HEIGHT_KEY = 'sdd-editor-prototype:side-height'
const MIN_SIDE_HEIGHT = 160
const MAX_SIDE_HEIGHT = 640
const DEFAULT_SIDE_HEIGHT = 320

function clamp(value: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, value)))
}

function readSaved(key: string, fallback: number, min: number, max: number): number {
  const saved = Number(localStorage.getItem(key))
  return saved >= min && saved <= max ? saved : fallback
}

/**
 * Chapter 4 workspace: canvas on top, panel below (inspector /
 * verification / transition table / simulation / diagram) — all views bound
 * to the same state machine model.
 *
 * The panel spans the *full width* of the workspace: the eight-column
 * transition table is far more readable for business analysts than squeezed
 * into a side column. Its height is resizable — drag the handle (or use the
 * arrow keys, double-click resets); the height persists in localStorage.
 */
export function StateMachineWorkspace() {
  const machine = useSdd(s => s.doc.machine)
  const issues = useSdd(s => s.issues)
  const sideTab = useSdd(s => s.sideTab)
  const sim = useSdd(s => s.sim)
  const setMachineName = useSdd(s => s.setMachineName)
  const setSideTab = useSdd(s => s.setSideTab)
  const addState = useSdd(s => s.addState)

  const [sideHeight, setSideHeight] = useState<number>(() =>
    readSaved(SIDE_HEIGHT_KEY, DEFAULT_SIDE_HEIGHT, MIN_SIDE_HEIGHT, MAX_SIDE_HEIGHT))
  const [resizing, setResizing] = useState(false)
  /** Main-area view: the state-machine canvas or the derived Petri net. */
  const [mainView, setMainView] = useState<'machine' | 'petri'>('machine')
  const mainRef = useRef<HTMLDivElement>(null)
  /** Latest height — read by the drag-end handler without re-subscribing. */
  const heightRef = useRef(sideHeight)
  useEffect(() => { heightRef.current = sideHeight }, [sideHeight])

  const persist = (value: number) => {
    try {
      localStorage.setItem(SIDE_HEIGHT_KEY, String(value))
    } catch {
      // storage blocked — the size just won't persist
    }
  }

  // Window-level drag listeners — the reliable pattern for resize handles:
  // pointer capture on a thin element can lose events (re-renders, browser
  // quirks), while window listeners keep receiving moves for the whole drag,
  // even when the pointer leaves the handle or passes over the canvas.
  useEffect(() => {
    if (!resizing) return
    const onMove = (event: globalThis.PointerEvent) => {
      if (!mainRef.current) return
      // The handle sits above the panel: its distance to the pointer's y is
      // the panel's height.
      const rect = mainRef.current.getBoundingClientRect()
      setSideHeight(clamp(rect.bottom - event.clientY, MIN_SIDE_HEIGHT, MAX_SIDE_HEIGHT))
    }
    const onUp = () => {
      setResizing(false)
      persist(heightRef.current)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    // Drag feedback across the whole window, incl. over the React Flow canvas.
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

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowUp' || event.key === 'ArrowDown'
      ? (event.key === 'ArrowDown' ? 16 : -16)
      : 0
    if (step === 0 && event.key !== 'Home') return
    event.preventDefault()
    if (event.key === 'Home') {
      setSideHeight(DEFAULT_SIDE_HEIGHT)
      persist(DEFAULT_SIDE_HEIGHT)
      return
    }
    const next = clamp(sideHeight + step, MIN_SIDE_HEIGHT, MAX_SIDE_HEIGHT)
    setSideHeight(next)
    persist(next)
  }

  const counts: Record<IssueSeverity, number> = { error: 0, warning: 0, info: 0 }
  for (const issue of issues) counts[issue.severity] += 1

  return (
    <div className="sm-workspace">
      <div className="sm-toolbar">
        <input
          className="machine-name"
          value={machine.name}
          onChange={e => setMachineName(e.target.value)}
          placeholder="Entity name (e.g. Order)"
          aria-label="State machine name"
        />
        <button onClick={addState}>+ Add state</button>
        <div className="sm-view-toggle" role="tablist" aria-label="Chapter 4 view">
          <button
            role="tab"
            aria-selected={mainView === 'machine'}
            className={mainView === 'machine' ? 'active' : ''}
            onClick={() => setMainView('machine')}
            title="The state-machine canvas — drag states, click edges"
          >
            State machine
          </button>
          <button
            role="tab"
            aria-selected={mainView === 'petri'}
            className={mainView === 'petri' ? 'active' : ''}
            onClick={() => setMainView('petri')}
            title="The derived Petri net — places, transitions and the moving token"
          >
            Petri view
          </button>
        </div>
        <span className="spacer" />
        <div className="sm-tabs" role="tablist">
          <button role="tab" aria-selected={sideTab === 'inspector'} className={sideTab === 'inspector' ? 'active' : ''} onClick={() => setSideTab('inspector')}>
            Inspector
          </button>
          <button role="tab" aria-selected={sideTab === 'validation'} className={sideTab === 'validation' ? 'active' : ''} onClick={() => setSideTab('validation')}>
            Verification
            {issues.length > 0 && (
              <span className={`badge ${counts.error > 0 ? 'badge-errors' : ''}`}>
                {counts.error > 0 ? `${counts.error}✕` : `${issues.length}`}
              </span>
            )}
          </button>
          <button role="tab" aria-selected={sideTab === 'table'} className={sideTab === 'table' ? 'active' : ''} onClick={() => setSideTab('table')}>
            Table
          </button>
          <button role="tab" aria-selected={sideTab === 'simulate'} className={sideTab === 'simulate' ? 'active' : ''} onClick={() => setSideTab('simulate')}>
            Simulate
            {sim.running && <span className="badge badge-sim">●</span>}
          </button>
          <button role="tab" aria-selected={sideTab === 'diagram'} className={sideTab === 'diagram' ? 'active' : ''} onClick={() => setSideTab('diagram')}>
            Diagram
          </button>
        </div>
      </div>

      <div
        className={`sm-main${resizing ? ' resizing' : ''}`}
        ref={mainRef}
        style={{ '--sm-side-height': `${sideHeight}px` } as CSSProperties}
      >
        <div className="sm-canvas">
          {mainView === 'machine' ? <StateMachineCanvas /> : <PetriView />}
        </div>
        <div
          className="sm-resizer"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize the panel below — drag, or use the arrow keys; double-click resets"
          aria-valuenow={sideHeight}
          tabIndex={0}
          title="Drag to resize — double-click resets"
          onPointerDown={onResizePointerDown}
          onDoubleClick={() => {
            setSideHeight(DEFAULT_SIDE_HEIGHT)
            persist(DEFAULT_SIDE_HEIGHT)
          }}
          onKeyDown={onKeyDown}
        />
        <aside className="sm-side">
          {sideTab === 'inspector' && <Inspector />}
          {sideTab === 'validation' && <ValidationPanel />}
          {sideTab === 'table' && <TransitionTable />}
          {sideTab === 'simulate' && <SimulationPanel />}
          {sideTab === 'diagram' && <RenderedDiagram />}
        </aside>
      </div>
    </div>
  )
}
