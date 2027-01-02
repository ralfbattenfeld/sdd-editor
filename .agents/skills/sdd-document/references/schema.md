# The document schema — chapter by chapter

The export is one JSON object (`DocumentModel`). Everything below is the exact shape the editor writes — the
`inspect` report of `scripts/sdd.mjs` is derived from these same types, so the two never disagree.

## Root

| Field | Chapter | Type | Meaning |
| --- | --- | --- | --- |
| `title` | — | string | The specification's title |
| `intro` | 1 | string | Rich text as HTML (`<h2>`, `<p>`, `<ul>` …) — overview, scope, actors |
| `datamodel` | 2 | `DataModel` | The logical data model |
| `useCases` | 3 | `UseCase[]` | Structured use cases |
| `diagrams` | 4 | `SequenceDiagram[]` | Sequence diagrams, structured (not raw PlantUML) |
| `machine` | 5 | `StateMachine` | The state machine |
| `rules` | 6 | `FunctionalRule[]` | Functional / non-functional rules |
| `petri` | 7 | `PetriModel` | The independent Petri net (conditions as places) |
| `base` | — | `{ dataModel?, rules? }` | The embedded base foundations — read-only snapshots with independent versions (see below; absent = standalone spec) |

## Chapter 2 — `datamodel`

DBML-compatible, editor-structured (`name` travels as the `Model:` line).

- `entities[]`: `id`, `name`, `note` (description, travels as the table note), `attributes[]`, `position` (layout only).
- `attributes[]`: `id`, `name`, `type` (as written: `integer`, `varchar(120)`, …), `pk`, `notNull`, `unique`,
  `increment` (booleans), `default` (canonical DBML literal, e.g. `42`, `'direct'`), `note`.
  Composite keys are several attributes with `pk: true`.
- `relationships[]`: `id`, `fromEntity`/`fromAttr` and `toEntity`/`toAttr` (the columns the ref connects — for
  directional cardinalities the FK column and the referenced key), `cardinality`:
  `one-to-one | one-to-many | many-to-one | many-to-many` — named from the two endpoints' view (`many-to-one` =
  the *from* side is many). Optionality is not a flag: DBML v13 expresses it through the FK column's `not null`.
  A `many-to-many` is kept as it is logically; a physical design realizes it through a junction table.
- `enums[]` (optional — documents predating first-class enums carry none): `id`, `name`, `values[]` (`id`, `name`,
  `note`), optional `position` (canvas layout only, like an entity's) — the fixed value sets columns may be typed
  with; an attribute's `type` names the enum (e.g. `order_status`).
  Travels as DBML `Enum` blocks; the SQL DDL hand-off carries `CREATE TYPE … AS ENUM`. There is no enum-level
  description (DBML has no syntax for one — only the values carry notes). Enum names must stay distinct from entity
  names: rule references resolve entity-first, so a collision would make the values unreachable (the checks enforce it).

## Chapter 3 — `useCases`

| Field | Meaning |
| --- | --- |
| `id`, `ref` | Internal id (`uc-01`) and the BA-facing `UC-NN` reference |
| `title`, `primaryActor`, `secondaryActors` | The who and what |
| `trigger` | The business event that starts the use case |
| `goal` | One sentence: what the actor wants to achieve |
| `preconditions` | Conditions that must all hold before the main flow starts |
| `mainFlow[]` | Steps: `id`, `actor`, `action`, `systemResponse` |
| `postcondition` | State after a successful main flow |
| `extensions[]` | `id`, `step` (e.g. `"3a"`), `condition` (guard), `behavior`, `backTo` |
| `ruleRefs` | The `BR-NN`/`NFR-NN` references this use case exercises (chapter 6) |
| `includes` | UC refs folded into this one (UML «include») |
| `extends` | The UC ref this one extends (UML «extend»), empty when none |

## Chapter 4 — `diagrams`

Sequence diagrams as **structured data** — the PlantUML source is generated from it, never the other way round.

- `id`, `title`, `useCase` — the traceability link to chapter 3: the `UC-NN` ref this diagram illustrates (empty
  when not linked yet; the cross-checks verify it).
- `participants[]`: `id`, `name`, `kind` — one of `actor | participant | database | boundary | collections |
  entity | control | queue` (the exact PlantUML keywords).
- `messages[]`: `id`, `from`/`to` (participant ids; `to == from` for a `self` call), `kind` — `sync | return |
  async | lost | self` (PlantUML `->`, `-->`, `->>`, `->x`, `A -> A`), `label`, optional `fragment` (the fragment
  id this message belongs to — messages of one fragment are consecutive in the flat list; the list order *is* the
  diagram order), optional `branch` (zero-based alt-branch index).
- `fragments[]`: `id`, `kind` — `alt | opt | loop`, `conditions[]` (an `alt` carries one condition per branch:
  the first heads the frame, the rest follow their `else`; `opt`/`loop` carry a single guard / iteration condition).

## Chapter 5 — `machine`

`name` (the entity, e.g. "Order"), `states[]`, `transitions[]`.

- States: `id`, `name`, `description`, `initial` (exactly one should be), `final` (final states only exit to `[*]`),
  `position` (layout only).
- Transitions — UML notation `trigger [guard] / action`: `id`, `source` (a state id, or the pseudo-id `__start__`
  for an entry transition `[*] --> …`), `target`, `trigger` (required), `guard`, `action`, plus the traceability
  columns `useCase` (the `UC-NN` that causes it) and `testRef` (the `TC-NN` that verifies it).

## Chapter 6 — `rules`

`id`, `ref` (`BR-NN` for business rules, `NFR-NN` for non-functional ones — refs must be unique), `description`,
`source` (regulation / stakeholder / decision — the provenance), and `dataModelRefs` (optional) — the data-model
elements the rule constrains, as qualified **name-based** references:

| Reference | Syntax | Example |
| --- | --- | --- |
| a table | `entity` | `order` |
| a column | `entity.attribute` | `order.status` |
| an enum value | `enum.value` | `order_status.paid` |

For `X.Y` the prefix resolves as an **entity first** (→ column), then as an **enum** (→ value). Every reference is
resolved against the effective data model — chapter 2 ∪ the base data model — case-insensitively; a reference that
resolves to nothing is an error (see `validation.md`).

## Chapter 7 — `petri`

The independent condition model: `name`, `places[]`, `transitions[]`.

- Places (the circles — the system holds tokens in them; the token distribution is the *marking*): `id`, `name`,
  `description`, `tokens` (count in the **initial** marking), `final` (tokens arriving here complete the process),
  `position` (layout only).
- Transitions (the bars — fire when *every* input place holds a token; firing consumes one token from each input
  and produces one on each output, arcs unweighted): `id`, `name` (the event, required), `input[]`/`output[]`
  (place ids), plus traceability `useCase` and `testRef`.

## Base foundations — `base` (optional)

Big projects are several business-part specs running in the same app on the same foundations. A spec can embed the
shared foundations it builds on as **read-only snapshots** — the document stays a self-contained contract:

| Field | Type | Meaning |
| --- | --- | --- |
| `base.dataModel` | `BaseLayer<DataModel>` | The base data model — chapter 2's foundation |
| `base.rules` | `BaseLayer<FunctionalRule[]>` | The base functional rules — chapter 6's foundation |

Each `BaseLayer<T>` carries:

| Field | Meaning |
| --- | --- |
| `title` | The BA-facing name of the base spec, e.g. "Platform core" |
| `source` | Where the base lives (file / path / URL) — provenance, optional |
| `version` | **This layer's** revision — independent of the other layer and of the document. An opaque string (a date, semver, a git sha, a human label): the editor records, displays and compares it but never interprets it |
| `syncedAt` | ISO date of the last sync from the source, optional |
| `content` | The embedded definitions — a full `DataModel` (chapter 2's shape, `enums` included) or a full `FunctionalRule[]` |

The two layers are **independent** — they may come from different specs — and a document may carry either, both, or
neither (absent = standalone spec). The base is read-only context: the local chapters stay purely local. Where
references resolve, the base counts:

- a use case's `ruleRefs` may name a **base rule** — resolve against the local rules ∪ `base.rules.content`;
- a rule's `dataModelRefs` may point into the **base data model** — tables, columns and enum values;
- the checks keep the layers from colliding with local definitions (a local rule must not reuse a base reference,
  a local entity must not redefine a base table, entity / enum names must not collide across the boundary — see
  `validation.md`).

`sdd.mjs inspect` reports the layers under `base` (title, version, and the names / references they carry);
`sdd.mjs diff` reports a re-sync under `base` (the version change and whether the content moved).

## Issues (the validation report, not part of the document)

Every issue the validators emit — `inspect` puts them in `issues[]`: `id`, `severity` (`error | warning | info`),
`code` (catalog in `validation.md`), `message`, `chapter` (where to fix it), and the ids of the states /
transitions / other entities it is about (`stateIds`, `transitionIds`, `targetIds`).
