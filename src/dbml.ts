import { Parser, exporter, importer } from '@dbml/core'
import type { DataModel, DataModelCardinality, DataModelEntity, DataModelEnum, DataModelRelationship } from './types'

/**
 * DBML interchange layer for the chapter-2 data model.
 *
 * DBML (Database Markup Language — the text format of dbdiagram.io /
 * Holistics) is the *interchange format*, not the source of truth: the editor
 * works on the structured model, DBML is generated from it (export) and
 * parsed back into it (import), so a `.dbml` file round-trips without loss.
 * Both directions go through the official `@dbml/core` toolchain — a real
 * parse, not regex — and Kroki renders the generated DBML natively (the
 * "DBML" tab previews exactly what the export file contains).
 *
 * Mapping (model → DBML):
 *   entity        → Table (note → table note)
 *   attribute     → column with the settings pk / not null / unique /
 *                   increment / default / note
 *   enum          → `Enum` block (value notes travel as value notes); an
 *                   attribute whose `type` names the enum references it
 *   relationship  → `Ref: from.fromAttr <op> to.toAttr` with op
 *                   many-to-one `>`, one-to-many `<`, one-to-one `-`,
 *                   many-to-many `<>`
 *
 * Import (DBML → model) folds composite primary keys — which the parser
 * normalizes into pk indexes — back into the attribute flags, and converts
 * single-column unique indexes into the `unique` flag. SQL DDL is converted
 * to DBML first (`importer.import`), so an existing CREATE TABLE script
 * bootstraps a model — `CREATE TYPE … AS ENUM` becomes an `Enum` block, and
 * the DDL export turns enums back into native types. `exporter.export` turns
 * the model into DDL for the developers (PostgreSQL / MySQL / MSSQL / Oracle).
 *
 * What deliberately does *not* travel (v1): named / composite / non-unique
 * indexes and schemas (physical detail — the model is flat and logical),
 * relationship descriptions (DBML v13 has no ref-note syntax), and `?`
 * optionality markers (not supported by @dbml/core v13 — optionality lives in
 * the column's not-null).
 */

/** SQL dialects for the DDL hand-off (the import side accepts the same set). */
export type SqlDialect = 'postgres' | 'mysql' | 'mssql' | 'oracle'

export const SQL_DIALECTS: { value: SqlDialect; label: string }[] = [
  { value: 'postgres', label: 'PostgreSQL' },
  { value: 'mysql', label: 'MySQL' },
  { value: 'mssql', label: 'SQL Server' },
  { value: 'oracle', label: 'Oracle' },
]

/** Result of a DBML / SQL import — either the model, or the parser's errors. */
export type DbmlResult =
  | { ok: true; model: DataModel }
  | { ok: false; errors: string[] }

/** Result of the DDL export — either the SQL script, or the compiler's errors. */
export type SqlResult =
  | { ok: true; sql: string }
  | { ok: false; errors: string[] }

/** The DBML operator of each cardinality, from the endpoints' view. */
export const CARDINALITY_OP: Record<DataModelCardinality, string> = {
  'many-to-one': '>',
  'one-to-many': '<',
  'one-to-one': '-',
  'many-to-many': '<>',
}

/* ================= export: model → DBML ================= */

/** Quote a DBML identifier only when it is not a bare word. */
function ident(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return '""'
  return /[^A-Za-z0-9_]/.test(trimmed) ? `"${trimmed.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"` : trimmed
}

/** DBML types with spaces must be quoted (`"double precision"`). */
function columnType(type: string): string {
  const trimmed = type.trim()
  if (!trimmed) return 'string'
  if (/^"/.test(trimmed)) return trimmed
  return /\s/.test(trimmed) ? `"${trimmed}"` : trimmed
}

/**
 * Notes are DBML strings: single-quoted with `\'` for apostrophes (backslashes
 * are literal in DBML — escaping them would double them). Multi-line notes —
 * and notes ending in a backslash, which would eat the closing quote — travel
 * as triple-quoted literals, which keep their line breaks.
 */
function noteLiteral(note: string): string {
  const trimmed = note.trim()
  if ((trimmed.includes('\n') || trimmed.endsWith('\\')) && !trimmed.includes("'''")) {
    return `'''\n${trimmed}\n'''`
  }
  return `'${trimmed.replace(/\s+/g, ' ').replace(/'/g, "\\'")}'`
}

/**
 * The DBML text of a data model — tables in model order, then the refs.
 * Nameless elements fall back to positional placeholders (they are flagged by
 * the chapter's verification); refs with unresolvable endpoints are skipped
 * for the same reason.
 */
export function toDbml(model: DataModel): string {
  const blocks: string[] = []
  const entityName = new Map<string, string>()
  const attrName = new Map<string, string>()

  // Enums first — they are the types the columns reference (the @dbml
  // exporter writes them before the tables too). DBML has no enum-level
  // note; only the values carry notes.
  const enums = model.enums ?? []
  enums.forEach((enumDef, i) => {
    const name = enumDef.name.trim() || `enum_${i + 1}`
    const lines: string[] = [`Enum ${ident(name)} {`]
    enumDef.values.forEach((value, j) => {
      const valueName = value.name.trim() || `value_${j + 1}`
      const suffix = value.note.trim() ? ` [note: ${noteLiteral(value.note)}]` : ''
      lines.push(`  ${ident(valueName)}${suffix}`)
    })
    lines.push('}')
    blocks.push(lines.join('\n'))
  })

  model.entities.forEach((entity, i) => {
    const name = entity.name.trim() || `entity_${i + 1}`
    entityName.set(entity.id, name)
    const lines: string[] = [`Table ${ident(name)} {`]
    entity.attributes.forEach((attr, j) => {
      const attributeName = attr.name.trim() || `attr_${j + 1}`
      attrName.set(attr.id, attributeName)
      const settings: string[] = []
      if (attr.pk) settings.push('pk')
      if (attr.notNull) settings.push('not null')
      if (attr.unique) settings.push('unique')
      if (attr.increment) settings.push('increment')
      if (attr.default.trim()) settings.push(`default: ${attr.default.trim()}`)
      if (attr.note.trim()) settings.push(`note: ${noteLiteral(attr.note)}`)
      const suffix = settings.length > 0 ? ` [${settings.join(', ')}]` : ''
      lines.push(`  ${ident(attributeName)} ${columnType(attr.type)}${suffix}`)
    })
    if (entity.note.trim()) lines.push(`  note: ${noteLiteral(entity.note)}`)
    lines.push('}')
    blocks.push(lines.join('\n'))
  })

  const refLines: string[] = []
  for (const rel of model.relationships) {
    const from = entityName.get(rel.fromEntity)
    const to = entityName.get(rel.toEntity)
    const fromAttr = attrName.get(rel.fromAttr)
    const toAttr = attrName.get(rel.toAttr)
    if (!from || !to || !fromAttr || !toAttr) continue // dangling — verification flags it
    refLines.push(`Ref: ${ident(from)}.${ident(fromAttr)} ${CARDINALITY_OP[rel.cardinality]} ${ident(to)}.${ident(toAttr)}`)
  }
  if (refLines.length > 0) blocks.push(refLines.join('\n'))

  return blocks.join('\n\n') + '\n'
}

/* ================= import: DBML / SQL DDL → model ================= */

/** The parser's diagnostics as readable messages (it throws a diags carrier). */
function diagnosticsOf(error: unknown): string[] {
  const carrier = error as { diags?: { message?: string }[]; message?: string }
  if (Array.isArray(carrier?.diags) && carrier.diags.length > 0) {
    return carrier.diags.map(d => d.message ?? String(d)).slice(0, 8)
  }
  const message = carrier?.message
  if (message && message !== 'error') return [message]
  return ['The file could not be parsed — check its syntax.']
}

/**
 * The canonical DBML literal of a parsed default value — the inverse of what
 * `toDbml` writes, so a default survives an export → import round-trip.
 */
function defaultLiteral(dbdefault: unknown): string {
  const d = dbdefault as { type?: string; value?: unknown } | null | undefined
  if (!d || d.value === undefined || d.value === null) return ''
  switch (d.type) {
    case 'string': return `'${String(d.value).replace(/'/g, "\\'")}'`
    case 'expression': return `\`${d.value}\``
    default: return String(d.value) // number / boolean
  }
}

/** Cardinality from the two endpoint multiplicities ('*' = many, '1' = one). */
function cardinalityOf(left: string, right: string): DataModelCardinality {
  const leftMany = left === '*'
  const rightMany = right === '*'
  if (leftMany && rightMany) return 'many-to-many'
  if (leftMany) return 'many-to-one'
  if (rightMany) return 'one-to-many'
  return 'one-to-one'
}

/**
 * Parse DBML into the data model. Ids follow the sequential `ent-NN` /
 * `attr-NN` / `rel-NN` / `enum-NN` / `enumval-NN` scheme (document order) —
 * the same one the sample and the document exporter use — so export → import
 * stays deep-equal.
 */
export function parseDbml(text: string): DbmlResult {
  let database
  try {
    database = Parser.parse(text, 'dbml')
  } catch (error) {
    return { ok: false, errors: diagnosticsOf(error) }
  }

  const exported = database.export()
  const entities: DataModelEntity[] = []
  const relationships: DataModelRelationship[] = []
  const enums: DataModelEnum[] = []
  const entityIdByTable = new Map<string, string>()
  const attrIdByField = new Map<string, string>()
  let attrCount = 0
  let enumValCount = 0

  for (const schema of exported.schemas) {
    // Enum definitions — the fixed value sets columns may be typed with.
    for (const enumDef of schema.enums ?? []) {
      enums.push({
        id: `enum-${String(enums.length + 1).padStart(2, '0')}`,
        name: enumDef.name,
        values: (enumDef.values ?? []).map(value => {
          enumValCount += 1
          return {
            id: `enumval-${String(enumValCount).padStart(2, '0')}`,
            name: value.name,
            note: value.note ?? '',
          }
        }),
      })
    }
    for (const table of schema.tables) {
      // Composite primary keys arrive as pk indexes — fold them back into
      // the attribute flags; single-column unique indexes set `unique`.
      const pkColumns = new Set<string>()
      const uniqueColumns = new Set<string>()
      for (const index of table.indexes ?? []) {
        const columns = (index.columns ?? [])
          .map(c => c?.value)
          .filter((v): v is string => typeof v === 'string')
        if (index.pk) columns.forEach(c => pkColumns.add(c))
        else if (index.unique && columns.length === 1) uniqueColumns.add(columns[0])
      }

      const entity: DataModelEntity = {
        id: `ent-${String(entities.length + 1).padStart(2, '0')}`,
        name: table.name,
        note: table.note ?? '',
        attributes: [],
        position: { x: 0, y: 0 }, // the caller lays the entities out
      }
      for (const field of table.fields) {
        attrCount += 1
        const id = `attr-${String(attrCount).padStart(2, '0')}`
        entity.attributes.push({
          id,
          name: field.name,
          // type_name already carries the args (`varchar(255)`), enum names stay strings
          type: field.type?.type_name ?? 'string',
          pk: !!field.pk || pkColumns.has(field.name),
          notNull: !!field.not_null,
          unique: !!field.unique || uniqueColumns.has(field.name),
          increment: !!field.increment,
          default: defaultLiteral(field.dbdefault),
          note: field.note ?? '',
        })
        attrIdByField.set(`${table.name}\u0000${field.name}`, id)
      }
      entities.push(entity)
      entityIdByTable.set(table.name, entity.id)
    }

    for (const ref of schema.refs ?? []) {
      const [left, right] = ref.endpoints ?? []
      if (!left || !right) continue
      const fromEntity = entityIdByTable.get(left.tableName)
      const toEntity = entityIdByTable.get(right.tableName)
      const fromAttr = attrIdByField.get(`${left.tableName}\u0000${left.fieldNames?.[0] ?? ''}`)
      const toAttr = attrIdByField.get(`${right.tableName}\u0000${right.fieldNames?.[0] ?? ''}`)
      // The parser resolves endpoints against the file's own tables — a miss
      // here would mean a flattened-schema collision; skip rather than dangle.
      if (!fromEntity || !toEntity || !fromAttr || !toAttr) continue
      relationships.push({
        id: `rel-${String(relationships.length + 1).padStart(2, '0')}`,
        fromEntity,
        fromAttr,
        toEntity,
        toAttr,
        cardinality: cardinalityOf(left.relation, right.relation),
      })
    }
  }

  // The Project block's name when the file carries one (v13 has no syntax for
  // relationship notes, so the ref's runtime `note` stays unread).
  const name = typeof database.name === 'string' ? database.name.trim() : ''
  // `enums` stays absent when the file has none — a model without enums
  // round-trips to a model without the key, and exported JSON stays clean.
  const model: DataModel = { name, entities, relationships }
  if (enums.length > 0) model.enums = enums
  return { ok: true, model }
}

/**
 * @dbml/core 13.1.1 wart: the SQL importer emits optionality markers (`?`
 * around the ref operator, e.g. `?<?`) that its own v13 parser then rejects —
 * the marker syntax is documented but not implemented yet. Optionality is not
 * part of the model anyway (it lives in the column's not-null), so the
 * markers are stripped from the generated Ref lines before parsing.
 */
function stripOptionalityMarkers(dbml: string): string {
  return dbml
    .split('\n')
    .map(line => (/^Ref\b/.test(line.trim())
      ? line.replace(/\?(?=\s*[<>-])|(?<=[<>-])\?/g, '')
      : line))
    .join('\n')
}

/** Convert SQL DDL to DBML, then parse — bootstraps a model from a script. */
export function importSqlDdl(sql: string, dialect: SqlDialect): DbmlResult {
  let dbml: string
  try {
    dbml = importer.import(sql, dialect)
  } catch (error) {
    return { ok: false, errors: [...diagnosticsOf(error), 'Hint: every referenced table must be defined in the same script.'] }
  }
  const parsed = parseDbml(stripOptionalityMarkers(dbml))
  if (!parsed.ok) return { ok: false, errors: parsed.errors }
  return parsed
}

/** The model as SQL DDL for the developers — the physical hand-off layer. */
export function exportSqlDdl(dbml: string, dialect: SqlDialect): SqlResult {
  try {
    return { ok: true, sql: exporter.export(dbml, dialect) }
  } catch (error) {
    return { ok: false, errors: diagnosticsOf(error) }
  }
}

/* ================= downloads ================= */

function slug(title: string): string {
  const s = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return s || 'datamodel'
}

export function dbmlFilename(model: DataModel, docTitle: string): string {
  return `${slug(model.name.trim() || docTitle)}-datamodel.dbml`
}

export function sqlFilename(model: DataModel, docTitle: string): string {
  return `${slug(model.name.trim() || docTitle)}-schema.sql`
}

function download(text: string, filename: string, type: string): void {
  const blob = new Blob([text], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

export function downloadDbml(model: DataModel, docTitle: string): void {
  download(toDbml(model), dbmlFilename(model, docTitle), 'text/plain;charset=utf-8')
}

export function downloadSql(sql: string, model: DataModel, docTitle: string): void {
  download(sql, sqlFilename(model, docTitle), 'text/plain;charset=utf-8')
}