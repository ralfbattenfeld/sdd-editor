---
name: sdd-document
description: Reads, verifies, and tracks SDD specification documents — the living contract between business analysis (BA) and the technical SDD process, exported from the sdd-editor app as one JSON file (chapters: intro, data model with enums, use cases, sequence diagrams, state machine, functional rules, Petri model; optional embedded base foundations). Use when an agent receives an SDD document or a BA update of one, must check it is consumable, extract use cases / rules / states / diagrams / entities / enums, generate technical artifacts traceable to it, or report what changed between two BA revisions.
---

# Consuming SDD documents — the BA ↔ technical-SDD contract

The **SDD document** is the single artefact that travels between the business-analysis side and the technical
specification process. The BA authors it in the sdd-editor app and sends **repeated updates**; the technical side
consumes it to derive technical chapters, test cases, and code — and to verify that every business requirement is
still covered. This skill is the contract for that consumption: how to read the file, how to check it, how to track
updates, and what the validation issues mean.

The document is **one JSON file** (the editor's *Export… → Document JSON*). It is self-describing but not
self-explanatory — the chapter semantics, the id scheme, and the validation catalog live in the reference files next
to this SKILL.md:

| File | What it answers |
| --- | --- |
| `references/schema.md` | What every field of the export means, chapter by chapter |
| `references/ids.md` | The id scheme — which ids are stable anchors to cite, and what a rename means |
| `references/validation.md` | Every issue code the editor's validators emit, and the severity policy |
| `references/carriers.md` | Why JSON is the only machine-readable form, and what the Markdown/AsciiDoc carriers are for |

The tooling is `scripts/sdd.mjs` — a single-file Node CLI built from the editor's own source, so it validates with
the very rules the editor applies. No dependencies, no install; `node <this dir>/scripts/sdd.mjs <command>`.

## Step 1 — always inspect before consuming

```bash
node scripts/sdd.mjs inspect <document.json>
```

The report is JSON: the document's shape (chapter counts), an **index** of the traceability anchors (use cases,
rules, states, diagrams, entities, enums), the embedded **base foundations** when the document carries them (with
their independent versions), and every validation issue with its severity. The **exit code is the consumption
gate**:

| Exit | Meaning | What to do |
| --- | --- | --- |
| 0 | No errors — the document is consumable as the contract | Proceed; review warnings and infos |
| 1 | The document carries errors | Do **not** consume it as authoritative. Report the errors (code, message, chapter) back; the BA fixes them in the editor |
| 2 | Not a readable SDD document (bad JSON, wrong file, unreadable path) | Stop — ask for the exported Document JSON |

Severity policy (details in `references/validation.md`): **errors block consumption**, **warnings need a
justification** before you build on the affected part, **infos are review notes** — worth mentioning in your output,
never a reason to stop.

## Step 2 — read the contract, cite stable ids

Work from the `index` of the inspect report rather than hand-parsing the JSON: it lists every use case with its
BA-facing reference (`UC-NN`) and the rules it exercises, every rule (`BR-NN`/`NFR-01`…) with the data-model
elements it constrains (`dataModelRefs`), every state, every diagram with its linked use case, every entity with
its attributes, and every enum with its values.

- **Cite the BA-facing references** (`UC-01`, `BR-02`, `NFR-01`, `TC-01`) in anything you produce — they are what
  the BA recognises. The internal ids (`uc-01`, `rule-02`, `st-paid`, `t-03`, …) are stable too and worth carrying
  alongside (see `references/ids.md`).
- **The document is the only source of truth.** Never invent a requirement, state, or rule that is not in the file;
  if the technical work needs something the document does not carry, flag it as a gap for the BA instead.
- Traceability runs through `ruleRefs` (use case → rules), `dataModelRefs` (rule → tables / columns / enum values),
  `useCase`/`testRef` (transitions and Petri transitions → use cases / tests), and `useCase` on diagrams — the
  index exposes all of them.
- **Base foundations count.** When the report carries a `base` section, the document builds on shared foundations
  embedded as read-only snapshots: a use case may exercise a **base rule**, and a rule's `dataModelRefs` may point
  into the **base data model**. Resolve references against the local index ∪ `base` (see
  `references/schema.md` — *Base foundations*).

## Step 3 — track BA updates with the diff

Updates arrive as new exports of the same document. Diff the old against the new **before** re-reading everything:

```bash
node scripts/sdd.mjs diff <previous.json> <new.json>
```

The report is a structural delta keyed by the BA-facing reference (entities and enums by name):

- `added` / `removed` — keys the new / old document gained or lost. A **renamed reference shows up as removed +
  added** — treat it as a new requirement, not an edit, and re-check anything that cited the old ref.
- `changed` — per kind, the keys kept under the same reference with a list of changed fields. Layout coordinates
  are stripped, so moving things on a canvas never counts as a contract change.
- `base` — present only when an embedded base foundation changed: per layer, the version before / after and
  whether the content moved. A re-synced base means the foundation the spec builds on changed — re-check anything
  that cites the base (see `references/schema.md` — *Base foundations*).
- `issues` — the error/warning/info counts before and after: an update that introduces errors must be reported back
  before it is consumed.

Re-run `inspect` on the new file (step 1) and re-read only the changed parts plus anything that cites them.

## Step 4 — produce traceable technical output

Whatever you derive — technical design sections, test cases, code skeletons — anchor it to the contract:

1. Every derived artefact names the `UC-NN` / `BR-NN` / state / transition it realises.
2. Coverage is verifiable in both directions: every rule the document links to a use case appears somewhere in the
   technical output, and every technical addition that has no `UC`/`BR` anchor is reported as a proposed document
   change for the BA — never silently added.
3. When the BA sends an update, re-run the diff and re-verify coverage against the new anchors.
