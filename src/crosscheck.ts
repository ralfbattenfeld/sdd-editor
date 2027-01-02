import { validateDataModel, validateMachine } from './validation'
import { analyzePetri } from './petrianalysis'
import { allRuleRefs, baseEntityNames, baseEnumNames, baseRuleRefs, resolveDataModelRef } from './base'
import type { DocumentModel, Issue, IssueSeverity, UseCase } from './types'

/**
 * Whole-document verification — runs on every edit, next to the state
 * machine and data model checks of validation.ts.
 *
 * The state machine, the Petri model and the data model are verified
 * *within themselves* (initial state, dead ends, reachability, …); this
 * module verifies *between* the chapters, so the definitions of use cases,
 * sequence diagrams, the state machine and the functional rules stay
 * consistent with each other:
 *
 *  - use cases: unique refs, every `rules exercised` ref exists in chapter 6
 *    *or the base rules*, «include»/«extend» relations point at other,
 *    existing use cases;
 *  - functional rules: unique refs, every business rule (BR-) is exercised by
 *    at least one use case (other prefixes, e.g. NFR-, are review notes); a
 *    local rule must not reuse a reference the base rules already define;
 *  - functional rules → data model: every `dataModelRefs` entry resolves to a
 *    real table (`order`), column (`order.status`) or enum value
 *    (`order_status.paid`) in chapter 2 or the base data model;
 *  - base foundations: a local data-model entity must not redefine a table the
 *    base data model already defines, and entity / enum names must not collide
 *    across the boundary (the base layers are read-only context);
 *  - state machine: every transition's *Use case* column names a real UC
 *    (the link is focusable on the canvas);
 *  - sequence diagrams: every diagram's use-case link names a real UC, the
 *    diagram's lifelines feature the UC's primary actor, no dangling
 *    messages, no empty diagrams; fragments reference existing frames whose
 *    messages are consecutive,
 *  - petri model: every transition's use-case reference names a real UC
 *    (the net-internal analysis lives in petrianalysis.ts);
 *  - coverage notes (info): use cases that trigger no transition and use
 *    cases that no sequence diagram illustrates.
 *
 * The data model (chapter 2) carries no cross-chapter links in v1 — its
 * within-chapter verification lives in validation.ts.
 */
export function validateCrossReferences(doc: DocumentModel): Issue[] {
  const issues: Issue[] = []
  let n = 0
  const push = (
    severity: IssueSeverity,
    code: string,
    chapter: Issue['chapter'],
    message: string,
    targetIds: string[] = [],
    transitionIds: string[] = [],
  ) => issues.push({ id: `x-${code}-${n++}`, severity, code, message, chapter, stateIds: [], transitionIds, targetIds })

  const { useCases, diagrams, rules, machine } = doc
  const ucRefs = new Set(useCases.map(uc => uc.ref.trim()).filter(Boolean))
  // A use case may exercise a local *or* a base rule — resolve against the union.
  const ruleRefs = allRuleRefs(doc)

  // --- use cases (chapter 3) ------------------------------------------------
  const seenUcRefs = new Map<string, UseCase[]>()
  for (const uc of useCases) {
    const ref = uc.ref.trim()
    if (!ref) {
      push('error', 'uc-no-ref', 'usecases', 'A use case without a reference (UC-NN) cannot be traced — set its UC ID.', [uc.id])
    } else if (!seenUcRefs.has(ref)) {
      seenUcRefs.set(ref, [])
    }
    seenUcRefs.get(ref)?.push(uc)
    if (!uc.title.trim()) {
      push('warning', 'uc-no-title', 'usecases', `Use case ${ref || '(no ref)'} has no title.`, [uc.id])
    }
    for (const ruleRef of uc.ruleRefs) {
      const clean = ruleRef.trim()
      if (clean && !ruleRefs.has(clean)) {
        push('error', 'uc-unknown-rule', 'usecases',
          `${ref || 'This use case'} exercises rule "${clean}" — no such functional rule exists (chapter 6).`, [uc.id])
      }
    }
    // UML relations («include»/«extend») must name other, existing use cases.
    const relation = (target: string, kind: 'include' | 'extend'): void => {
      const clean = target.trim()
      if (!clean) return
      if (clean === ref) {
        push('error', `uc-self-${kind}`, 'usecases',
          `${ref || 'This use case'} «${kind}»s itself — a use case cannot include or extend itself.`, [uc.id])
        return
      }
      if (!ucRefs.has(clean)) {
        push('error', `uc-unknown-${kind}`, 'usecases',
          `${ref || 'This use case'} «${kind}»s "${clean}" — no such use case exists.`, [uc.id])
      }
    }
    for (const included of uc.includes) relation(included, 'include')
    relation(uc.extends, 'extend')
  }
  for (const [ref, group] of seenUcRefs) {
    if (ref && group.length > 1) {
      push('error', 'uc-duplicate-ref', 'usecases',
        `Duplicate use case reference "${ref}" (${group.length} use cases share it) — refs must be unique to stay traceable.`,
        group.map(uc => uc.id))
    }
  }

  // --- functional rules (chapter 6) ------------------------------------------
  const exercisedBy = new Map<string, number>()
  for (const uc of useCases) {
    for (const ruleRef of uc.ruleRefs) {
      const clean = ruleRef.trim()
      if (clean) exercisedBy.set(clean, (exercisedBy.get(clean) ?? 0) + 1)
    }
  }
  const seenRuleRefs = new Set<string>()
  const baseRefs = baseRuleRefs(doc)
  for (const rule of rules) {
    const ref = rule.ref.trim()
    if (!ref) {
      push('error', 'rule-no-ref', 'rules', 'A functional rule without a reference (BR-NN / NFR-NN) cannot be traced — set its Rule ID.', [rule.id])
      continue
    }
    if (seenRuleRefs.has(ref)) {
      push('error', 'rule-duplicate-ref', 'rules', `Duplicate rule reference "${ref}" — refs must be unique.`, [rule.id])
    }
    if (baseRefs.has(ref)) {
      push('error', 'base-rule-duplicate-ref', 'rules',
        `Rule ${ref} is already defined in the base rules (${doc.base?.rules?.title?.trim() || 'the base'}) — a local rule must not reuse a base reference.`, [rule.id])
    }
    seenRuleRefs.add(ref)
    if (!rule.description.trim()) {
      push('warning', 'rule-no-description', 'rules', `Rule ${ref} has no description.`, [rule.id])
    }
    if (!exercisedBy.has(ref)) {
      // Business rules should be exercised by a use case; non-functional
      // requirements constrain the whole spec and are only review notes.
      const severity: IssueSeverity = /^BR-/i.test(ref) ? 'warning' : 'info'
      push(severity, 'rule-not-exercised', 'rules',
        /^BR-/i.test(ref)
          ? `${ref} is exercised by no use case — link it from chapter 3 ("rules exercised") or remove it.`
          : `${ref} is not linked from any use case — non-functional requirements may constrain the whole spec; consider stating where.`,
        [rule.id])
    }
  }

  // --- functional rules → data model (chapter 6 references into chapter 2) ----
  // A rule may constrain a table (`order`), a column (`order.status`) or an
  // enum value (`order_status.paid`); each reference must resolve against the
  // effective data model — the local chapter 2 ∪ the base data model — so a
  // rule can never point at something that does not exist.
  for (const rule of rules) {
    for (const ref of rule.dataModelRefs ?? []) {
      const clean = ref.trim()
      if (!clean) continue
      const resolution = resolveDataModelRef(doc, clean)
      if (resolution.ok) continue
      const dot = clean.indexOf('.')
      const code = resolution.reason === 'unknown-attribute' ? 'rule-unknown-attribute'
        : resolution.reason === 'unknown-enum-value' ? 'rule-unknown-enum-value'
          : 'rule-unknown-entity'
      const message = resolution.reason === 'unknown-attribute'
        ? `Rule ${rule.ref} constrains "${clean}" — the data model (chapter 2) has no such column.`
        : resolution.reason === 'unknown-enum-value'
          ? `Rule ${rule.ref} constrains "${clean}" — enum "${clean.slice(0, dot)}" has no value "${clean.slice(dot + 1).trim()}".`
          : `Rule ${rule.ref} constrains "${clean}" — the data model (chapter 2) has no such table or enum.`
      push('error', code, 'rules', message, [rule.id])
    }
  }

  // --- base data model ↔ local data model (chapter 2) -------------------------
  // The base data model is read-only context; a local entity must not redefine
  // a base table — names become table names and would collide in the DBML/DDL
  // export of the combined model.
  const baseNames = baseEntityNames(doc)
  for (const entity of doc.datamodel.entities) {
    const name = entity.name.trim()
    if (name && baseNames.has(name.toLowerCase())) {
      push('error', 'base-dm-duplicate-name', 'datamodel',
        `Entity "${name}" is already defined in the base data model (${doc.base?.dataModel?.title?.trim() || 'the base'}) — local entities must not redefine base tables.`, [entity.id])
    }
  }

  // Entity and enum names share one namespace in rule references (they resolve
  // entity-first) — a local name colliding with a base name of the other kind
  // would make references ambiguous, just like a local entity/enum collision.
  const baseEnums = baseEnumNames(doc)
  for (const enumDef of doc.datamodel.enums ?? []) {
    const name = enumDef.name.trim()
    if (name && baseNames.has(name.toLowerCase())) {
      push('error', 'base-enum-name-collision', 'datamodel',
        `Enum "${name}" has the same name as a table in the base data model (${doc.base?.dataModel?.title?.trim() || 'the base'}) — rule references resolve entity-first, so rename one of them.`,
        [enumDef.id])
    }
  }
  for (const entity of doc.datamodel.entities) {
    const name = entity.name.trim()
    if (name && baseEnums.has(name.toLowerCase())) {
      push('error', 'base-enum-name-collision', 'datamodel',
        `Entity "${name}" has the same name as an enum in the base data model (${doc.base?.dataModel?.title?.trim() || 'the base'}) — rule references resolve entity-first, so rename one of them.`,
        [entity.id])
    }
  }

  // --- state machine → use cases (chapter 5 traceability column) -------------
  for (const t of machine.transitions) {
    const ref = t.useCase.trim()
    if (ref && !ucRefs.has(ref)) {
      push('error', 'transition-unknown-uc', 'statemachine',
        `Transition "${t.trigger.trim() || t.id}" references use case "${ref}" — no such use case exists (chapter 3).`,
        [], [t.id])
    }
  }

  // --- petri model → use cases (chapter 7 traceability column) ---------------
  for (const t of doc.petri.transitions) {
    const ref = t.useCase.trim()
    if (ref && !ucRefs.has(ref)) {
      push('error', 'petri-unknown-uc', 'petri',
        `Petri transition "${t.name.trim() || t.id}" references use case "${ref}" — no such use case exists (chapter 3).`,
        [t.id])
    }
  }

  // --- sequence diagrams (chapter 4) ------------------------------------------
  const linkedUcs = new Set<string>()
  for (const diagram of diagrams) {
    const name = `"${diagram.title.trim() || '(untitled)'}"`
    const participantIds = new Set(diagram.participants.map(p => p.id))

    const ref = diagram.useCase.trim()
    let linkedUc: UseCase | undefined
    if (ref) {
      linkedUcs.add(ref)
      linkedUc = useCases.find(uc => uc.ref.trim() === ref)
      if (!linkedUc) {
        push('error', 'diagram-unknown-uc', 'sequences',
          `Sequence diagram ${name} references use case "${ref}" — no such use case exists (chapter 3).`, [diagram.id])
      }
    }

    if (diagram.participants.length === 0) {
      push('warning', 'diagram-no-participants', 'sequences',
        `Sequence diagram ${name} has no participants — add the actors and systems that interact.`, [diagram.id])
    } else if (diagram.messages.length === 0) {
      push('info', 'diagram-no-messages', 'sequences',
        `Sequence diagram ${name} has no messages yet.`, [diagram.id])
    }

    if (diagram.messages.some(m => !participantIds.has(m.from) || !participantIds.has(m.to))) {
      push('error', 'diagram-dangling-message', 'sequences',
        `Sequence diagram ${name} has a message that references a participant it does not contain.`, [diagram.id])
    }

    // Fragments: messages may only reference frames the diagram has; the
    // members of one frame must be consecutive (the flat message list *is*
    // the diagram order — a foreign message in between breaks the frame);
    // alt branches must exist.
    const fragmentIds = new Set(diagram.fragments.map(f => f.id))
    for (const m of diagram.messages) {
      if (m.fragment && !fragmentIds.has(m.fragment)) {
        push('error', 'diagram-unknown-fragment', 'sequences',
          `Sequence diagram ${name} has a message that references a fragment the diagram does not contain.`, [diagram.id])
      }
    }
    for (const fragment of diagram.fragments) {
      const memberIndices = diagram.messages.flatMap((m, i) => (m.fragment === fragment.id ? [i] : []))
      if (memberIndices.length === 0) {
        push('info', 'diagram-empty-fragment', 'sequences',
          `Sequence diagram ${name} has a ${fragment.kind} fragment with no messages grouped into it yet.`, [diagram.id])
        continue
      }
      const hasGap = diagram.messages
        .slice(memberIndices[0], memberIndices[memberIndices.length - 1] + 1)
        .some(m => m.fragment !== fragment.id)
      if (hasGap) {
        push('error', 'diagram-fragment-gap', 'sequences',
          `Sequence diagram ${name}: the messages of a ${fragment.kind} fragment are not consecutive — move the foreign message out of the frame's range or back into the frame.`, [diagram.id])
      }
      if (fragment.kind === 'alt') {
        const bad = diagram.messages.find(m => m.fragment === fragment.id && ((m.branch ?? 0) < 0 || (m.branch ?? 0) >= fragment.conditions.length))
        if (bad) {
          push('warning', 'diagram-fragment-branch', 'sequences',
            `Sequence diagram ${name}: a message of the ${fragment.kind} fragment sits outside its ${fragment.conditions.length} branch${fragment.conditions.length === 1 ? '' : 'es'} — reassign it or add a branch.`, [diagram.id])
        }
      }
    }

    // The lifelines should feature the linked use case's primary actor —
    // a soft, review-level consistency hint (names are free text).
    if (linkedUc && linkedUc.primaryActor.trim()
      && !diagram.participants.some(p => p.name.trim().toLowerCase() === linkedUc.primaryActor.trim().toLowerCase())) {
      push('info', 'diagram-actor-missing', 'sequences',
        `Sequence diagram ${name} does not include the primary actor "${linkedUc.primaryActor.trim()}" of ${linkedUc.ref} — check the lifelines.`,
        [diagram.id])
    }
  }

  // --- coverage notes (info) ---------------------------------------------------
  if (machine.transitions.length > 0) {
    const linkedTransitions = new Set(machine.transitions.map(t => t.useCase.trim()).filter(Boolean))
    for (const uc of useCases) {
      const ref = uc.ref.trim()
      if (ref && !linkedTransitions.has(ref)) {
        push('info', 'uc-no-transitions', 'usecases',
          `${ref} does not trigger any state transition — the transition table has no "Use case" entry for it.`, [uc.id])
      }
    }
  }
  if (diagrams.length > 0) {
    for (const uc of useCases) {
      const ref = uc.ref.trim()
      if (ref && !linkedUcs.has(ref)) {
        push('info', 'uc-no-diagram', 'sequences',
          `${ref} (${uc.title.trim() || 'untitled'}) is not illustrated by any sequence diagram.`, [uc.id])
      }
    }
  }

  return issues
}

/**
 * The document's full verification: state machine internals, the data model
 * (chapter 2) and the Petri model's net analysis (chapter 7) — all
 * canvas-focusable — plus the cross-chapter checks. Runs on every edit.
 */
export function validateDocument(doc: DocumentModel): Issue[] {
  return [
    ...validateDataModel(doc.datamodel),
    ...validateMachine(doc.machine),
    ...analyzePetri(doc.petri),
    ...validateCrossReferences(doc),
  ]
}