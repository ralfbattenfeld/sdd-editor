import { describe, expect, it } from 'vitest'
import {
  CARDINALITY_OP, exportSqlDdl, importSqlDdl, parseDbml, toDbml, dbmlFilename, sqlFilename,
} from './dbml'
import type { DataModel } from './types'

/**
 * The DBML interchange layer: model → DBML → model must be lossless (the
 * sequential id scheme makes it deep-equal), hand-written DBML must import,
 * SQL DDL must bootstrap a model, and the DDL hand-off must produce real SQL.
 */

function attr(id: string, name: string, patch: Partial<DataModel['entities'][number]['attributes'][number]> = {}) {
  return { id, name, type: 'integer', pk: false, notNull: false, unique: false, increment: false, default: '', note: '', ...patch }
}

function entity(id: string, name: string, attributes: DataModel['entities'][number]['attributes'], note = '') {
  return { id, name, note, attributes, position: { x: 0, y: 0 } }
}

const MODEL: DataModel = {
  name: 'Order lifecycle (data)',
  entities: [
    entity('ent-01', 'customer', [
      attr('attr-01', 'id', { pk: true, increment: true }),
      attr('attr-02', 'email', { type: 'varchar(255)', notNull: true, unique: true }),
      attr('attr-03', "note", { type: 'text', note: "the customer's remark" }),
    ], 'A buyer of the webshop'),
    entity('ent-02', 'order', [
      attr('attr-04', 'id', { pk: true }),
      attr('attr-05', 'customer_id', { notNull: true }),
      attr('attr-06', 'source', { type: 'varchar(20)', default: "'direct'" }),
      attr('attr-07', 'created_at', { type: 'timestamp', default: '`now()`' }),
    ], 'multi\nline\nnote'),
  ],
  relationships: [
    { id: 'rel-01', fromEntity: 'ent-02', fromAttr: 'attr-05', toEntity: 'ent-01', toAttr: 'attr-01', cardinality: 'many-to-one' },
  ],
}

describe('toDbml — model → DBML', () => {
  it('writes tables with the column settings and the refs', () => {
    const dbml = toDbml(MODEL)
    expect(dbml).toContain('Table customer {')
    expect(dbml).toContain('id integer [pk, increment]')
    expect(dbml).toContain('email varchar(255) [not null, unique]')
    expect(dbml).toContain("note: 'the customer\\'s remark'")
    expect(dbml).toContain("note: '''\nmulti\nline\nnote\n'''") // multi-line keeps its breaks
    expect(dbml).toContain("default: 'direct'")
    expect(dbml).toContain('default: `now()`')
    expect(dbml).toContain('note: \'A buyer of the webshop\'')
    expect(dbml).toContain('Ref: order.customer_id > customer.id')
  })

  it('quotes types with spaces and nameless elements get placeholders', () => {
    const model: DataModel = {
      name: '',
      entities: [{ id: 'ent-01', name: '', note: '', attributes: [{ id: 'attr-01', name: '', type: 'double precision', pk: false, notNull: false, unique: false, increment: false, default: '', note: '' }], position: { x: 0, y: 0 } }],
      relationships: [],
    }
    const dbml = toDbml(model)
    expect(dbml).toContain('"double precision"')
    expect(dbml).toContain('Table entity_1 {')
    expect(dbml).toContain('attr_1')
  })
})

describe('parseDbml — DBML → model', () => {
  it('round-trips the model deep-equal (names excepted — they travel in the document export)', () => {
    const result = parseDbml(toDbml(MODEL))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.model.entities).toEqual(MODEL.entities)
    expect(result.model.relationships).toEqual(MODEL.relationships)
    // a second generation is stable too
    expect(toDbml(result.model)).toBe(toDbml(MODEL))
  })

  it('folds composite primary keys (parser normalizes them into a pk index) back into the flags', () => {
    const result = parseDbml(`Table t {\n tenant_id int [pk]\n id int [pk]\n name varchar\n}\n`)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const attributes = result.model.entities[0].attributes
    expect(attributes.map(a => a.pk)).toEqual([true, true, false])
  })

  it('maps every cardinality operator and keeps enum types as strings', () => {
    const m2m = parseDbml('Table a {\n id int [pk]\n}\nTable b {\n id int [pk]\n}\nRef: a.id <> b.id\n')
    const o2o = parseDbml('Table a {\n id int [pk]\n}\nTable b {\n id int [pk]\n a_id int\n}\nRef: a.id - b.a_id\n')
    const o2m = parseDbml('Table a {\n id int [pk]\n}\nTable b {\n id int [pk]\n a_id int\n}\nRef: a.id < b.a_id\n')
    const m2o = parseDbml('Table a {\n id int [pk]\n}\nTable b {\n id int [pk]\n a_id int\n}\nRef: b.a_id > a.id\n')
    expect(m2m.ok && m2m.model.relationships[0].cardinality).toBe('many-to-many')
    expect(o2o.ok && o2o.model.relationships[0].cardinality).toBe('one-to-one')
    expect(o2m.ok && o2m.model.relationships[0].cardinality).toBe('one-to-many')
    expect(m2o.ok && m2o.model.relationships[0].cardinality).toBe('many-to-one')
    // endpoint order follows the file
    expect(o2m.ok && o2m.model.relationships[0].fromEntity).toBe('ent-01')

    const typed = parseDbml('Table j {\n id int [pk]\n status job_status\n}\n')
    expect(typed.ok && typed.model.entities[0].attributes[1].type).toBe('job_status')
  })

  it('reports parser diagnostics instead of throwing', () => {
    const result = parseDbml('this is not dbml at all ][[')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors.length).toBeGreaterThan(0)
    expect(result.errors[0]).not.toBe('')
  })

  it('parses empty input into an empty model', () => {
    const result = parseDbml('')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.model.entities).toEqual([])
    expect(result.model.relationships).toEqual([])
  })

  it('keeps self-referencing foreign keys', () => {
    const result = parseDbml('Table e {\n id int [pk]\n manager_id int\n}\nRef: e.manager_id > e.id\n')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.model.relationships[0].fromEntity).toBe(result.model.relationships[0].toEntity)
    expect(result.model.relationships[0].cardinality).toBe('many-to-one')
  })

  it('covers every cardinality operator constant', () => {
    expect(CARDINALITY_OP).toEqual({
      'many-to-one': '>',
      'one-to-many': '<',
      'one-to-one': '-',
      'many-to-many': '<>',
    })
  })
})

describe('SQL DDL hand-off', () => {
  const DDL = [
    'CREATE TABLE departments (',
    '  id INT NOT NULL,',
    '  name VARCHAR(100) NOT NULL,',
    '  CONSTRAINT pk_departments PRIMARY KEY (id)',
    ');',
    '',
    'CREATE TABLE staff (',
    '  id INT NOT NULL,',
    '  name VARCHAR(100),',
    '  dept_id INT,',
    '  CONSTRAINT pk_staff PRIMARY KEY (id),',
    '  CONSTRAINT fk_staff_dept FOREIGN KEY (dept_id) REFERENCES departments (id)',
    ');',
  ].join('\n')

  it('bootstraps a model from a PostgreSQL script', () => {
    const result = importSqlDdl(DDL, 'postgres')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.model.entities.map(e => e.name)).toEqual(['departments', 'staff'])
    const staff = result.model.entities[1]
    expect(staff.attributes.find(a => a.name === 'id')?.pk).toBe(true)
    expect(staff.attributes.find(a => a.name === 'dept_id')?.type.toLowerCase()).toBe('int')
    // The SQL importer writes the referenced side first — `departments.id < staff.dept_id`
    const rel = result.model.relationships[0]
    expect(rel.cardinality).toBe('one-to-many')
    const fromEntity = result.model.entities.find(e => e.id === rel.fromEntity)
    const toEntity = result.model.entities.find(e => e.id === rel.toEntity)
    expect(fromEntity?.name).toBe('departments')
    expect(toEntity?.name).toBe('staff')
    expect(toEntity?.attributes.find(a => a.id === rel.toAttr)?.name).toBe('dept_id')
    expect(fromEntity?.attributes.find(a => a.id === rel.fromAttr)?.name).toBe('id')
  })

  it('reports conversion failures with a hint', () => {
    const result = importSqlDdl('CREATE TABLE orphan (id INT REFERENCES missing(id));', 'postgres')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors.some(e => e.includes('same script'))).toBe(true)
  })

  it('exports the model as PostgreSQL DDL with the notes as comments', () => {
    const result = exportSqlDdl(toDbml(MODEL), 'postgres')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.sql).toContain('CREATE TABLE "customer"')
    expect(result.sql).toContain('CREATE TABLE "order"')
    expect(result.sql).toContain('COMMENT ON')
    expect(result.sql).toContain('FOREIGN KEY')
  })

  it('fails cleanly on unparseable DBML', () => {
    const result = exportSqlDdl('Table broken {', 'postgres')
    expect(result.ok).toBe(false)
  })
})

describe('enums — first-class value sets', () => {
  const MODEL_WITH_ENUMS: DataModel = {
    name: 'Order lifecycle (data)',
    entities: [
      entity('ent-01', 'order', [
        attr('attr-01', 'id', { pk: true }),
        attr('attr-02', 'status', { type: 'order_status', notNull: true }),
      ]),
    ],
    relationships: [],
    enums: [
      {
        id: 'enum-01',
        name: 'order_status',
        values: [
          { id: 'enumval-01', name: 'new', note: '' },
          { id: 'enumval-02', name: 'paid', note: "the customer's payment" },
          { id: 'enumval-03', name: 'cancelled', note: '' },
        ],
      },
    ],
  }

  it('writes Enum blocks — before the tables, value notes included', () => {
    const dbml = toDbml(MODEL_WITH_ENUMS)
    expect(dbml).toContain('Enum order_status {')
    expect(dbml).toContain('new')
    expect(dbml).toContain("paid [note: 'the customer\\'s payment']")
    expect(dbml.indexOf('Enum order_status')).toBeLessThan(dbml.indexOf('Table order'))
  })

  it('round-trips the enums deep-equal (sequential enum-NN / enumval-NN ids)', () => {
    const result = parseDbml(toDbml(MODEL_WITH_ENUMS))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.model.enums).toEqual(MODEL_WITH_ENUMS.enums)
    // a second generation is stable too
    expect(toDbml(result.model)).toBe(toDbml(MODEL_WITH_ENUMS))
  })

  it('keeps the enums key absent for a model without enums', () => {
    const result = parseDbml(toDbml(MODEL))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.model.enums).toBeUndefined()
  })

  it('imports enums from SQL DDL (CREATE TYPE … AS ENUM)', () => {
    const result = importSqlDdl(
      "CREATE TYPE order_status AS ENUM ('new', 'paid');\nCREATE TABLE \"order\" (id INT, status order_status);",
      'postgres',
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.model.enums?.[0].name).toBe('order_status')
    expect(result.model.enums?.[0].values.map(v => v.name)).toEqual(['new', 'paid'])
    expect(result.model.entities[0].attributes.find(a => a.name === 'status')?.type).toBe('order_status')
  })

  it('exports enums to SQL DDL — CREATE TYPE for PostgreSQL, inline ENUM for MySQL', () => {
    const pg = exportSqlDdl(toDbml(MODEL_WITH_ENUMS), 'postgres')
    expect(pg.ok).toBe(true)
    if (!pg.ok) return
    expect(pg.sql).toContain('CREATE TYPE "order_status" AS ENUM')
    expect(pg.sql).toContain('"status" order_status')

    const my = exportSqlDdl(toDbml(MODEL_WITH_ENUMS), 'mysql')
    expect(my.ok).toBe(true)
    if (!my.ok) return
    expect(my.sql).toContain("ENUM ('new', 'paid', 'cancelled')")
  })
})

describe('filenames', () => {
  it('slugifies the model name', () => {
    expect(dbmlFilename(MODEL, 'doc')).toBe('order-lifecycle-data-datamodel.dbml')
    expect(sqlFilename({ ...MODEL, name: '' }, 'My Doc!')).toBe('my-doc-schema.sql')
    expect(dbmlFilename({ ...MODEL, name: '' }, '')).toBe('datamodel-datamodel.dbml')
  })
})