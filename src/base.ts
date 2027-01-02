import type { BaseLayer, DataModel, DataModelEnum, DocumentModel, FunctionalRule } from './types'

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

/** The lowercased names of the base data-model enums (enum-name collisions). */
export function baseEnumNames(doc: DocumentModel): Set<string> {
  const names = new Set<string>()
  for (const enumDef of doc.base?.dataModel?.content.enums ?? []) {
    const name = enumDef.name.trim()
    if (name) names.add(name.toLowerCase())
  }
  return names
}

/** Every enum of the *effective* data model — the local chapter 2 ∪ the base. */
export function allDataModelEnums(doc: DocumentModel): DataModelEnum[] {
  return [...(doc.datamodel.enums ?? []), ...(baseDataModel(doc)?.enums ?? [])]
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

/**
 * Build a base layer from another SDD document — the "Set base…" flow. The
 * base content is the source document's chapter 2 (data model) or chapter 6
 * (rules); the two layers are versioned independently.
 *
 * The source document carries no revision of its own, so the version defaults
 * to the sync date — a sortable identifier of "the base as of this day". The
 * analyst can re-sync when the base spec is updated.
 */
function baseMeta(source: DocumentModel, filename: string): Pick<BaseLayer<never>, 'title' | 'version' | 'syncedAt' | 'source'> {
  const now = new Date()
  return {
    title: source.title.trim() || 'Base spec',
    version: now.toISOString().slice(0, 10),
    syncedAt: now.toISOString(),
    source: filename || undefined,
  }
}

/** Embed the source document's data model as this document's base data model. */
export function baseDataModelFromDocument(source: DocumentModel, filename = ''): BaseLayer<DataModel> {
  return { ...baseMeta(source, filename), content: source.datamodel }
}

/** The outcome of resolving a rule's data-model reference. */
export type DataModelRefResolution =
  | { ok: true; kind: 'entity' | 'attribute' | 'enum-value' }
  | { ok: false; reason: 'unknown-entity' | 'unknown-attribute' | 'unknown-enum-value' }

/**
 * Resolve one of a rule's data-model references against the *effective* data
 * model — the local chapter 2 ∪ the base data model, so a rule may point into
 * either. The grammar: `order` is a table, `order.status` a column of that
 * table, `order_status.paid` a value of that enum. For `X.Y` the prefix `X`
 * resolves as an **entity first** (→ column), then as an **enum** (→ value) —
 * entity and enum names must stay distinct, which the checks enforce. Names
 * match case-insensitively, like the entity-name uniqueness check.
 */
export function resolveDataModelRef(doc: DocumentModel, ref: string): DataModelRefResolution {
  const clean = ref.trim()
  const entities = [...doc.datamodel.entities, ...(baseDataModel(doc)?.entities ?? [])]
  const findEntity = (name: string) =>
    entities.find(e => e.name.trim().toLowerCase() === name.trim().toLowerCase())

  const dot = clean.indexOf('.')
  if (dot === -1) {
    // a bare name — a table reference
    return findEntity(clean) ? { ok: true, kind: 'entity' } : { ok: false, reason: 'unknown-entity' }
  }
  const prefix = clean.slice(0, dot)
  const suffix = clean.slice(dot + 1).trim()

  // `entity.attribute` — the column of that table
  const entity = findEntity(prefix)
  if (entity) {
    const hasAttr = entity.attributes.some(a => a.name.trim().toLowerCase() === suffix.toLowerCase())
    return hasAttr ? { ok: true, kind: 'attribute' } : { ok: false, reason: 'unknown-attribute' }
  }

  // `enum.value` — one of the enum's values
  const enumDef = allDataModelEnums(doc).find(e => e.name.trim().toLowerCase() === prefix.toLowerCase())
  if (enumDef) {
    const hasValue = enumDef.values.some(v => v.name.trim().toLowerCase() === suffix.toLowerCase())
    return hasValue ? { ok: true, kind: 'enum-value' } : { ok: false, reason: 'unknown-enum-value' }
  }

  return { ok: false, reason: 'unknown-entity' }
}

/** Embed the source document's functional rules as this document's base rules. */
export function baseRulesFromDocument(source: DocumentModel, filename = ''): BaseLayer<FunctionalRule[]> {
  return { ...baseMeta(source, filename), content: source.rules }
}