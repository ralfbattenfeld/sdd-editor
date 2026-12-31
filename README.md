# SDD Editor — prototype

Interactive authoring UI for **spec-driven development (SDD) documents**, aimed at
business analysts. It follows the conventions of the [`my-sdd`](../my-sdd) templates:
a functional spec with the chapters **1) Introduction · 2) Use Cases · 3) Sequence
Diagrams · 4) State machine · 5) Functional Rules · 6) Petri model**, transitions in
the notation `trigger [guard] / action`, and traceability from every transition to
the use case and test case that own it.

> Prototype / spike — not production software. Everything is client-side; the
> document is persisted in the browser's localStorage.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
```

Production build: `npm run build` (type-checks with `tsc`, bundles with Vite).

Tests (Vitest + jsdom — editor editability and store persistence):

```bash
npm test
```

## What the prototype does

**Document chapters**

- **Chapter 1 · Introduction** — rich text (TipTap): formatting toolbar (bold,
  italic, headings, lists, undo/redo), placeholder on empty chapters, auto-save.
- **Chapter 2 · Use Cases** — *structured*, mirroring
  `my-sdd/templates/use-case.md`: UC ID, primary/secondary actors, trigger,
  goal, preconditions, a main-flow step table (Step | Actor | Action | System
  response), postcondition, extensions table (Step | Condition | Behavior |
  Back to step) and the business rules exercised. Each use case also shows its
  **triggered state transitions**, derived live from chapter 4 (the transitions
  whose *Use case* column references the UC) — it can never drift out of sync.
  A **Diagram** view renders the **use case diagram** (actors → use cases, via
  PlantUML/Kroki) from the same model — toggle it at the top of the chapter.
- **Chapter 3 · Sequence Diagrams** — *structured and interactive*, one card per
  diagram: **participants** (typed lifelines — `actor`, `participant`,
  `database`, `boundary`, `collections`, `entity`, `control`, `queue`; add,
  rename, reorder, remove) and **messages** (From/To selects, five arrow kinds —
  sync `->`, return `-->`, async `->>`, lost `->x`, self call — plus the label,
  reorderable). The **PlantUML snippet is generated** from the tables (shown
  per card, copyable), so diagram and model can never drift apart; a **Rendered**
  view shows every diagram live via Kroki. Removing a participant cleans up its
  messages. Export files carry the tables (authoritative) *and* the PlantUML
  block; hand-written PlantUML-only blocks import via a fallback parser.
  **⭳ Import PlantUML…** (chapter view bar) turns existing PlantUML into
  editable diagrams: paste source or choose a `.puml` file, preview every
  parsed block live (participants, messages, and an honest list of what was
  skipped), then import. The parser (`src/seqimport.ts`) accepts all eight
  participant kinds with `"Quoted Name" as Alias` / bare declarations, implicit
  participants, every arrow flavour verified against a real renderer (`->`,
  `-->`, `->>`, `->x`, `--x`, `=>`, `==>`, coloured `-[#red]>`, reversed
  `<-`/`<--`, hidden links, …) and `title` lines; `alt`/`loop` fragments,
  notes and activation bars are skipped **with a warning**, because the model
  is a flat message list.
- **Chapter 4** is the state machine workspace.
- **Chapter 5 · Functional Rules** — *structured* table (Rule ID | Description
  | Source), BR-/NFR- refs, reorderable; an **Exercised by** column derived
  from chapter 2's rule references.
- **Chapter 6 · Petri Model** — an **independent, editable Petri net**: its own
  places (circles with initial tokens), transitions (bars) and arcs, with a
  **firing simulation** and a **reachable-state-space analysis** (deadlocks,
  impossible joins, choice points). It can start as the embedding of the
  chapter-4 machine (*From state machine*) and then lives its own life — the
  net can express concurrency and synchronization a single-token state machine
  cannot. **Export PNML** hands the net to Renew / WoPeR / CPN Tools.
- Cross-chapter linking: the transition table's *Use case* column suggests the
  chapter-2 UC refs (datalist), so canvas, table and use cases stay consistent.
- The document title, all chapter content and the state machine auto-save to
  localStorage; **Load…** / **Export… → Document JSON / Markdown / AsciiDoc**
  move documents in and out.
  Older documents are **migrated automatically** on load (`src/migrate.ts`) —
  v1 (chapters 2/5 as free HTML) is parsed into the structured model, v2 (no
  sequence-diagram chapter) gets an empty chapter 3, documents predating
  chapter 6 get a Petri model derived from the state machine. Nothing is lost.
- Seeded with the `my-sdd` worked example (order lifecycle: Created → Paid →
  Shipped → Delivered / Cancelled, transitions T-01…T-07 including the
  self-loop "Order cancelled after payment → rejected", use cases UC-01…UC-03,
  two sequence diagrams — "Place order" and the BR-02 rejection path — rules
  BR-01/BR-02 + NFRs).

**State machine workspace (chapter 4)**

- **Canvas** (React Flow): drag states around, drag from a state's right handle
  onto another state to create a transition, click to select, `Auto layout`
  arranges states left-to-right by depth. The `[*]` start dot renders entry
  transitions (`[*] --> Created : Order placed [stock available] / Reserve stock`).
- **Canvas above, panel below**: the panel (inspector / verification / table /
  simulation / diagram) spans the **full width** of the workspace — the
  eight-column transition table is far more readable than in a side column.
  Drag the horizontal handle between canvas and panel (or focus it and use the
  arrow keys; double-click / `Home` resets) to resize its height; the height
  persists in localStorage. The whole app is responsive (the chapter sidebar
  becomes a horizontal strip, the toolbar and export modal wrap).
- **Inspector** (bottom panel): edit the selected state (name, description,
  initial/final) or transition (source, target, trigger, guard, action,
  use-case ref, test ref).
- **Table tab**: the transition table with the my-sdd columns
  (`# | Source | Trigger | Guard | Action | Target | Use case | Test ref`) —
  fully editable, two-way bound to the canvas — plus a **completeness matrix**
  (state × trigger) that highlights cells without a defined reaction.
- **Verification tab**: live checks on the *state machine* on every edit; click
  an issue to jump to and center the offending state/edge on the canvas. Issues
  also color the canvas elements (red = error, amber = warning). The
  cross-chapter checks of the whole document live in the **document check**
  (top bar) — see below.
- **Simulate tab**: walk the machine event by event. The current state glows
  green on the canvas, edges that cannot fire from it are dimmed, and every
  trigger is offered — those *without* a transition from the current state are
  marked **ignored** (the my-sdd rule "every trigger needs a defined reaction or
  an explicit ignored entry" becomes visible during review). Guards with multiple
  matches are resolved by picking the transition whose guard holds; the log
  records every step (`Undo` / `Restart` / `Stop`). Reaching a final state ends
  the walk with a notice.
- **Diagram tab**: the **rendered PlantUML diagram** of the current machine,
  live and debounced — rendered by a Kroki server (`POST /plantuml/svg`, plain
  text body, no client-side encoding). Privacy note: by default the source goes
  to the public `kroki.io`; self-host Kroki/PlantUML and change `KROKI_URL` in
  `src/plantuml.ts` for intranet use. The export dialog works offline regardless.
- **Petri view** (toolbar toggle next to *+ Add state*): the machine **derived
  as a Petri net** — places (circles, double ring = final), transition bars,
  arcs place→bar→place — and, the point of the view, the **token**: a dot on
  the place of the current marking. It is live — while the simulation runs the
  token moves with every event — which makes concurrency, synchronization and
  conflicts visible in a way the single-token state walk hides. Read-only:
  clicks select the underlying state/transition; the net is never stored
  (`buildPetriNet` is a pure function over the model), so it can never drift
  from the machine.

**Petri model workspace (chapter 6)**

The independent net — the full Option B. Same layout as chapter 4 (canvas
above, resizable panel below), three tabs plus toolbar actions:

- **Canvas** (React Flow): places are circles (double ring = **end place** —
  tokens arriving there complete the process), transitions are bars at the
  centroid of their connected places, arcs are place→bar / bar→place. Drag
  places; click nodes to select. The token shows the marking: one dot, or a
  count badge when a place holds several tokens.
- **Editing**: *+ Place* / *+ Transition* in the toolbar; the **inspector**
  edits the selection — places (name, description, **initial tokens**, end
  place), transitions (name, use-case ref with a datalist of the real UC refs,
  test ref) and the **arcs as checkbox lists** (input places = preconditions,
  output places = postconditions). *Auto layout* grids the places; *From state
  machine* replaces the net with the standard embedding of chapter 4 (one-shot,
  with a confirmation — after that the chapters live their own lives); old
  documents predating the chapter get exactly that derivation on migration.
- **Firing semantics** (unweighted arcs): a transition is *enabled* when every
  input place holds a token; firing consumes one token from each input and
  produces one on each output. **Simulate**: start from the initial marking,
  click green (enabled) transitions — on the canvas or in the panel — watch
  the marking move, `Undo` / `Stop` any time. The panel shows the live
  marking, the firing log, and the two verdicts that matter: **✓ Process
  complete** (every token in an end place, nothing enabled) or **Dead end**
  (nothing enabled while tokens sit outside end places).
- **Analysis tab** — live, on every edit, as part of the document check:
  structural sanity (names, unknown place refs, token producers/consumers,
  duplicate names), **deadlocks**, **joins that can never complete**,
  never-enabled transitions, **choice points** (two transitions competing for
  one place — info, because choice is native to Petri nets) and **token
  accumulation** on resources. The engine explores the full reachable state
  space (BFS over markings, capped at 2000) — `analyzePetri` is a pure
  function (`src/petrianalysis.ts`), and click-to-focus selects the offending
  place/transition on the canvas.
- **Export PNML** — the net as PNML 2.0 (`ptnet` grammar: places with
  `<initialMarker>`, transitions, unweighted arcs, graphics positions) for
  Renew, WoPeR, CPN Tools and friends (`src/pnml.ts`). The end-place flag is
  an editor annotation — PNML's ptnet grammar has no such notion.
- Chapter 6 travels in the Markdown/AsciiDoc exports (`## 6. Petri Model` —
  places table with initial tokens, transitions table with **place names** in
  the arc columns); files predating the chapter import with a net derived from
  the machine.

**Verification checks**

| Check | Severity |
|---|---|
| No states at all | error |
| No initial state (and no entry transition from `[*]`) | error |
| More than one initial state | warning |
| Transition without a trigger | error |
| Transition referencing an unknown state | error |
| Dead end: non-final state without outgoing transitions | error |
| Final state leading back into the lifecycle | error |
| Same source + trigger fires multiple transitions (guards needed) | warning |
| Unreachable state (no path from the initial state) | warning |
| Non-final state that can never reach a final state | warning |
| Transitions without complete use case / test reference | info |

**Document check — cross-chapter consistency**

The state machine is verified *within itself*, the Petri model by a
reachable-state-space analysis (chapter 6), and the **document check** verifies
*between* the chapters, so the definitions stay consistent with each other.
Every issue carries the chapter to fix; click the summary in the top bar to
open it, then *Show* (canvas) or *Go to …* (chapter). Issues are also flagged
inline: the offending UC ref / rule ref / diagram turns red in its chapter.

| Check | Severity |
|---|---|
| Use case without a reference / title | error / warning |
| Duplicate use case or rule reference | error |
| Use case exercises a rule that does not exist (chapter 5) | error |
| Business rule (BR-) exercised by no use case | warning |
| Non-functional rule not linked from any use case | info |
| Transition's *Use case* column names a use case that does not exist | error |
| Petri transition's use-case reference names a use case that does not exist | error |
| Sequence diagram's use-case link names a use case that does not exist | error |
| Sequence diagram without participants / dangling messages | warning / error |
| Diagram missing the linked use case's primary actor among its lifelines | info |
| Use case triggers no transition (coverage note) | info |
| Use case not illustrated by any sequence diagram (coverage note) | info |

Each sequence diagram carries a **use-case link** (chapter 3 card header,
suggested from the chapter-2 refs) — the traceability anchor of the diagram
checks; it round-trips through the Markdown/AsciiDoc exports
(`**Use case:** UC-01` / `*Use case:* UC-01`).

**Coupling map — the whole document as one graph**

The **🗺 Coupling map** button (top bar) opens a full-screen graph of every
entity that carries a cross-chapter reference — functional rules, use cases,
sequence diagrams and the state machine's transitions — wired by the reference
columns between them, laid out in chapter columns (rules | use cases |
diagrams, transitions grouped in a band under the use cases they trigger):

- **green wire** = the reference resolves; **red dashed wire** = dangling —
  it ends in a red stub marking the missing entity where it ought to be
  (deduplicated, so two UCs referencing `BR-99` share one stub);
- **node colors** mirror the verification: green = consistent, amber =
  warning, red = error, blue chips = info notes (`no diagram`, `not
  exercised`, …); machine errors on a transition color the transition node;
- **click a node** to jump to the chapter where it is edited (transitions also
  select on the machine canvas); click a stub to open the document check;
- deterministic layout (a pure function over the model — `buildCouplingGraph`),
  so the map is stable across edits; Escape or ✕ closes it.

**Export / Save / Load — Markdown & AsciiDoc**

- **Markdown** and **AsciiDoc** tabs in the *Export…* dialog produce the
  **whole specification in one file** — all six chapters:
  1. Introduction (the rich-text chapter, converted),
  2. Use Cases — opens with a **PlantUML use case diagram** block (actors →
     use cases), then each UC's field table, goal, preconditions, main-flow
     step table, postcondition, extensions table and rules exercised (the
     my-sdd use-case template),
  3. Sequence Diagrams — per diagram: the **use-case link** (the traceability
      anchor of the diagram checks), a **PlantUML block** plus the
     **participants table** (`Name | Kind`) and **messages table**
     (`# | From | To | Type | Message`); the tables are authoritative on
     import, the PlantUML block renders and serves as a fallback for
     hand-written files,
  4. State Machine (a PlantUML block **plus** the my-sdd transition table —
     the table is authoritative on import),
  5. Functional Rules (Rule ID | Description | Source),
  6. Petri Model (places with their initial tokens, transitions with the
     arc columns as **place names** — unknown names in a hand-written file
     create the place on import).
  The embedded diagrams are **derived** — the importers regenerate them from
  the use cases / diagrams / machine, so they never round-trip as stale data.
  Chapters are located by heading *name*, so files exported before chapter 3
  existed (state machine numbered 3) still load — and files predating
  chapter 6 import with a Petri model derived from the machine.
- **Download** saves `<title>.md` / `<title>.adoc`; *Document JSON* stays
  available for the full-fidelity round-trip.
- **Load…** (top bar) reads `.json`, `.md` or `.adoc` back into the editor —
  the importers parse exactly what the exporters write, so
  export → load → export is stable (round-trip tested). Node positions are
  re-laid out with *Auto layout* on import (files carry no coordinates).
- **⭳ Import PlantUML…** (chapter 3 view bar) is the diagram-level counterpart:
  paste PlantUML or pick a `.puml` file and every `@startuml` block becomes a
  new editable diagram — with a live preview and warnings for anything the flat
  model cannot carry (fragments, notes). It shares its parser with the
  hand-written-file fallback of the Markdown/AsciiDoc importers.
- Heading levels are shifted so the introduction nests under its chapter
  heading in the rendered document.

**Diagram exports**

- **Use case diagram** tab — PlantUML generated from chapter 2: every actor
  (primary + secondary, de-duplicated) linked to each use case inside a system
  boundary (the entity name). Download as `use-case-diagram.puml`.
- **Sequence diagrams** tab — every diagram of chapter 3 as PlantUML, one
  `@startuml`/`@enduml` block per diagram. Download as `sequence-diagrams.puml`.
- **State machine** tab — PlantUML following `my-sdd/templates/state-transition.puml`:
  `hide empty description`, `<<initial>>` / `<<final>>` stereotypes with the
  same skinparam colors, `[*]` entry/exit transitions.
- **Mermaid** (`stateDiagram-v2`) — renders natively in Markdown on GitHub/GitLab.
- **Document JSON** — the full document (all chapters + machine), reloadable via
  *Load…*.

## Architecture

```
src/
├── types.ts          # domain model: DocumentModel, UseCase, SequenceDiagram, FunctionalRule, StateMachine…
├── sample.ts         # seeded order-lifecycle example (from my-sdd/examples)
├── store.ts          # zustand store — the document model is the single source of truth
├── migrate.ts        # v1 (free-HTML chapters) → structured model; v2 → v3 (diagrams) migration
├── validation.ts     # state machine verification rules (pure functions over the model)
├── crosscheck.ts     # cross-chapter consistency checks (UC ↔ rules ↔ transitions ↔ diagrams)
├── petri.ts          # Petri-net derivation of the state machine (pure: places, bars, arcs, marking)
├── petrianalysis.ts  # chapter 6: firing semantics + reachable-state-space analysis (pure)
├── pnml.ts           # chapter 6: PNML 2.0 export (Renew / WoPeR / CPN Tools)
├── DocumentCheckModal.tsx # the document check — all issues grouped by chapter
├── coupling.ts       # coupling-map graph builder (pure: entities, wires, deterministic layout)
├── CouplingMap.tsx   # full-screen React Flow view of the coupling graph
├── simulation.ts     # simulation helpers (pure functions over the model)
├── layout.ts         # auto-layout: states left-to-right by depth
├── richtext.ts       # HTML ↔ Markdown / AsciiDoc converters (chapter 1)
├── serialization.ts  # whole document ↔ Markdown / AsciiDoc + importers (incl. sequence diagrams)
├── seqimport.ts      # standalone PlantUML sequence parser ("Import PlantUML…" dialog + file fallback)
├── exporters.ts      # PlantUML / Mermaid generation (use case, sequence, state machine) + download
├── plantuml.ts       # render PlantUML source to SVG via a Kroki server
├── PlantUmlView.tsx  # shared live-rendering view (debounced Kroki, error + retry)
├── App.tsx           # shell: topbar, chapter sidebar, chapter routing
├── document/
│   ├── ChapterEditor.tsx       # TipTap rich text (chapter 1)
│   ├── UseCasesChapter.tsx     # structured use cases + diagram view (chapter 2)
│   ├── SequencesChapter.tsx    # structured sequence diagrams + rendered view (chapter 3)
│   ├── SequenceImportDialog.tsx # paste/file PlantUML → live preview → import (chapter 3)
│   └── RulesChapter.tsx        # structured functional rules (chapter 5)
└── statemachine/
    ├── StateMachineWorkspace.tsx  # toolbar + canvas + bottom panel layout (machine / Petri toggle)
    ├── Canvas.tsx                # React Flow: views derived from the model
    ├── PetriView.tsx             # the derived Petri net — places, bars, live token, legend
    ├── Inspector.tsx             # edit selected state / transition
    ├── TransitionTable.tsx       # transition table + completeness matrix
    ├── ValidationPanel.tsx       # issues list, click-to-focus
    ├── SimulationPanel.tsx       # event-by-event walk with log
    ├── RenderedDiagram.tsx       # live PlantUML rendering (Kroki)
    └── ExportModal.tsx           # Markdown / AsciiDoc / PlantUML / Mermaid / JSON export
└── petrimodel/
    ├── PetriWorkspace.tsx        # toolbar + canvas + bottom panel layout (chapter 6)
    ├── PetriCanvas.tsx           # React Flow: places, bars, arcs, live marking, fire-on-click
    ├── PetriInspector.tsx        # edit selected place / transition / arcs (checkbox lists)
    ├── PetriSimPanel.tsx         # firing simulation: marking, log, undo, dead-end verdicts
    └── PetriAnalysisPanel.tsx    # net analysis issues, click-to-focus
```

Key decisions:

- **One model, three views.** The canvas, the transition table and the
  verification panel all read and write the same JSON model in the store —
  editing a table row moves the edge on the canvas immediately.
- **Model owns positions.** Dragging a node persists its position into the
  model (on drag end), so exports and reloads are stable.
- **Verification is a pure function** (`validateMachine` + `validateCrossReferences`,
  combined by `validateDocument`) — trivially unit testable and portable to a
  backend later. Every issue carries its chapter, so the UI can group, navigate
  and highlight without re-deriving anything.
- **No backend yet.** localStorage persistence is enough to evaluate the UX.

## Next steps (toward a real tool)

1. **Backend**: store documents server-side (Spring Boot would fit), versioning
   per chapter, concurrent editing.
2. **Test generation from simulation**: export the simulated walks as test cases
   (the TC refs!) — each path through the machine becomes a test.
3. **SCXML import/export** (W3C) as a standards-based interchange format.
4. **Guards with typed data fields**: declare the entity's data fields once and
   validate guard expressions against them — then the simulator could evaluate
   guards instead of asking which one holds.
5. **Multi-entity specs**: a spec can contain several state machines (Order,
   Contract, Request…), each with its own chapter section.
6. **Doc export**: render the whole SDD (chapters + diagram) to docx/PDF/HTML,
   e.g. via the Kroki server or a headless renderer.
7. **Per-step transition links**: tag individual main-flow steps with T-NN
   references so a use case maps to the machine step by step.
8. **Sequence-diagram fragments**: `alt` / `opt` / `loop` / `par` groups and
   activation bars — the current model is a flat message list; fragments would
   need a nesting structure (and the export/import tables a group column).