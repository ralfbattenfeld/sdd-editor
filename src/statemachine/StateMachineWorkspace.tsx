import { useRef, useState } from 'react'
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

const SIDE_WIDTH_KEY = 'sdd-editor-prototype:side-width'
const SIDE_HEIGHT_KEY = 'sdd-editor-prototype:side-height'
const MIN_SIDE = 260
const MAX_SIDE = 720
const DEFAULT_SIDE = 400
const MIN_SIDE_HEIGHT = 160
const MAX_SIDE_HEIGHT = 640
const DEFAULT_SIDE_HEIGHT = 320
/** Must match the CSS breakpoint where .sm-main switches to a column. */
const STACKED_QUERY = '(max-width: 900px)'

function clamp(value: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, value)))
}

function readSaved(key: string, fallback: number, min: number, max: number): number {
  const saved = Number(localStorage.getItem(key))
  return saved >= min && saved <= max ? saved : fallback
}

/**
 * Chapter 4 workspace: canvas on the left, side panel (inspector /
 * verification / transition table / simulation / diagram) on the right —
 * all views bound to the same state machine model.
 *
 * The side panel is resizable: drag the handle (or use the arrow keys,
 * double-click resets). The width persists in localStorage. On narrow
 * screens the layout stacks vertically instead (see the media query).
 */
export function StateMachineWorkspace() {
  const machine = useSdd(s => s.doc.machine)
  const issues = useSdd(s => s.issues)
  const sideTab = useSdd(s => s.sideTab)
  const sim = useSdd(s => s.sim)
  const setMachineName = useSdd(s => s.setMachineName)
  const setSideTab = useSdd(s => s.setSideTab)
  const addState = useSdd(s => s.addState)

  const [sideWidth, setSideWidth] = useState<number>(() =>
    readSaved(SIDE_WIDTH_KEY, DEFAULT_SIDE, MIN_SIDE, MAX_SIDE))
  const [sideHeight, setSideHeight] = useState<number>(() =>
    readSaved(SIDE_HEIGHT_KEY, DEFAULT_SIDE_HEIGHT, MIN_SIDE_HEIGHT, MAX_SIDE_HEIGHT))
  const [resizing, setResizing] = useState(false)
  /** Main-area view: the state-machine canvas or the derived Petri net. */
  const [mainView, setMainView] = useState<'machine' | 'petri'>('machine')
  const mainRef = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)

  const persist = (key: string, value: number) => {
    try {
      localStorage.setItem(key, String(value))
    } catch {
      // storage blocked — the size just won't persist
    }
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragging.current = true
    setResizing(true)
    event.currentTarget.setPointerCapture(event.pointerId)
    event.preventDefault()
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current || !mainRef.current) return
    const rect = mainRef.current.getBoundingClientRect()
    if (window.matchMedia(STACKED_QUERY).matches) {
      // stacked layout: the handle resizes the side panel's height
      const next = clamp(rect.bottom - event.clientY, MIN_SIDE_HEIGHT, MAX_SIDE_HEIGHT)
      setSideHeight(next)
      persist(SIDE_HEIGHT_KEY, next)
    } else {
      // side-by-side layout: the handle resizes the side panel's width
      const next = clamp(rect.right - event.clientX, MIN_SIDE, MAX_SIDE)
      setSideWidth(next)
      persist(SIDE_WIDTH_KEY, next)
    }
  }
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragging.current = false
    setResizing(false)
    event.currentTarget.releasePointerCapture(event.pointerId)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const stacked = window.matchMedia(STACKED_QUERY).matches
    const step = event.key === 'ArrowUp' || event.key === 'ArrowDown'
      ? (event.key === 'ArrowDown' ? 16 : -16)
      : event.key === 'ArrowLeft' ? 16 : event.key === 'ArrowRight' ? -16 : 0
    if (step === 0 && event.key !== 'Home') return
    event.preventDefault()
    if (event.key === 'Home') {
      if (stacked) { setSideHeight(DEFAULT_SIDE_HEIGHT); persist(SIDE_HEIGHT_KEY, DEFAULT_SIDE_HEIGHT) }
      else { setSideWidth(DEFAULT_SIDE); persist(SIDE_WIDTH_KEY, DEFAULT_SIDE) }
      return
    }
    if (stacked) {
      const next = clamp(sideHeight + step, MIN_SIDE_HEIGHT, MAX_SIDE_HEIGHT)
      setSideHeight(next)
      persist(SIDE_HEIGHT_KEY, next)
    } else {
      const next = clamp(sideWidth + step, MIN_SIDE, MAX_SIDE)
      setSideWidth(next)
      persist(SIDE_WIDTH_KEY, next)
    }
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
        style={{
          '--sm-side-width': `${sideWidth}px`,
          '--sm-side-height': `${sideHeight}px`,
        } as CSSProperties}
      >
        <div className="sm-canvas">
          {mainView === 'machine' ? <StateMachineCanvas /> : <PetriView />}
        </div>
        <div
          className="sm-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize the side panel — drag, or use the arrow keys; double-click resets"
          aria-valuenow={sideWidth}
          tabIndex={0}
          title="Drag to resize — double-click resets"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onDoubleClick={() => {
            if (window.matchMedia(STACKED_QUERY).matches) {
              setSideHeight(DEFAULT_SIDE_HEIGHT)
              persist(SIDE_HEIGHT_KEY, DEFAULT_SIDE_HEIGHT)
            } else {
              setSideWidth(DEFAULT_SIDE)
              persist(SIDE_WIDTH_KEY, DEFAULT_SIDE)
            }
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
