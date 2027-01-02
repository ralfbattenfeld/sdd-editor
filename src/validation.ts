import { START_ID } from './types'
import type { DataModel, Issue, IssueSeverity, Severity, SmTransition, StateMachine } from './types'

/**
 * Verification of the state machine (chapter 5) and the data model
 * (chapter 2) — runs on every edit.
 *
 * State-machine checks (aligned with the "rules of thumb" of the my-sdd
 * templates); the data-model checks are documented on `validateDataModel`:
 *  - exactly one initial state (or an explicit entry transition from [*])
 *  - every transition has a trigger; no dangling state references
 *  - no dead ends: a non-final state must have at least one outgoing transition
 *  - final states end the process (no transitions back into the lifecycle)
 *  - unambiguous triggers: same source + trigger must not fire multiple
 *    transitions unless guards disambiguate (warned, never blocked)
 *  - all states are reachable from the initial state / entry transitions
 *  - every non-final, reachable state can reach a final state
 *  - traceability hint: transitions without use case / test reference
 */
export function validateMachine(m: StateMachine): Issue[] {
  const issues: Issue[] = []
  const { states, transitions } = m
  let n = 0
  const push = (
    severity: IssueSeverity,
    code: string,
    message: string,
    stateIds: string[] = [],
    transitionIds: string[] = [],
  ) => issues.push({ id: `${code}-${n++}`, severity, code, message, chapter: 'statemachine', stateIds, transitionIds })

  if (states.length === 0) {
    push('error', 'no-states', 'The state machine has no states yet — add your first state.')
    return issues
  }

  const known = new Set<string>([START_ID, ...states.map(s => s.id)])
  const outgoing = (stateId: string) => transitions.filter(t => t.source === stateId)

  // --- structure ---------------------------------------------------------
  const initials = states.filter(s => s.initial)
  const hasEntry = transitions.some(t => t.source === START_ID)
  if (initials.length === 0 && !hasEntry) {
    push('error', 'no-initial', 'No initial state: mark exactly one state as initial, or define an entry transition from [*].')
  }
  if (initials.length > 1) {
    push('warning', 'multi-initial', `More than one initial state (${initials.map(s => s.name).join(', ')}).`, initials.map(s => s.id))
  }

  for (const t of transitions) {
    if (!known.has(t.source)) push('error', 'unknown-source', `Transition "${t.trigger || t.id}" references an unknown source state.`, [], [t.id])
    if (!known.has(t.target)) push('error', 'unknown-target', `Transition "${t.trigger || t.id}" references an unknown target state.`, [], [t.id])
    if (!t.trigger.trim()) {
      push('error', 'missing-trigger', 'A transition without a trigger is not allowed (notation: trigger [guard] / action).',
        [t.source, t.target].filter(id => known.has(id) && id !== START_ID), [t.id])
    }
  }

  for (const s of states) {
    const out = outgoing(s.id)
    if (!s.final && out.length === 0) {
      push('error', 'dead-end', `State "${s.name}" has no outgoing transitions and is not final — the process can get stuck here.`, [s.id])
    }
    if (s.final) {
      const backIntoLifecycle = out.filter(t => {
        const target = states.find(x => x.id === t.target)
        return target !== undefined && !target.final
      })
      if (backIntoLifecycle.length > 0) {
        push('error', 'final-with-exits', `Final state "${s.name}" must not lead back into the lifecycle — final states only end the process.`,
          [s.id], backIntoLifecycle.map(t => t.id))
      }
    }
  }

  // --- determinism: same source + trigger, several targets ----------------
  const groups = new Map<string, SmTransition[]>()
  for (const t of transitions) {
    if (!t.trigger.trim()) continue
    const key = `${t.source}\u0000${t.trigger.trim().toLowerCase()}`
    const group = groups.get(key) ?? []
    group.push(t)
    groups.set(key, group)
  }
  for (const group of groups.values()) {
    if (group.length > 1) {
      const first = group[0]
      const src = states.find(s => s.id === first.source)
      push('warning', 'ambiguous-trigger',
        `"${first.trigger}" from ${src ? `"${src.name}"` : '[*]'} fires ${group.length} transitions — add guards to make them unambiguous.`,
        src ? [first.source] : [], group.map(t => t.id))
    }
  }

  // --- reachability (BFS from initial states and entry transitions) -------
  const startIds = [
    ...transitions.filter(t => t.source === START_ID).map(t => t.target),
    ...initials.map(s => s.id),
  ].filter(id => known.has(id))
  const reachable = new Set<string>(startIds)
  const queue = [...startIds]
  while (queue.length > 0) {
    const current = queue.shift()!
    for (const t of transitions) {
      if (t.source === current && !reachable.has(t.target)) {
        reachable.add(t.target)
        queue.push(t.target)
      }
    }
  }
  const unreachable = states.filter(s => !reachable.has(s.id))
  if (unreachable.length > 0) {
    push('warning', 'unreachable',
      `Unreachable state${unreachable.length > 1 ? 's' : ''}: ${unreachable.map(s => `"${s.name}"`).join(', ')} — no path from the initial state leads there.`,
      unreachable.map(s => s.id))
  }

  // --- completion: non-final states must be able to reach a final state ---
  const finals = states.filter(s => s.final)
  if (finals.length > 0) {
    const canComplete = new Set<string>(finals.map(s => s.id))
    const reverse = [...finals.map(s => s.id)]
    while (reverse.length > 0) {
      const current = reverse.shift()!
      for (const t of transitions) {
        if (t.target === current && t.source !== START_ID && !canComplete.has(t.source)) {
          canComplete.add(t.source)
          reverse.push(t.source)
        }
      }
    }
    const stuck = states.filter(s => !s.final && reachable.has(s.id) && !canComplete.has(s.id))
    if (stuck.length > 0) {
      push('warning', 'cannot-complete',
        `State${stuck.length > 1 ? 's' : ''} ${stuck.map(s => `"${s.name}"`).join(', ')} can never reach a final state.`,
        stuck.map(s => s.id))
    }
  }

  // --- traceability hint (my-sdd: every transition references UC + TC) ----
  const untraceable = transitions.filter(t => !t.useCase.trim() || !t.testRef.trim())
  if (untraceable.length > 0) {
    push('info', 'traceability',
      `${untraceable.length} transition${untraceable.length > 1 ? 's' : ''} without a complete use case / test reference — the spec should be traceable.`,
      [], untraceable.map(t => t.id))
  }

  return issues
}

/** Worst severity per state / transition id, for canvas highlighting. */
export function severityByTarget(issues: Issue[]): { states: Map<string, Severity>; transitions: Map<string, Severity> } {
  const states = new Map<string, Severity>()
  const transitions = new Map<string, Severity>()
  const bump = (map: Map<string, Severity>, id: string, sev: Severity) => {
    const current = map.get(id)
    if (!current || (current === 'warning' && sev === 'error')) map.set(id, sev)
  }
  for (const issue of issues) {
    if (issue.severity === 'info') continue
    for (const id of issue.stateIds) bump(states, id, issue.severity)
    for (const id of issue.transitionIds) bump(transitions, id, issue.severity)
  }
  return { states, transitions }
}

/**
 * Verification of the logical data model (chapter 2) — the within-chapter
 * counterpart of what the DBML parser checks on import:
 *
 *  - every entity has a name, and names are unique (case-insensitive — they
 *    become table names in the DBML export);
 *  - every entity with attributes has a name for them, unique within the
 *    entity, and a type; entities should have a primary key;
 *  - relationships connect real entities and attributes, and are not
 *    self-loops on one column (the DBML parser would reject those);
 *  - enums have a name (unique, case-insensitive), their values have names
 *    (unique within the enum), and an enum should carry at least one value;
 *    an enum must not share its name with an entity — rule references resolve
 *    entity-first, so a collision would make the enum's values unreachable;
 *  - review notes (info): many-to-many relationships (a physical design
 *    realizes them through a junction table) and entities that no
 *    relationship touches.
 *
 * An empty model is fine — the chapter is optional content.
 */
export function validateDataModel(dm: DataModel): Issue[] {
  const issues: Issue[] = []
  let n = 0
  const push = (severity: IssueSeverity, code: string, message: string, targetIds: string[] = []) =>
    issues.push({ id: `dm-${code}-${n++}`, severity, code: `dm-${code}`, message, chapter: 'datamodel', stateIds: [], transitionIds: [], targetIds })

  const { entities, relationships, enums = [] } = dm

  // --- entities -------------------------------------------------------------
  const seenNames = new Map<string, string[]>() // lowercase name → entity ids
  for (const entity of entities) {
    const name = entity.name.trim()
    if (!name) {
      push('error', 'entity-no-name', 'An entity without a name cannot become a table in the DBML export — name it.', [entity.id])
    } else {
      const key = name.toLowerCase()
      seenNames.set(key, [...(seenNames.get(key) ?? []), entity.id])
    }
    if (entity.attributes.length === 0) {
      push('warning', 'entity-no-attributes',
        `Entity "${name || entity.id}" has no attributes — add the columns the business wants to track.`, [entity.id])
    } else if (!entity.attributes.some(a => a.pk)) {
      push('warning', 'entity-no-pk',
        `Entity "${name || entity.id}" has no primary key — mark the attribute(s) that identify a row.`, [entity.id])
    }
    const attrNames = new Map<string, number>()
    for (const attr of entity.attributes) {
      const attrName = attr.name.trim()
      if (!attrName) {
        push('error', 'attr-no-name', `An attribute of entity "${name || entity.id}" has no name.`, [attr.id, entity.id])
      } else {
        attrNames.set(attrName.toLowerCase(), (attrNames.get(attrName.toLowerCase()) ?? 0) + 1)
      }
      if (!attr.type.trim()) {
        push('warning', 'attr-no-type',
          `Attribute "${attrName || attr.id}" of entity "${name || entity.id}" has no type — the DBML export needs one (e.g. integer, varchar(255)).`,
          [attr.id, entity.id])
      }
    }
    for (const [attrName, count] of attrNames) {
      if (count > 1) {
        const matching = entity.attributes.filter(a => a.name.trim().toLowerCase() === attrName)
        const ids = matching.map(a => a.id)
        push('error', 'attr-duplicate',
          `Entity "${name}" has ${count} attributes named "${matching[0]?.name.trim() ?? attrName}" — attribute names must be unique within an entity.`,
          [...ids, entity.id])
      }
    }
  }
  for (const [, ids] of seenNames) {
    if (ids.length > 1) {
      push('error', 'entity-duplicate',
        `Duplicate entity name "${dm.entities.find(e => e.id === ids[0])?.name.trim()}" (${ids.length} entities share it) — names become table names and must be unique.`,
        [...ids])
    }
  }

  // --- relationships ----------------------------------------------------------
  const entityIds = new Set(entities.map(e => e.id))
  const attrIds = new Set(entities.flatMap(e => e.attributes.map(a => a.id)))
  const touched = new Set<string>()
  for (const rel of relationships) {
    const dangling: string[] = []
    if (!entityIds.has(rel.fromEntity)) dangling.push(rel.fromEntity)
    if (!entityIds.has(rel.toEntity)) dangling.push(rel.toEntity)
    if (!attrIds.has(rel.fromAttr)) dangling.push(rel.fromAttr)
    if (!attrIds.has(rel.toAttr)) dangling.push(rel.toAttr)
    if (dangling.length > 0) {
      push('error', 'rel-dangling',
        'A relationship references an entity or attribute that does not exist — re-pick its endpoints.',
        [...dangling, rel.id])
      continue
    }
    if (rel.fromEntity === rel.toEntity && rel.fromAttr === rel.toAttr) {
      push('error', 'rel-self-loop',
        'A relationship connects an attribute to itself — that is no relationship (the DBML parser rejects it).',
        [rel.id])
      continue
    }
    touched.add(rel.fromEntity)
    touched.add(rel.toEntity)
    if (rel.cardinality === 'many-to-many') {
      push('info', 'rel-many-to-many',
        'Many-to-many relationship — a physical design realizes it through a junction table; the logical model keeps it as it is.',
        [rel.id])
    }
  }
  for (const entity of entities) {
    if (entities.length > 1 && !touched.has(entity.id)) {
      push('info', 'entity-orphan',
        `Entity "${entity.name.trim() || entity.id}" is not connected to any other entity — check whether a relationship is missing.`,
        [entity.id])
    }
  }

  // --- enums --------------------------------------------------------------------
  const seenEnumNames = new Map<string, string[]>() // lowercase name → enum ids
  for (const enumDef of enums) {
    const name = enumDef.name.trim()
    if (!name) {
      push('error', 'enum-no-name',
        'An enum without a name cannot become an `Enum` block in the DBML export — name it.', [enumDef.id])
    } else {
      seenEnumNames.set(name.toLowerCase(), [...(seenEnumNames.get(name.toLowerCase()) ?? []), enumDef.id])
    }
    if (enumDef.values.length === 0) {
      push('warning', 'enum-no-values',
        `Enum "${name || enumDef.id}" has no values — a value set with no values restricts nothing.`, [enumDef.id])
    }
    const valueNames = new Map<string, number>()
    for (const value of enumDef.values) {
      const valueName = value.name.trim()
      if (!valueName) {
        push('error', 'enumval-no-name', `A value of enum "${name || enumDef.id}" has no name.`, [value.id, enumDef.id])
      } else {
        valueNames.set(valueName.toLowerCase(), (valueNames.get(valueName.toLowerCase()) ?? 0) + 1)
      }
    }
    for (const [valueName, count] of valueNames) {
      if (count > 1) {
        const matching = enumDef.values.filter(v => v.name.trim().toLowerCase() === valueName)
        push('error', 'enumval-duplicate',
          `Enum "${name}" has ${count} values named "${matching[0]?.name.trim() ?? valueName}" — value names must be unique within an enum.`,
          [...matching.map(v => v.id), enumDef.id])
      }
    }
  }
  for (const [, ids] of seenEnumNames) {
    if (ids.length > 1) {
      push('error', 'enum-duplicate',
        `Duplicate enum name "${enums.find(e => e.id === ids[0])?.name.trim()}" (${ids.length} enums share it) — names become enum type names and must be unique.`,
        [...ids])
    }
  }
  // Entity and enum names share one namespace in rule references (`X.Y`
  // resolves entity-first) — a collision would make the enum unreachable.
  const entityNames = new Set(entities.map(e => e.name.trim().toLowerCase()).filter(Boolean))
  for (const enumDef of enums) {
    const name = enumDef.name.trim()
    if (name && entityNames.has(name.toLowerCase())) {
      push('error', 'enum-name-collision',
        `Enum "${name}" has the same name as an entity — rule references resolve entity-first, so the enum's values would be unreachable. Rename one of them.`,
        [enumDef.id])
    }
  }

  return issues
}