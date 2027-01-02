# The id scheme — stable anchors to cite

Every entity in the document carries an internal `id`. These ids are **stable anchors**: the editor keeps them
across edits, the exporters write them, and importers re-derive them from the BA-facing reference, so an
export → edit → import round-trip does not reshuffle them. Cite them alongside the human references when you need
precision (e.g. "transition `t-03`", "place `pl-02`").

## Internal ids by kind

| Kind | Pattern | Example | Notes |
| --- | --- | --- | --- |
| Use case | `uc-<NN>` | `uc-01` | Derived from the `UC-NN` reference (zero-padded) |
| Main-flow step | `<ucId>-f<N>` | `uc-01-f2` | 1-based step number |
| Flow extension | `<ucId>-x<N>` | `uc-01-x1` | |
| Functional rule | `rule-<NN>` | `rule-01` | |
| State | `st-<slug>` | `st-paid` | Slug of the state name, made unique |
| Transition | `t-<NN>` | `t-03` | Zero-padded sequence number |
| Sequence diagram | `seq-<NN>` | `seq-01` | Base id of a diagram |
| Lifeline | `<seqId>-p<N>` | `seq-01-p2` | |
| Fragment | `<seqId>-frag<N>` | `seq-01-frag1` | |
| Message | `<seqId>-m<N>` | `seq-01-m3` | |
| Data entity | `ent-<NN>` | `ent-01` | From the DBML parse |
| Attribute | `attr-<NN>` | `attr-01` | From the DBML parse |
| Enum | `enum-<NN>` | `enum-01` | From the DBML parse |
| Enum value | `enumval-<NN>` | `enumval-01` | From the DBML parse |
| Petri place | `pl-<NN>` | `pl-01` | |
| Petri transition | `pt-<NN>` | `pt-01` | |
| Entry pseudo-state | `__start__` | — | The source of `[*] --> …` entry transitions; not a real state |

## BA-facing references — the citation currency

| Pattern | Where | Meaning |
| --- | --- | --- |
| `UC-NN` | Use case `ref`, and the `useCase` columns of transitions / Petri transitions / diagrams | The business event's use case |
| `BR-NN` | Rule `ref` (chapter 6) | Business rule |
| `NFR-NN` | Rule `ref` (chapter 6) | Non-functional requirement |
| `TC-NN` | `testRef` columns (free text) | The test case verifying a transition / event |

These are what the BA recognises and what `sdd.mjs diff` keys on (use cases and rules by `ref`, entities and enums
by name).

Rules may also reference data-model elements through `dataModelRefs` — `order` (a table), `order.status` (a
column), `order_status.paid` (an enum value). These are **name-based, not id-based**: cite them as written (the
checks resolve them case-insensitively against the data model, chapter 2 ∪ the base data model).

## Stability rules to rely on

1. **Ids survive edits and round-trips.** Re-deriving from the reference keeps `uc-01` stable; the state slug and
   the sequence counters are made unique, not random.
2. **A renamed reference is a new entity.** `diff` reports it as `removed` + `added` — anything citing the old ref
   lost its anchor. Treat it as a new requirement and re-check the citations.
3. **Older documents are backfilled, not rejected.** The editor migrates documents that miss newer fields
   (diagram fragments, traceability columns, …) before use; `sdd.mjs inspect` runs the same migration, so its
   report describes the document as the current editor sees it.
4. **Layout is not identity.** `position` fields (states, entities, places) are canvas coordinates — ignored by
   validation and by `diff`; never cite them, never treat a moved node as a change.
5. **Versioning.** The export carries no version field yet (`inspect` reports `schemaVersion: null`). The
   validators and the migration are the compatibility mechanism: a document the validators accept is consumable,
   whatever its age. If a future export carries a `schemaVersion` the tooling does not know, stop and ask — do not
   guess.
