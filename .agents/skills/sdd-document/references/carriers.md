# Carriers — what travels, and in which form

The editor exports the same document in three forms. They differ in audience, not in content:

| Form | Audience | Role |
| --- | --- | --- |
| **Document JSON** | Machines | **The contract.** Canonical, complete, the only form `sdd.mjs` reads |
| Markdown carrier (`.md`) | Humans | Readable and diffable in git, renders on forge/IDE — for review discussions |
| AsciiDoc carrier (`.adoc`) | Humans | Same, for the AsciiDoc toolchain |

## The rules

1. **The pipeline consumes JSON, full stop.** `sdd.mjs inspect`/`diff` reject anything that is not the exported
   Document JSON. If a BA sends a carrier instead, ask for the JSON export — or convert it in the sdd-editor
   (Load… the carrier, Export… → Document JSON). Carrier parsing needs a DOM; the CLI deliberately carries none.
2. **Carriers round-trip.** An export → Load… → export cycle of a carrier reproduces the document deep-equal
   (canvas positions aside) — that guarantee is what makes the file-based hand-off safe, and it is covered by tests
   in the editor repo. The JSON export needs no such conversion at all: it *is* the document.
3. **Carriers are derivable, JSON is not.** Every table, diagram and column in the carriers is generated from the
   same structured data the JSON carries — a carrier can never contain information the JSON lacks. Reviewing a
   carrier is reviewing the document; nothing is lost by consuming the JSON.
4. **Diff the JSON, discuss the carrier.** For tracking BA updates use `sdd.mjs diff` on the JSON (structural,
   reference-keyed). The Markdown diff of two carriers is noisy by comparison — use it for human review, not for
   the pipeline's change tracking.

## Worked examples

The editor repo's `samples/` directory carries two complete documents in both forms —
`order-lifecycle.json` / `order-lifecycle.md` (a small lifecycle spec) and `kitchensink-member-registry.json` /
`.md` (a larger kitchen-sink sample). Both validate cleanly; run `sdd.mjs inspect` on them to see the report shape
before touching a real hand-off.
