import type { DataModel, DocumentModel, FunctionalRule } from './types'

/**
 * Helpers for the optional **base** foundations a document can embed — the
 * base data model (chapter 2) and the base functional rules (chapter 6).
 *
 * A base layer is a read-only snapshot that travels with the document; the
 * local chapters stay purely local. These helpers expose the *effective*
 * (base ∪ local) views the validators and the UI need, so the merge logic
 * lives in one place instead of being re-derived at every call site.
 */

/** The embedded base data model, when the document carries one. */
export function baseDataModel(doc: DocumentModel): DataModel | undefined {
  return doc.base?.dataModel?.content
}

/** The embedded base functional rules, when the document carries one. */
export function baseRules(doc: DocumentModel): FunctionalRule[] | undefined {
  return doc.base?.rules?.content
}

/** The trimmed, non-empty references of the base functional rules. */
export function baseRuleRefs(doc: DocumentModel): Set<string> {
  const refs = new Set<string>()
  for (const rule of doc.base?.rules?.content ?? []) {
    const ref = rule.ref.trim()
    if (ref) refs.add(ref)
  }
  return refs
}

/** The lowercased names of the base data-model entities (table-name collisions). */
export function baseEntityNames(doc: DocumentModel): Set<string> {
  const names = new Set<string>()
  for (const entity of doc.base?.dataModel?.content.entities ?? []) {
    const name = entity.name.trim()
    if (name) names.add(name.toLowerCase())
  }
  return names
}

/**
 * Every rule reference the document knows — the base rules ∪ the local rules.
 * A use case's `ruleRefs` may name either, so the "unknown rule" check resolves
 * against this union.
 */
export function allRuleRefs(doc: DocumentModel): Set<string> {
  const refs = baseRuleRefs(doc)
  for (const rule of doc.rules) {
    const ref = rule.ref.trim()
    if (ref) refs.add(ref)
  }
  return refs
}