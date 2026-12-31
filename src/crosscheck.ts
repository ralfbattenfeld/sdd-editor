import { validateDataModel, validateMachine } from './validation'
import { analyzePetri } from './petrianalysis'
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
 *  - use cases: unique refs, every `rules exercised` ref exists in chapter 6;
 *  - functional rules: unique refs, every business rule (BR-) is exercised by
 *    at least one use case (other prefixes, e.g. NFR-, are review notes);
 *  - state machine: every transition's *Use case* column names a real UC
 *    (the link is focusable on the canvas);
 *  - sequence diagrams: every diagram's use-case link names a real UC, the
 *    diagram's lifelines feature the UC's primary actor, no dangling
 *    messages, no empty diagrams;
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
  const ruleRefs = new Set(rules.map(r => r.ref.trim()).filter(Boolean))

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
  for (const rule of rules) {
    const ref = rule.ref.trim()
    if (!ref) {
      push('error', 'rule-no-ref', 'rules', 'A functional rule without a reference (BR-NN / NFR-NN) cannot be traced — set its Rule ID.', [rule.id])
      continue
    }
    if (seenRuleRefs.has(ref)) {
      push('error', 'rule-duplicate-ref', 'rules', `Duplicate rule reference "${ref}" — refs must be unique.`, [rule.id])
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