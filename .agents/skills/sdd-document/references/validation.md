# The validation catalog — every issue code, and the severity policy

`inspect` runs the editor's own validators (state machine, data model, Petri net, and the cross-chapter checks)
and reports every issue with its `code`, `severity`, `message` and `chapter`. The codes below are exactly the ones
the source emits — the catalog cannot drift, because `sdd.mjs` bundles the same validators.

## Severity policy

| Severity | Meaning | What a consuming agent does |
| --- | --- | --- |
| `error` | The contract is broken — a reference dangles, a state is unreachable, a marking is invalid | **Do not consume.** Report the errors (code, message, chapter) back; the BA fixes them in the editor. `inspect` exits 1 |
| `warning` | Suspicious but usable — the model works, the BA probably wants to know | Build on the affected part only with an explicit justification; mention the warning in your output |
| `info` | A review note — a design observation, not a defect | Never a reason to stop; worth a line in your report |

## Chapter 5 — the state machine

| Code | Severity | Meaning |
| --- | --- | --- |
| `no-states` | error | The machine has no states |
| `no-initial` | error | No initial state and no entry transition |
| `multi-initial` | warning | More than one state marked initial |
| `unknown-source` / `unknown-target` | error | A transition references a state that does not exist |
| `missing-trigger` | error | A transition without a trigger (notation: `trigger [guard] / action`) |
| `dead-end` | error | A non-final state with no outgoing transitions — the process can never leave |
| `final-with-exits` | error | A final state leads back into the lifecycle |
| `ambiguous-trigger` | warning | The same trigger fires in more than one state — the event's meaning depends on where the system is |
| `unreachable` | warning | A state cannot be reached from the initial state |
| `cannot-complete` | warning | From some reachable state, no final state can be reached |
| `traceability` | info | Transitions without `useCase`/`testRef` links — review note |

## Chapter 2 — the data model

| Code | Severity | Meaning |
| --- | --- | --- |
| `entity-no-name` / `entity-duplicate` | error | Entity without a name, or two entities with the same name |
| `attr-no-name` / `attr-duplicate` | error | Attribute without a name, or duplicated inside its entity |
| `rel-dangling` / `rel-self-loop` | error | A relationship references a missing entity/column, or an entity to itself |
| `enum-no-name` / `enum-duplicate` | error | Enum without a name, or two enums with the same name |
| `enumval-no-name` / `enumval-duplicate` | error | Enum value without a name, or duplicated inside its enum |
| `enum-name-collision` | error | An enum shares its name with an entity — rule references resolve entity-first, so the enum's values would be unreachable |
| `entity-no-attributes` | warning | An entity with no columns |
| `entity-no-pk` | warning | An entity without a primary key |
| `attr-no-type` | warning | An attribute without a type |
| `enum-no-values` | warning | An enum with no values — a value set with no values restricts nothing |
| `entity-orphan` | info | An entity connected to no other entity — a relationship may be missing |
| `rel-many-to-many` | info | Many-to-many kept as it is logically; a physical design realizes it through a junction table |

(The codes carry a `dm-` prefix in the report — `dm-enum-duplicate`, … — the table lists them without it.)

## Chapter 7 — the Petri model

| Code | Severity | Meaning |
| --- | --- | --- |
| `petri-no-places` | error | No places — nothing to hold conditions |
| `petri-unknown-place` | error | An arc references a place that does not exist |
| `petri-negative-tokens` | error | A place starts with a negative token count — not a marking |
| `petri-deadlock` | error | A reachable marking enables no transition — the process can get stuck (mark end places final or add events) |
| `petri-join-incomplete` | error | A transition can never fire — an input place is never marked, so the synchronization never completes |
| `petri-no-transitions` | warning | Places but no transitions — nothing can ever happen |
| `petri-place-no-name` / `petri-trans-no-name` | warning | A place/transition without a name cannot be referenced/read |
| `petri-duplicate-place-name` | warning | Two places share a name (case-insensitive) |
| `petri-no-arcs` | warning | A transition without arcs — it would fire forever without changing anything |
| `petri-no-input` / `petri-no-output` | warning | A transition consumes from / produces to nothing |
| `petri-dead-place` | warning | A place can never hold a token — no transition produces it and it starts empty |
| `petri-never-enabled` | warning | A transition was never enabled in the reachable state space |
| `petri-conflict` | info | Two transitions can fire for the same token — a choice the model leaves open |
| `petri-accumulation` | info | Tokens accumulate in a place — confirm that is the intended resource behaviour |
| `petri-traceability` | info | Petri transitions without `useCase`/`testRef` links |

## Cross-chapter checks

| Code | Severity | Meaning |
| --- | --- | --- |
| `uc-no-ref` / `uc-duplicate-ref` | error | A use case without a `UC-NN` reference, or a duplicated one |
| `rule-no-ref` / `rule-duplicate-ref` | error | A rule without a reference, or a duplicated one |
| `uc-unknown-rule` | error | A use case exercises a rule reference that does not exist (chapter 6 **or the base rules**) |
| `uc-self-<kind>` / `uc-unknown-<kind>` | error | A «include»/«extend» (`<kind>` = `include` \| `extend`) names the use case itself or a non-existent one |
| `rule-unknown-entity` | error | A rule's `dataModelRefs` names a table (or enum) that does not exist — chapter 2 or the base data model |
| `rule-unknown-attribute` | error | A rule's `dataModelRefs` names a column that does not exist |
| `rule-unknown-enum-value` | error | A rule's `dataModelRefs` names an enum value the enum does not have |
| `base-rule-duplicate-ref` | error | A local rule reuses a reference the base rules already define |
| `base-dm-duplicate-name` | error | A local entity redefines a table the base data model already defines |
| `base-enum-name-collision` | error | A local enum / entity name collides with a base entity / enum name — references resolve entity-first, so the collision would make values unreachable |
| `transition-unknown-uc` | error | A transition references a `UC-NN` that does not exist (chapter 3) |
| `petri-unknown-uc` | error | A Petri transition references a `UC-NN` that does not exist |
| `diagram-unknown-uc` | error | A diagram's `useCase` link does not exist |
| `diagram-dangling-message` | error | A message references a participant the diagram does not contain |
| `diagram-unknown-fragment` | error | A message references a fragment the diagram does not contain |
| `diagram-fragment-gap` | error | The messages of a fragment are not consecutive — a foreign message sits inside the frame |
| `uc-no-title` | warning | A use case without a title |
| `rule-no-description` | warning | A rule without a description |
| `diagram-no-participants` | warning | A diagram without lifelines |
| `diagram-fragment-branch` | warning | A message of an `alt` fragment sits outside its branches |
| `uc-no-diagram` | info | A use case is not illustrated by any sequence diagram |
| `uc-no-transitions` | info | A use case triggers no state transition (no `useCase` entry in the transition table) |
| `rule-not-exercised` | **warning for `BR-`, info for `NFR-`** | A local rule linked from no use case — a business rule should be exercised somewhere; an NFR may constrain the whole spec. Base rules are exempt — the base spec owns them, other business parts may exercise them |
| `diagram-actor-missing` | info | A diagram lacks the primary actor of its linked use case |
| `diagram-empty-fragment` | info | A fragment has no messages grouped into it yet |
| `diagram-no-messages` | info | A diagram without any messages |
