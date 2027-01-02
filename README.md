# SDD Editor — prototype

Interactive authoring UI for **spec-driven development (SDD) documents**, aimed at
business analysts. It follows the conventions of the [`my-sdd`](../my-sdd) templates:
a functional spec with the chapters **1) Introduction · 2) Data Model · 3) Use
Cases · 4) Sequence Diagrams · 5) State machine · 6) Functional Rules · 7) Petri
model**, transitions in the notation `trigger [guard] / action`, and traceability
from every transition to the use case and test case that own it.

> Prototype / spike — not production software. Everything is client-side; the
> document is persisted in the browser's localStorage.

> 📖 **New here?** The detailed [User Guide](docs/user-guide.adoc) (also as
> [PDF](docs/user-guide.pdf)) walks through the
> editor chapter by chapter — authoring, verification, simulation, the coupling map,
> import/export and the conventions the document lives by.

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

The two built-in sample documents are also written as loadable files into
`samples/` (JSON + Markdown each — open them with *Load…*):

```bash
npm run generate:samples
```

## Authoring workflow

The editor guides a business analyst through a recommended order — the sidebar
shows a **status dot** per chapter (grey = no content yet · green = content, no
open issues · amber = open issues), every empty chapter carries a **Start
here** card explaining what belongs in it, and the **document check** suggests
the **next step**:

1. **Start from something** — load a sample (top bar) or an existing document
   (*Load…*); the data model imports from DBML/SQL and diagrams from PlantUML,
   so typing is the exception, not the rule.
2. **Introduction (ch. 1)** — overview, scope, actors: the vocabulary the
   other chapters reuse (actor names must match — the check enforces it).
3. **Use cases (ch. 3)** — what users do: one card per goal, in business
   language. Rule references can be added afterwards.
4. **Functional rules (ch. 6)** — extract the constraints behind the flows as
   BR-/NFR- cards, then reference them from the use cases: "Exercised by"
   lights up in the rule card header, unexercised rules get flagged.
5. **Data model (ch. 2)** — every data-flavoured rule becomes a column; or
   import the existing schema and skip the typing.
6. **Sequence diagrams (ch. 4)** — one per use case. **New from use case…**
   scaffolds a diagram from the main flow (a lifeline per actor plus a
   `System` placeholder, one arrow per flow step) — refine the skeleton
   instead of building from scratch.
7. **State machine (ch. 5)** — only if the domain has a lifecycle; every
   transition references a use case and a test case.
8. **Petri model (ch. 7)** — for a guided document it is *derived* from the
   machine (*From state machine*); reviewing its analysis is enough, editing
   it by hand is optional power-user territory.

Throughout, the **document check** (top bar) is the referee: zero
errors/warnings means consistent, info notes are coverage hints — and its
*Next step* box always says what to author next.

## What the prototype does

**Document chapters**

- **Chapter 1 · Introduction** — rich text (TipTap): formatting toolbar (bold,
  italic, headings, lists, undo/redo), placeholder on empty chapters, auto-save.
- **Chapter 2 · Data Model** — the **logical data model**, edited structurally
  (never as markdown tables): entities (tables) with their attributes on an
  interactive **ER canvas** (React Flow), relationships as labeled edges
  (N:1 / 1:N / 1:1 / N:M), and an **inspector** for the DBML column settings
  (pk, not null, unique, increment, default, note). **DBML is the interchange
  format**, not the editing surface: the **DBML tab** shows the generated
  source plus its live Kroki rendering, **Import…** reads `.dbml` files *or*
  SQL DDL scripts (converted through DBML), **Export DBML** hands the model to
  dbdiagram.io / Kroki / any `@dbml` tooling, and **Export DDL** produces the
  physical SQL for the developers (PostgreSQL / MySQL / SQL Server / Oracle).
  Adding a relationship creates (or reuses) the FK column automatically.
- **Chapter 3 · Use Cases** — *structured*, mirroring
  `my-sdd/templates/use-case.md`: UC ID, primary/secondary actors, trigger,
  goal, preconditions, a main-flow step table (Step | Actor | Action | System
  response), postcondition, extensions table (Step | Condition | Behavior |
  Back to step) and the business rules exercised. The **UML relations**
  «include» (a list of UC refs whose behaviour is folded into this use case)
  and «extend» (one UC ref this use case extends) are edited per card with a
  datalist of the other UC refs — unknown refs light up, and the Diagram view
  draws them as dashed arrows. Each use case also shows its
  **triggered state transitions**, derived live from chapter 5 (the transitions
  whose *Use case* column references the UC) — it can never drift out of sync.
  A **Diagram** view renders the **use case diagram** (actors → use cases →
  relations, via PlantUML/Kroki) from the same model — toggle it at the top of
  the chapter.
- **Chapter 4 · Sequence Diagrams** — *structured and interactive*, one card per
  diagram: **participants** (typed lifelines — `actor`, `participant`,
  `database`, `boundary`, `collections`, `entity`, `control`, `queue`; add,
  rename, reorder, remove), **messages** (From/To selects, five arrow kinds —
  sync `->`, return `-->`, async `->>`, lost `->x`, self call — plus the label,
  reorderable) and **fragments** — `alt` (one condition per branch), `opt` and
  `loop` frames grouping consecutive messages, assigned per message through
  Fragment/Branch selects (single level only; non-consecutive members, unknown
  refs and stray branches are flagged). The **PlantUML snippet is generated**
  from the tables (shown per card, copyable — fragments render as PlantUML
  frames), so diagram and model can never drift apart; a **Rendered** view
  shows every diagram live via Kroki. Removing a participant cleans up its
  messages; removing a fragment releases its messages. Export files carry the
  tables (authoritative) *and* the PlantUML block; hand-written PlantUML-only
  blocks import via a fallback parser.
  **New from use case…** (chapter view bar) scaffolds a diagram from a use
  case's main flow — one lifeline per actor plus a `System` placeholder, a sync
  arrow per actor step and a return arrow per system response
  (`src/sequenceScaffold.ts`) — so the analyst refines a skeleton instead of
  building from scratch.
  **⭳ Import PlantUML…** (chapter view bar) turns existing PlantUML into
  editable diagrams: paste source or choose a `.puml` file, preview every
  parsed block live (participants, messages, fragments, and an honest list of
  what was skipped), then import. The parser (`src/seqimport.ts`) accepts all
  eight participant kinds with `"Quoted Name" as Alias` / bare declarations,
  implicit participants, every arrow flavour verified against a real renderer
  (`->`, `-->`, `->>`, `->x`, `--x`, `=>`, `==>`, coloured `-[#red]>`, reversed
  `<-`/`<--`, hidden links, …) and `title` lines; top-level `alt`/`opt`/`loop`
  fragments are parsed into the model (nested frames and
  `par`/`group`/`break`/`critical` are reported and their messages stay with
  the surrounding fragment); notes and activation bars are skipped **with a
  warning**.
- **Chapter 5** is the state machine workspace.
- **Chapter 6 · Functional Rules** — full-width rule cards (Rule ID,
  Description, Source — both text areas span the whole page), BR-/NFR- refs,
  reorderable; each card header shows the use cases that exercise it, derived
  from chapter 3's rule references.
- **Chapter 7 · Petri Model** — an **independent, editable Petri net**: its own
  places (circles with initial tokens), transitions (bars) and arcs, with a
  **firing simulation** and a **reachable-state-space analysis** (deadlocks,
  impossible joins, choice points). It can start as the embedding of the
  chapter-5 machine (*From state machine*) and then lives its own life — the
  net can express concurrency and synchronization a single-token state machine
  cannot. **Export PNML** hands the net to Renew / WoPeR / CPN Tools.
- Cross-chapter linking: the transition table's *Use case* column suggests the
  chapter-3 UC refs (datalist), so canvas, table and use cases stay consistent.
- The document title, all chapter content and the state machine auto-save to
  localStorage; **Load…** / **Export… → Document JSON / Markdown / AsciiDoc**
  move documents in and out.
  Older documents are **migrated automatically** on load (`src/migrate.ts`) —
  v1 (use cases and rules as free HTML) is parsed into the structured model,
  v2 (no sequence-diagram chapter) gets an empty chapter 4, documents predating
  chapter 2 get an empty data model, documents predating chapter 7 get a Petri
  model derived from the state machine, documents predating the use-case
  relations / sequence fragments get empty ones. Nothing is lost.
- **Two built-in sample documents**, picked from the **Sample…** selector in the
  top bar (each replaces the current document after a confirmation):
  - **Order lifecycle** (seeded on first start) — the `my-sdd` worked example:
    Created → Paid → Shipped → Delivered / Cancelled, transitions T-01…T-07
    including the self-loop "Order cancelled after payment → rejected", use
    cases UC-01…UC-03, two sequence diagrams — "Place order" and the BR-02
    rejection path — rules BR-01/BR-02 + NFRs, and the webshop data model
    customer / order / order_item / product with its three many-to-one
    relationships.
  - **Kitchensink member registry** — extracted from the WildFly `kitchensink`
    quickstart: the same member record reached through two doors (JSF web form
    + REST API), the Bean-Validation constraints as business rules BR-01…BR-07,
    the registration-attempt machine (Entered → Checked → Registered / Rejected,
    including the 400 field-map and 409 "Email taken" paths), four use cases and
    four sequence diagrams, and a single-table data model. TC-03/TC-04 name the
    negative tests the spec calls for but the quickstart does not ship.
  Both samples travel as loadable files under `samples/` (JSON + Markdown,
  `npm run generate:samples`), generated from the very builders the app seeds
  from — they can never drift apart.

**State machine workspace (chapter 5)**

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

**Data model workspace (chapter 2)**

Same layout as chapter 5 (canvas above, resizable panel below), three tabs plus
toolbar actions:

- **Canvas** (React Flow): entities are boxes listing their attributes
  (name, type, and the column settings as badges — **PK** gold, **FK** blue,
  **NN** gray, **UQ** purple, **INC** green); relationships are edges labeled
  with their cardinality (N:1 / 1:N / 1:1 / N:M). Drag entities, click a box
  or an edge to edit it; the FK badge marks the endpoint column a directional
  relationship hangs on. Verification colors the boxes (red = error, amber =
  warning), so canvas and document check agree at a glance.
- **Editing**: *+ Entity* / *+ Relationship* in the toolbar (a relationship
  needs two entities); the **inspector** edits the selection — entities (name,
  description) and their attributes (name, type, default as a DBML literal,
  pk / not null / unique / increment flags, description), relationships
  (cardinality, endpoint entities + columns — changing an entity re-picks its
  column automatically). **Adding a relationship creates the FK column** on
  the many side (reusing an existing `<entity>_id` when it is there), typed
  like the referenced key — analysts never type FK columns by hand. *Auto
  layout* grids the entities.
- **DBML tab** — the generated DBML source (read-only; the structured editors
  own the model) plus its **live Kroki rendering** (`POST /dbml/svg`) — the
  proof that the model is valid DBML, and exactly what *Export DBML* writes.
- **Issues tab** — the data model's verification (names, keys, types,
  relationship endpoints) with the same *Show* jump the document check uses.
- **Import…** reads a `.dbml` file or a SQL DDL script (`CREATE TABLE …` —
  converted to DBML first, in the selected dialect); **Export DBML** downloads
  `<model>-datamodel.dbml`; **Export DDL** downloads `<model>-schema.sql` for
  the developers in the selected dialect (PostgreSQL / MySQL / SQL Server /
  Oracle, notes become SQL comments). Conversion goes through the official
  `@dbml/core` toolchain (`src/dbml.ts`) — a real parse, not regex.
- Chapter 2 travels in the Markdown/AsciiDoc exports as a **DBML block**
  (`## 2. Data Model` + `Model: <name>` + a ` ```dbml ` fence / `[dbml]`
  listing) — no tables; files predating the chapter import with an empty
  model. Known v1 limits: enum *definitions* do not travel (type names stay
  strings), named / composite / non-unique indexes and schemas are physical
  detail the logical model does not carry, and DBML v13 has no syntax for
  relationship notes (entity/attribute descriptions do travel).

**Petri model workspace (chapter 7)**

The independent net — the full Option B. Same layout as chapter 5 (canvas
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
  machine* replaces the net with the standard embedding of chapter 5 (one-shot,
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
- Chapter 7 travels in the Markdown/AsciiDoc exports (`## 7. Petri Model` —
  places table with initial tokens, transitions table with **place names** in
  the arc columns); files predating the chapter import with a net derived from
  the machine.

**Verification checks — data model (chapter 2)**

| Check | Severity |
|---|---|
| Entity without a name / duplicate entity name | error |
| Attribute without a name / duplicate attribute name within an entity | error |
| Relationship with dangling endpoints / self-loop on one column | error |
| Entity without attributes / without a primary key | warning |
| Attribute without a type | warning |
| Many-to-many relationship (junction table in the physical design) | info |
| Entity that no relationship touches | info |

**Verification checks — state machine (chapter 5)**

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

The data model, the state machine and the Petri model are verified *within
themselves*, and the **document check** verifies *between* the chapters, so the
definitions stay consistent with each other. Every issue carries the chapter to
fix; click the summary in the top bar to open it, then *Show* (canvas) or *Go
to …* (chapter). On top, the **Next step** box suggests what to do next —
resolve open issues, or fill the next chapter in the recommended authoring
order (see *Authoring workflow* above; `src/workflow.ts`). Issues are also
flagged inline: the offending UC ref / rule ref / diagram / entity turns red in
its chapter.

| Check | Severity |
|---|---|
| Use case without a reference / title | error / warning |
| Duplicate use case or rule reference | error |
| Use case exercises a rule that does not exist (chapter 6) | error |
| Business rule (BR-) exercised by no use case | warning |
| Non-functional rule not linked from any use case | info |
| Transition's *Use case* column names a use case that does not exist | error |
| Petri transition's use-case reference names a use case that does not exist | error |
| Sequence diagram's use-case link names a use case that does not exist | error |
| Sequence diagram without participants / dangling messages | warning / error |
| Diagram missing the linked use case's primary actor among its lifelines | info |
| Use case triggers no transition (coverage note) | info |
| Use case not illustrated by any sequence diagram (coverage note) | info |

Each sequence diagram carries a **use-case link** (chapter 4 card header,
suggested from the chapter-3 refs) — the traceability anchor of the diagram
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
  **whole specification in one file** — all seven chapters:
  1. Introduction (the rich-text chapter, converted),
  2. Data Model — a **DBML block** (`Model: <name>` + the generated DBML, no
     tables): it renders in dbdiagram.io / Kroki and parses back losslessly,
  3. Use Cases — opens with a **PlantUML use case diagram** block (actors →
     use cases), then each UC's field table, goal, preconditions, main-flow
     step table, postcondition, extensions table and rules exercised (the
     my-sdd use-case template),
  4. Sequence Diagrams — per diagram: the **use-case link** (the traceability
      anchor of the diagram checks), a **PlantUML block** plus the
     **participants table** (`Name | Kind`) and **messages table**
     (`# | From | To | Type | Message`); the tables are authoritative on
     import, the PlantUML block renders and serves as a fallback for
     hand-written files,
  5. State Machine (a PlantUML block **plus** the my-sdd transition table —
     the table is authoritative on import),
  6. Functional Rules (Rule ID | Description | Source),
  7. Petri Model (places with their initial tokens, transitions with the
     arc columns as **place names** — unknown names in a hand-written file
     create the place on import).
  The embedded diagrams are **derived** — the importers regenerate them from
  the use cases / diagrams / machine, so they never round-trip as stale data.
  Chapters are located by heading *name*, so files exported before a chapter
  existed still load — files predating the data model import with an empty
  one, files predating the Petri model import with a net derived from the
  machine.
- **Download** saves `<title>.md` / `<title>.adoc`; *Document JSON* stays
  available for the full-fidelity round-trip.
- **Load…** (top bar) reads `.json`, `.md` or `.adoc` back into the editor —
  the importers parse exactly what the exporters write, so
  export → load → export is stable (round-trip tested). Node positions are
  re-laid out with *Auto layout* on import (files carry no coordinates). The
  two sample documents ship as ready-made files under `samples/`
  (`kitchensink-member-registry` / `order-lifecycle`, JSON + Markdown).
  The **Sample…** selector (top bar) loads them as built-ins instead.
- **⭳ Import PlantUML…** (chapter 4 view bar) is the diagram-level counterpart:
  paste PlantUML or pick a `.puml` file and every `@startuml` block becomes a
  new editable diagram — with a live preview and warnings for anything the flat
  model cannot carry (fragments, notes). It shares its parser with the
  hand-written-file fallback of the Markdown/AsciiDoc importers.
- Heading levels are shifted so the introduction nests under its chapter
  heading in the rendered document.

**Diagram exports**

- **Use case diagram** tab — PlantUML generated from chapter 3: every actor
  (primary + secondary, de-duplicated) linked to each use case inside a system
  boundary (the entity name). Download as `use-case-diagram.puml`.
- **Sequence diagrams** tab — every diagram of chapter 4 as PlantUML, one
  `@startuml`/`@enduml` block per diagram. Download as `sequence-diagrams.puml`.
- **State machine** tab — PlantUML following `my-sdd/templates/state-transition.puml`:
  `hide empty description`, `<<initial>>` / `<<final>>` stereotypes with the
  same skinparam colors, `[*]` entry/exit transitions.
- **Mermaid** (`stateDiagram-v2`) — renders natively in Markdown on GitHub/GitLab.
- **Data model DBML / SQL DDL** — the chapter-2 toolbar (*Export DBML*,
  *Export DDL* with the dialect selector); see the data model workspace above.
- **Document JSON** — the full document (all chapters + machine), reloadable via
  *Load…*.

## Architecture

```
src/
├── types.ts          # domain model: DocumentModel, DataModel, UseCase, SequenceDiagram, FunctionalRule, StateMachine…
├── sample.ts         # seeded order-lifecycle example (from my-sdd/examples)
├── sampleKitchensink.ts # the kitchensink member-registry example (WildFly quickstart)
├── store.ts          # zustand store — the document model is the single source of truth
├── migrate.ts        # v1 (free-HTML chapters) → structured model; v2 → v3 (diagrams) migration
├── dbml.ts           # data model ↔ DBML source + SQL DDL (via @dbml/core: parse, export, import)
├── validation.ts     # verification rules — state machine + data model (pure functions over the model)
├── crosscheck.ts     # cross-chapter consistency checks (UC ↔ rules ↔ transitions ↔ diagrams)
├── workflow.ts       # guided authoring: sidebar chapter statuses + next-step suggestion (pure)
├── sequenceScaffold.ts # chapter 4: use-case main flow → diagram skeleton (pure)
├── petri.ts          # Petri-net derivation of the state machine (pure: places, bars, arcs, marking)
├── petrianalysis.ts  # chapter 7: firing semantics + reachable-state-space analysis (pure)
├── pnml.ts           # chapter 7: PNML 2.0 export (Renew / WoPeR / CPN Tools)
├── DocumentCheckModal.tsx # the document check — all issues grouped by chapter
├── coupling.ts       # coupling-map graph builder (pure: entities, wires, deterministic layout)
├── CouplingMap.tsx   # full-screen React Flow view of the coupling graph
├── simulation.ts     # simulation helpers (pure functions over the model)
├── layout.ts         # auto-layout: states left-to-right by depth
├── richtext.ts       # HTML ↔ Markdown / AsciiDoc converters (chapter 1)
├── serialization.ts  # whole document ↔ Markdown / AsciiDoc + importers (incl. sequence diagrams)
├── seqimport.ts      # standalone PlantUML sequence parser — participants, arrows, alt/opt/loop fragments ("Import PlantUML…" dialog + file fallback)
├── exporters.ts      # PlantUML / Mermaid generation (use case, sequence, state machine) + download
├── plantuml.ts       # render PlantUML / DBML source to SVG via a Kroki server
├── PlantUmlView.tsx  # shared live-rendering view (debounced Kroki, error + retry)
├── App.tsx           # shell: topbar, chapter sidebar, chapter routing
├── document/
│   ├── ChapterEditor.tsx       # TipTap rich text (chapter 1)
│   ├── UseCasesChapter.tsx     # structured use cases, «include»/«extend» relations + diagram view (chapter 3)
│   ├── SequencesChapter.tsx    # structured sequence diagrams, alt/opt/loop fragments + rendered view (chapter 4)
│   ├── SequenceImportDialog.tsx # paste/file PlantUML → live preview → import (chapter 4)
│   ├── StartHere.tsx        # the "start here" card empty chapters show (guided workflow)
│   └── RulesChapter.tsx        # structured functional rules (chapter 6)
├── datamodel/
│   ├── DataModelWorkspace.tsx  # toolbar + canvas + resizable panel layout (chapter 2)
│   ├── DataModelCanvas.tsx     # React Flow: entity boxes, attribute rows, badges, relationship edges
│   ├── DataModelInspector.tsx  # edit selected entity / attribute / relationship
│   ├── DataModelSourcePanel.tsx # generated DBML source + live Kroki rendering
│   └── DataModelIssuesPanel.tsx # data-model verification, click-to-focus
├── statemachine/
│   ├── StateMachineWorkspace.tsx  # toolbar + canvas + bottom panel layout (machine / Petri toggle)
│   ├── Canvas.tsx                # React Flow: views derived from the model
│   ├── PetriView.tsx             # the derived Petri net — places, bars, live token, legend
│   ├── Inspector.tsx             # edit selected state / transition
│   ├── TransitionTable.tsx       # transition table + completeness matrix
│   ├── ValidationPanel.tsx       # issues list, click-to-focus
│   ├── SimulationPanel.tsx       # event-by-event walk with log
│   ├── RenderedDiagram.tsx       # live PlantUML rendering (Kroki)
│   └── ExportModal.tsx           # Markdown / AsciiDoc / PlantUML / Mermaid / JSON export
└── petrimodel/
    ├── PetriWorkspace.tsx        # toolbar + canvas + bottom panel layout (chapter 7)
    ├── PetriCanvas.tsx           # React Flow: places, bars, arcs, live marking, fire-on-click
    ├── PetriInspector.tsx        # edit selected place / transition / arcs (checkbox lists)
    ├── PetriSimPanel.tsx         # firing simulation: marking, log, undo, dead-end verdicts
    └── PetriAnalysisPanel.tsx    # net analysis issues, click-to-focus

scripts/
├── generate-samples.ts # writes samples/ from the two sample builders (npm run generate:samples)
├── convert-ptp-pub.ts  # converts a PTP-PUB bundle into a loadable document (npm run convert:ptp-pub)
├── build-user-guide-pdf.sh # renders docs/user-guide.pdf in a container (npm run docs:pdf)
└── sdd-cli.ts          # the contract CLI (inspect / diff) — bundled into the skill by npm run build:skill

samples/               # the two sample documents as loadable files (JSON + Markdown each)

docs/
├── user-guide.adoc    # the detailed user guide (linked from the top of this README)
└── user-guide.pdf     # its PDF — rebuilt and committed by .github/workflows/user-guide-pdf.yml

.agents/skills/sdd-document/
├── SKILL.md           # the agent workflow: inspect, read, track updates, produce traceable output
├── references/        # schema, id scheme, validation catalog, carrier rules
└── scripts/sdd.mjs    # the bundled CLI (built from sdd-cli.ts — npm run build:skill)
```

Key decisions:

- **One model, three views.** The canvas, the transition table and the
  verification panel all read and write the same JSON model in the store —
  editing a table row moves the edge on the canvas immediately.
- **Model owns positions.** Dragging a node persists its position into the
  model (on drag end), so exports and reloads are stable.
- **Verification is a pure function** (`validateDataModel` + `validateMachine`
  + `analyzePetri` + `validateCrossReferences`, combined by `validateDocument`)
  — trivially unit testable and portable to a backend later. Every issue
  carries its chapter, so the UI can group, navigate and highlight without
  re-deriving anything.
- **No backend yet.** localStorage persistence is enough to evaluate the UX.

## The exported document as a contract — the agent skill

The exported Document JSON is the living contract between the business-analysis side and the technical SDD
process: BAs author and update it here, the technical side consumes it with coding agents. `.agents/skills/
sdd-document/` ships that consumption as an agent skill (Claude, OpenCode, and other agents): a workflow (inspect
before consuming, diff BA updates, cite stable references, produce traceable output) plus references distilled from
this source — the field-by-field schema, the id scheme, the full validation catalog, and the carrier rules.

Its tool, `scripts/sdd.mjs`, is bundled from `scripts/sdd-cli.ts` by `npm run build:skill` — the very validators
the editor runs, so the skill cannot drift from the format. The CI deploys check that the committed bundle is
current. Run it by hand any time:

```bash
node .agents/skills/sdd-document/scripts/sdd.mjs inspect samples/order-lifecycle.json
node .agents/skills/sdd-document/scripts/sdd.mjs diff old.json new.json
```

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