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
`source` (regulation / stakeholder / decision — the provenance).

## Chapter 7 — `petri`

The independent condition model: `name`, `places[]`, `transitions[]`.

- Places (the circles — the system holds tokens in them; the token distribution is the *marking*): `id`, `name`,
  `description`, `tokens` (count in the **initial** marking), `final` (tokens arriving here complete the process),
  `position` (layout only).
- Transitions (the bars — fire when *every* input place holds a token; firing consumes one token from each input
  and produces one on each output, arcs unweighted): `id`, `name` (the event, required), `input[]`/`output[]`
  (place ids), plus traceability `useCase` and `testRef`.

## Issues (the validation report, not part of the document)

Every issue the validators emit — `inspect` puts them in `issues[]`: `id`, `severity` (`error | warning | info`),
`code` (catalog in `validation.md`), `message`, `chapter` (where to fix it), and the ids of the states /
transitions / other entities it is about (`stateIds`, `transitionIds`, `targetIds`).
