// scripts/sdd-cli.ts
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// src/types.ts
var START_ID = "__start__";

// src/simulation.ts
function defaultStartStateId(m) {
  const initial = m.states.find((s) => s.initial);
  if (initial) return initial.id;
  const entry = m.transitions.find((t) => t.source === START_ID);
  return entry?.target ?? null;
}

// src/petri.ts
function derivePetriFromMachine(m) {
  const start = defaultStartStateId(m);
  const known = new Set(m.states.map((s) => s.id));
  const places = m.states.map((s, i) => ({
    id: `pl-${s.id}`,
    name: s.name,
    description: s.description,
    tokens: (start ? s.id === start : s.initial) ? 1 : 0,
    final: s.final,
    // Rough placement so the derived net is not a pile at (0,0); the user
    // (or Auto layout) fixes it up.
    position: { x: 80 + i % 4 * 300, y: 120 + Math.floor(i / 4) * 220 }
  }));
  const transitions = m.transitions.filter((t) => t.source !== START_ID).map((t) => ({
    id: `pt-${t.id}`,
    name: t.trigger,
    input: known.has(t.source) ? [`pl-${t.source}`] : [],
    output: known.has(t.target) ? [`pl-${t.target}`] : [],
    useCase: t.useCase,
    testRef: t.testRef
  }));
  return { name: `${m.name} (petri)`, places, transitions };
}

// src/migrate.ts
function isDocument(value) {
  const doc = value;
  return !!doc && typeof doc.intro === "string" && Array.isArray(doc.useCases) && Array.isArray(doc.diagrams) && Array.isArray(doc.rules) && !!doc.machine && Array.isArray(doc.machine.states) && Array.isArray(doc.machine.transitions);
}
function emptyDataModel(name = "Data model") {
  return { name, entities: [], relationships: [] };
}
function ensureDiagrams(doc) {
  if (!Array.isArray(doc.diagrams)) {
    doc.diagrams = [];
  }
  doc.diagrams = doc.diagrams.map(
    (diagram) => typeof diagram.useCase === "string" ? diagram : { ...diagram, useCase: "" }
  );
  return doc;
}
function ensureRelations(doc) {
  doc.useCases = doc.useCases.map((uc) => ({
    ...uc,
    includes: Array.isArray(uc.includes) ? uc.includes : [],
    extends: typeof uc.extends === "string" ? uc.extends : ""
  }));
  doc.diagrams = doc.diagrams.map((diagram) => ({
    ...diagram,
    fragments: Array.isArray(diagram.fragments) ? diagram.fragments : []
  }));
  return doc;
}
function sanitizeEnums(datamodel) {
  if (datamodel && datamodel.enums !== void 0 && !Array.isArray(datamodel.enums)) {
    delete datamodel.enums;
  }
}
function ensureDataModel(doc) {
  const datamodel = doc.datamodel;
  if (!datamodel || !Array.isArray(datamodel.entities) || !Array.isArray(datamodel.relationships)) {
    doc.datamodel = emptyDataModel();
  } else {
    sanitizeEnums(datamodel);
  }
  return doc;
}
function ensurePetri(doc) {
  const petri = doc.petri;
  if (!petri || !Array.isArray(petri.places) || !Array.isArray(petri.transitions)) {
    doc.petri = derivePetriFromMachine(doc.machine);
  }
  return doc;
}
function ensureBase(doc) {
  const base = doc.base;
  if (!base || typeof base !== "object") return doc;
  const dm = base.dataModel;
  const dmOk = !!dm && !!dm.content && Array.isArray(dm.content.entities) && Array.isArray(dm.content.relationships);
  if (dm && dmOk) sanitizeEnums(dm.content);
  const rules = base.rules;
  const rulesOk = !!rules && Array.isArray(rules.content);
  if (dmOk && rulesOk) return doc;
  if (!dmOk && !rulesOk) {
    delete doc.base;
  } else {
    if (!dmOk) delete base.dataModel;
    if (!rulesOk) delete base.rules;
  }
  return doc;
}
function migrateDocument(raw) {
  if (!raw || typeof raw !== "object") return null;
  const doc = raw;
  if (typeof doc.intro === "string" && Array.isArray(doc.useCases) && Array.isArray(doc.rules) && doc.machine && typeof doc.machine === "object" && Array.isArray(doc.machine.states)) {
    return ensureBase(ensureRelations(ensurePetri(ensureDataModel(ensureDiagrams(doc)))));
  }
  const chapters = doc.chapters;
  const machine = doc.machine;
  if (!chapters || typeof chapters.intro !== "string" || !machine || !Array.isArray(machine.states)) {
    return null;
  }
  return ensureRelations({
    title: typeof doc.title === "string" ? doc.title : "",
    intro: chapters.intro,
    datamodel: emptyDataModel(),
    useCases: parseUseCasesHtml(typeof chapters.usecases === "string" ? chapters.usecases : ""),
    diagrams: [],
    rules: parseRulesHtml(typeof chapters.rules === "string" ? chapters.rules : ""),
    machine,
    petri: derivePetriFromMachine(machine)
  });
}
var legacyCounter = 0;
function legacyId(prefix) {
  legacyCounter += 1;
  return `${prefix}-legacy-${legacyCounter}`;
}
function emptyUseCase(ref, title) {
  return {
    id: legacyId("uc"),
    ref,
    title,
    primaryActor: "",
    secondaryActors: "",
    trigger: "",
    goal: "",
    preconditions: [],
    mainFlow: [],
    postcondition: "",
    extensions: [],
    ruleRefs: [],
    includes: [],
    extends: ""
  };
}
function parseUseCasesHtml(html) {
  if (!html.trim()) return [];
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const cases = [];
  let current = null;
  for (const node of Array.from(parsed.body.children)) {
    const text = (node.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    if (node.tagName === "H3") {
      const match = text.match(/^(UC-\d+)\s*·\s*(.+)$/);
      current = emptyUseCase(match ? match[1] : "", match ? match[2] : text);
      cases.push(current);
    } else if (node.tagName === "P" && current) {
      if (/^Actor:/i.test(text)) {
        const match = text.match(/^Actor:\s*(.*?)\s*·\s*Trigger:\s*(.*)$/i);
        if (match) {
          current.primaryActor = match[1].trim();
          current.trigger = match[2].trim();
        }
      } else if (/^Main flow:/i.test(text)) {
        current.mainFlow = [{
          id: legacyId("step"),
          actor: "",
          action: text.replace(/^Main flow:\s*/i, ""),
          systemResponse: ""
        }];
      } else if (/^Extensions:/i.test(text)) {
        current.extensions = [{
          id: legacyId("ext"),
          step: "a",
          condition: "",
          behavior: text.replace(/^Extensions:\s*/i, ""),
          backTo: "\u2014 (end)"
        }];
      }
    }
  }
  return cases;
}
function parseRulesHtml(html) {
  if (!html.trim()) return [];
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const rules = [];
  for (const li of Array.from(parsed.body.querySelectorAll("li"))) {
    const text = (li.textContent ?? "").replace(/\s+/g, " ").trim();
    const match = text.match(/^((?:BR|NFR)-\d+)\s*[—–-]\s*(.+?)(?:\s*\(Source:\s*(.+?)\))?$/);
    if (match) {
      rules.push({
        id: legacyId("rule"),
        ref: match[1],
        description: match[2].trim(),
        source: match[3]?.trim() ?? ""
      });
    }
  }
  return rules;
}

// src/validation.ts
function validateMachine(m) {
  const issues = [];
  const { states, transitions } = m;
  let n = 0;
  const push = (severity, code, message, stateIds = [], transitionIds = []) => issues.push({ id: `${code}-${n++}`, severity, code, message, chapter: "statemachine", stateIds, transitionIds });
  if (states.length === 0) {
    push("error", "no-states", "The state machine has no states yet \u2014 add your first state.");
    return issues;
  }
  const known = /* @__PURE__ */ new Set([START_ID, ...states.map((s) => s.id)]);
  const outgoing = (stateId) => transitions.filter((t) => t.source === stateId);
  const initials = states.filter((s) => s.initial);
  const hasEntry = transitions.some((t) => t.source === START_ID);
  if (initials.length === 0 && !hasEntry) {
    push("error", "no-initial", "No initial state: mark exactly one state as initial, or define an entry transition from [*].");
  }
  if (initials.length > 1) {
    push("warning", "multi-initial", `More than one initial state (${initials.map((s) => s.name).join(", ")}).`, initials.map((s) => s.id));
  }
  for (const t of transitions) {
    if (!known.has(t.source)) push("error", "unknown-source", `Transition "${t.trigger || t.id}" references an unknown source state.`, [], [t.id]);
    if (!known.has(t.target)) push("error", "unknown-target", `Transition "${t.trigger || t.id}" references an unknown target state.`, [], [t.id]);
    if (!t.trigger.trim()) {
      push(
        "error",
        "missing-trigger",
        "A transition without a trigger is not allowed (notation: trigger [guard] / action).",
        [t.source, t.target].filter((id) => known.has(id) && id !== START_ID),
        [t.id]
      );
    }
  }
  for (const s of states) {
    const out = outgoing(s.id);
    if (!s.final && out.length === 0) {
      push("error", "dead-end", `State "${s.name}" has no outgoing transitions and is not final \u2014 the process can get stuck here.`, [s.id]);
    }
    if (s.final) {
      const backIntoLifecycle = out.filter((t) => {
        const target = states.find((x) => x.id === t.target);
        return target !== void 0 && !target.final;
      });
      if (backIntoLifecycle.length > 0) {
        push(
          "error",
          "final-with-exits",
          `Final state "${s.name}" must not lead back into the lifecycle \u2014 final states only end the process.`,
          [s.id],
          backIntoLifecycle.map((t) => t.id)
        );
      }
    }
  }
  const groups = /* @__PURE__ */ new Map();
  for (const t of transitions) {
    if (!t.trigger.trim()) continue;
    const key = `${t.source}\0${t.trigger.trim().toLowerCase()}`;
    const group = groups.get(key) ?? [];
    group.push(t);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    if (group.length > 1) {
      const first = group[0];
      const src = states.find((s) => s.id === first.source);
      push(
        "warning",
        "ambiguous-trigger",
        `"${first.trigger}" from ${src ? `"${src.name}"` : "[*]"} fires ${group.length} transitions \u2014 add guards to make them unambiguous.`,
        src ? [first.source] : [],
        group.map((t) => t.id)
      );
    }
  }
  const startIds = [
    ...transitions.filter((t) => t.source === START_ID).map((t) => t.target),
    ...initials.map((s) => s.id)
  ].filter((id) => known.has(id));
  const reachable = new Set(startIds);
  const queue = [...startIds];
  while (queue.length > 0) {
    const current = queue.shift();
    for (const t of transitions) {
      if (t.source === current && !reachable.has(t.target)) {
        reachable.add(t.target);
        queue.push(t.target);
      }
    }
  }
  const unreachable = states.filter((s) => !reachable.has(s.id));
  if (unreachable.length > 0) {
    push(
      "warning",
      "unreachable",
      `Unreachable state${unreachable.length > 1 ? "s" : ""}: ${unreachable.map((s) => `"${s.name}"`).join(", ")} \u2014 no path from the initial state leads there.`,
      unreachable.map((s) => s.id)
    );
  }
  const finals = states.filter((s) => s.final);
  if (finals.length > 0) {
    const canComplete = new Set(finals.map((s) => s.id));
    const reverse = [...finals.map((s) => s.id)];
    while (reverse.length > 0) {
      const current = reverse.shift();
      for (const t of transitions) {
        if (t.target === current && t.source !== START_ID && !canComplete.has(t.source)) {
          canComplete.add(t.source);
          reverse.push(t.source);
        }
      }
    }
    const stuck = states.filter((s) => !s.final && reachable.has(s.id) && !canComplete.has(s.id));
    if (stuck.length > 0) {
      push(
        "warning",
        "cannot-complete",
        `State${stuck.length > 1 ? "s" : ""} ${stuck.map((s) => `"${s.name}"`).join(", ")} can never reach a final state.`,
        stuck.map((s) => s.id)
      );
    }
  }
  const untraceable = transitions.filter((t) => !t.useCase.trim() || !t.testRef.trim());
  if (untraceable.length > 0) {
    push(
      "info",
      "traceability",
      `${untraceable.length} transition${untraceable.length > 1 ? "s" : ""} without a complete use case / test reference \u2014 the spec should be traceable.`,
      [],
      untraceable.map((t) => t.id)
    );
  }
  return issues;
}
function validateDataModel(dm) {
  const issues = [];
  let n = 0;
  const push = (severity, code, message, targetIds = []) => issues.push({ id: `dm-${code}-${n++}`, severity, code: `dm-${code}`, message, chapter: "datamodel", stateIds: [], transitionIds: [], targetIds });
  const { entities, relationships, enums = [] } = dm;
  const seenNames = /* @__PURE__ */ new Map();
  for (const entity of entities) {
    const name = entity.name.trim();
    if (!name) {
      push("error", "entity-no-name", "An entity without a name cannot become a table in the DBML export \u2014 name it.", [entity.id]);
    } else {
      const key = name.toLowerCase();
      seenNames.set(key, [...seenNames.get(key) ?? [], entity.id]);
    }
    if (entity.attributes.length === 0) {
      push(
        "warning",
        "entity-no-attributes",
        `Entity "${name || entity.id}" has no attributes \u2014 add the columns the business wants to track.`,
        [entity.id]
      );
    } else if (!entity.attributes.some((a) => a.pk)) {
      push(
        "warning",
        "entity-no-pk",
        `Entity "${name || entity.id}" has no primary key \u2014 mark the attribute(s) that identify a row.`,
        [entity.id]
      );
    }
    const attrNames = /* @__PURE__ */ new Map();
    for (const attr of entity.attributes) {
      const attrName = attr.name.trim();
      if (!attrName) {
        push("error", "attr-no-name", `An attribute of entity "${name || entity.id}" has no name.`, [attr.id, entity.id]);
      } else {
        attrNames.set(attrName.toLowerCase(), (attrNames.get(attrName.toLowerCase()) ?? 0) + 1);
      }
      if (!attr.type.trim()) {
        push(
          "warning",
          "attr-no-type",
          `Attribute "${attrName || attr.id}" of entity "${name || entity.id}" has no type \u2014 the DBML export needs one (e.g. integer, varchar(255)).`,
          [attr.id, entity.id]
        );
      }
    }
    for (const [attrName, count] of attrNames) {
      if (count > 1) {
        const matching = entity.attributes.filter((a) => a.name.trim().toLowerCase() === attrName);
        const ids = matching.map((a) => a.id);
        push(
          "error",
          "attr-duplicate",
          `Entity "${name}" has ${count} attributes named "${matching[0]?.name.trim() ?? attrName}" \u2014 attribute names must be unique within an entity.`,
          [...ids, entity.id]
        );
      }
    }
  }
  for (const [, ids] of seenNames) {
    if (ids.length > 1) {
      push(
        "error",
        "entity-duplicate",
        `Duplicate entity name "${dm.entities.find((e) => e.id === ids[0])?.name.trim()}" (${ids.length} entities share it) \u2014 names become table names and must be unique.`,
        [...ids]
      );
    }
  }
  const entityIds = new Set(entities.map((e) => e.id));
  const attrIds = new Set(entities.flatMap((e) => e.attributes.map((a) => a.id)));
  const touched = /* @__PURE__ */ new Set();
  for (const rel of relationships) {
    const dangling = [];
    if (!entityIds.has(rel.fromEntity)) dangling.push(rel.fromEntity);
    if (!entityIds.has(rel.toEntity)) dangling.push(rel.toEntity);
    if (!attrIds.has(rel.fromAttr)) dangling.push(rel.fromAttr);
    if (!attrIds.has(rel.toAttr)) dangling.push(rel.toAttr);
    if (dangling.length > 0) {
      push(
        "error",
        "rel-dangling",
        "A relationship references an entity or attribute that does not exist \u2014 re-pick its endpoints.",
        [...dangling, rel.id]
      );
      continue;
    }
    if (rel.fromEntity === rel.toEntity && rel.fromAttr === rel.toAttr) {
      push(
        "error",
        "rel-self-loop",
        "A relationship connects an attribute to itself \u2014 that is no relationship (the DBML parser rejects it).",
        [rel.id]
      );
      continue;
    }
    touched.add(rel.fromEntity);
    touched.add(rel.toEntity);
    if (rel.cardinality === "many-to-many") {
      push(
        "info",
        "rel-many-to-many",
        "Many-to-many relationship \u2014 a physical design realizes it through a junction table; the logical model keeps it as it is.",
        [rel.id]
      );
    }
  }
  for (const entity of entities) {
    if (entities.length > 1 && !touched.has(entity.id)) {
      push(
        "info",
        "entity-orphan",
        `Entity "${entity.name.trim() || entity.id}" is not connected to any other entity \u2014 check whether a relationship is missing.`,
        [entity.id]
      );
    }
  }
  const seenEnumNames = /* @__PURE__ */ new Map();
  for (const enumDef of enums) {
    const name = enumDef.name.trim();
    if (!name) {
      push(
        "error",
        "enum-no-name",
        "An enum without a name cannot become an `Enum` block in the DBML export \u2014 name it.",
        [enumDef.id]
      );
    } else {
      seenEnumNames.set(name.toLowerCase(), [...seenEnumNames.get(name.toLowerCase()) ?? [], enumDef.id]);
    }
    if (enumDef.values.length === 0) {
      push(
        "warning",
        "enum-no-values",
        `Enum "${name || enumDef.id}" has no values \u2014 a value set with no values restricts nothing.`,
        [enumDef.id]
      );
    }
    const valueNames = /* @__PURE__ */ new Map();
    for (const value of enumDef.values) {
      const valueName = value.name.trim();
      if (!valueName) {
        push("error", "enumval-no-name", `A value of enum "${name || enumDef.id}" has no name.`, [value.id, enumDef.id]);
      } else {
        valueNames.set(valueName.toLowerCase(), (valueNames.get(valueName.toLowerCase()) ?? 0) + 1);
      }
    }
    for (const [valueName, count] of valueNames) {
      if (count > 1) {
        const matching = enumDef.values.filter((v) => v.name.trim().toLowerCase() === valueName);
        push(
          "error",
          "enumval-duplicate",
          `Enum "${name}" has ${count} values named "${matching[0]?.name.trim() ?? valueName}" \u2014 value names must be unique within an enum.`,
          [...matching.map((v) => v.id), enumDef.id]
        );
      }
    }
  }
  for (const [, ids] of seenEnumNames) {
    if (ids.length > 1) {
      push(
        "error",
        "enum-duplicate",
        `Duplicate enum name "${enums.find((e) => e.id === ids[0])?.name.trim()}" (${ids.length} enums share it) \u2014 names become enum type names and must be unique.`,
        [...ids]
      );
    }
  }
  const entityNames = new Set(entities.map((e) => e.name.trim().toLowerCase()).filter(Boolean));
  for (const enumDef of enums) {
    const name = enumDef.name.trim();
    if (name && entityNames.has(name.toLowerCase())) {
      push(
        "error",
        "enum-name-collision",
        `Enum "${name}" has the same name as an entity \u2014 rule references resolve entity-first, so the enum's values would be unreachable. Rename one of them.`,
        [enumDef.id]
      );
    }
  }
  return issues;
}

// src/petrianalysis.ts
function initialMarking(net) {
  const marking = {};
  for (const place of net.places) marking[place.id] = Math.max(0, Math.trunc(place.tokens));
  return marking;
}
function enabledTransitions(net, marking) {
  return net.transitions.filter((t) => t.input.every((id) => (marking[id] ?? 0) > 0));
}
function fire(marking, t) {
  if (!t.input.every((id) => (marking[id] ?? 0) > 0)) return null;
  const next = { ...marking };
  for (const id of t.input) next[id] = (next[id] ?? 0) - 1;
  for (const id of t.output) next[id] = (next[id] ?? 0) + 1;
  return next;
}
var MARKING_CAP = 2e3;
function markingKey(net, marking) {
  return net.places.map((p) => `${p.id}:${marking[p.id] ?? 0}`).join("|");
}
function reachableMarkings(net) {
  const start = initialMarking(net);
  const seen = /* @__PURE__ */ new Set([markingKey(net, start)]);
  const queue = [start];
  const markings = [start];
  let truncated = false;
  while (queue.length > 0) {
    if (markings.length >= MARKING_CAP) {
      truncated = true;
      break;
    }
    const current = queue.shift();
    for (const t of enabledTransitions(net, current)) {
      const next = fire(current, t);
      if (!next) continue;
      const key = markingKey(net, next);
      if (!seen.has(key)) {
        seen.add(key);
        queue.push(next);
        markings.push(next);
      }
    }
  }
  return { markings, truncated };
}
function analyzePetri(net) {
  const issues = [];
  let n = 0;
  const push = (severity, code, message, targetIds = []) => issues.push({ id: `p-${code}-${n++}`, severity, code, message, chapter: "petri", stateIds: [], transitionIds: [], targetIds });
  const { places, transitions } = net;
  const placeIds = new Set(places.map((p) => p.id));
  const placeName = (id) => places.find((p) => p.id === id)?.name ?? id;
  const transLabel = (t) => `"${t.name.trim() || t.id}"`;
  if (places.length === 0) {
    push("error", "petri-no-places", "The Petri model has no places yet \u2014 add the conditions the process holds tokens in.");
  }
  if (places.length > 0 && transitions.length === 0) {
    push("warning", "petri-no-transitions", "The Petri model has places but no transitions \u2014 nothing can ever happen.");
  }
  const namesSeen = /* @__PURE__ */ new Map();
  for (const place of places) {
    const name = place.name.trim();
    if (!name) {
      push("warning", "petri-place-no-name", "A place without a name cannot be referenced \u2014 name it.", [place.id]);
    } else if (!namesSeen.has(name.toLowerCase())) {
      namesSeen.set(name.toLowerCase(), []);
    }
    namesSeen.get(name.toLowerCase())?.push(place.id);
    if (place.tokens < 0) {
      push("error", "petri-negative-tokens", `Place "${name}" starts with a negative token count \u2014 that is not a marking.`, [place.id]);
    }
  }
  for (const [name, ids] of namesSeen) {
    if (name && ids.length > 1) {
      push(
        "warning",
        "petri-duplicate-place-name",
        `Duplicate place name "${places.find((p) => p.id === ids[0])?.name}" (${ids.length} places) \u2014 exports reference places by name, so names must be unique.`,
        ids
      );
    }
  }
  for (const t of transitions) {
    if (!t.name.trim()) {
      push("warning", "petri-trans-no-name", "A Petri transition without a name (the event) cannot be read \u2014 name it.", [t.id]);
    }
    const unknown = [...t.input, ...t.output].filter((id) => !placeIds.has(id));
    if (unknown.length > 0) {
      push(
        "error",
        "petri-unknown-place",
        `Petri transition ${transLabel(t)} references a place that no longer exists.`,
        [t.id]
      );
    }
    if (t.input.length === 0 && t.output.length === 0) {
      push("warning", "petri-no-arcs", `Petri transition ${transLabel(t)} has no arcs \u2014 it would fire forever without changing anything.`, [t.id]);
    } else if (t.input.length === 0) {
      push(
        "warning",
        "petri-no-input",
        `Petri transition ${transLabel(t)} has no input place \u2014 it is enabled at all times and produces tokens out of nothing.`,
        [t.id]
      );
    } else if (t.output.length === 0) {
      push(
        "warning",
        "petri-no-output",
        `Petri transition ${transLabel(t)} has no output place \u2014 tokens vanish when it fires.`,
        [t.id]
      );
    }
    if (!t.useCase.trim() && !t.testRef.trim()) {
      push(
        "info",
        "petri-traceability",
        `Petri transition ${transLabel(t)} has no use case / test reference \u2014 traceability to chapters 2 and the tests is missing.`,
        [t.id]
      );
    }
  }
  if (places.length === 0 || transitions.length === 0) return issues;
  const produces = /* @__PURE__ */ new Map();
  for (const t of transitions) {
    for (const id of t.output) produces.set(id, (produces.get(id) ?? 0) + 1);
  }
  const deadPlaces = /* @__PURE__ */ new Set();
  for (const place of places) {
    if (place.tokens === 0 && !(produces.get(place.id) ?? 0)) {
      deadPlaces.add(place.id);
      push(
        "warning",
        "petri-dead-place",
        `Place "${place.name}" can never hold a token \u2014 no transition produces it and it starts empty.`,
        [place.id]
      );
    }
  }
  const { markings, truncated } = reachableMarkings(net);
  const finalIds = new Set(places.filter((p) => p.final).map((p) => p.id));
  for (const marking of markings) {
    if (enabledTransitions(net, marking).length > 0) continue;
    const stuck = places.filter((p) => (marking[p.id] ?? 0) > 0 && !finalIds.has(p.id));
    if (stuck.length > 0) {
      push(
        "error",
        "petri-deadlock",
        `Deadlock: the marking [${stuck.map((p) => `${p.name}\xD7${marking[p.id]}`).join(", ")}] enables no transition \u2014 the process can get stuck. Mark end places final, or add the missing events.`,
        stuck.map((p) => p.id)
      );
    }
  }
  const everEnabled = /* @__PURE__ */ new Set();
  for (const marking of markings) {
    for (const t of enabledTransitions(net, marking)) everEnabled.add(t.id);
  }
  for (const t of transitions) {
    if ([...t.input, ...t.output].some((id) => !placeIds.has(id))) continue;
    const blocking = t.input.filter((id) => deadPlaces.has(id));
    if (blocking.length > 0) {
      push(
        "error",
        "petri-join-incomplete",
        `Petri transition ${transLabel(t)} can never fire \u2014 its input place(s) [${blocking.map(placeName).join(", ")}] are never marked, so the synchronization can never complete.`,
        [t.id]
      );
    } else if (!truncated && !everEnabled.has(t.id)) {
      push(
        "warning",
        "petri-never-enabled",
        `Petri transition ${transLabel(t)} was never enabled in the reachable state space \u2014 check its input places.`,
        [t.id]
      );
    }
  }
  const conflictSeen = /* @__PURE__ */ new Set();
  for (const marking of markings) {
    const enabled = enabledTransitions(net, marking);
    const byInput = /* @__PURE__ */ new Map();
    for (const t of enabled) {
      for (const id of t.input) {
        const group = byInput.get(id) ?? [];
        group.push(t);
        byInput.set(id, group);
      }
    }
    for (const [placeId, group] of byInput) {
      for (let i = 0; i < group.length; i += 1) {
        for (let j = i + 1; j < group.length; j += 1) {
          const a = group[i], b = group[j];
          const key = [a.id, b.id].sort().join("~");
          if (conflictSeen.has(key)) continue;
          conflictSeen.add(key);
          push(
            "info",
            "petri-conflict",
            `Choice: ${transLabel(a)} and ${transLabel(b)} can both fire for the token in "${placeName(placeId)}" \u2014 the process chooses (Petri nets model choice natively; guards are not part of the net).`,
            [a.id, b.id]
          );
        }
      }
    }
  }
  if (!truncated) {
    const start = initialMarking(net);
    for (const place of places) {
      const threshold = Math.max(1, start[place.id] ?? 0);
      let max = threshold;
      for (const marking of markings) max = Math.max(max, marking[place.id] ?? 0);
      if (max > threshold) {
        push(
          "info",
          "petri-accumulation",
          `Place "${place.name}" can hold up to ${max} tokens (it starts with ${start[place.id] ?? 0}) \u2014 tokens accumulate. Is that the resource behaviour you want?`,
          [place.id]
        );
      }
    }
  }
  return issues;
}

// src/base.ts
function baseDataModel(doc) {
  return doc.base?.dataModel?.content;
}
function baseRuleRefs(doc) {
  const refs = /* @__PURE__ */ new Set();
  for (const rule of doc.base?.rules?.content ?? []) {
    const ref = rule.ref.trim();
    if (ref) refs.add(ref);
  }
  return refs;
}
function baseEntityNames(doc) {
  const names = /* @__PURE__ */ new Set();
  for (const entity of doc.base?.dataModel?.content.entities ?? []) {
    const name = entity.name.trim();
    if (name) names.add(name.toLowerCase());
  }
  return names;
}
function baseEnumNames(doc) {
  const names = /* @__PURE__ */ new Set();
  for (const enumDef of doc.base?.dataModel?.content.enums ?? []) {
    const name = enumDef.name.trim();
    if (name) names.add(name.toLowerCase());
  }
  return names;
}
function allDataModelEnums(doc) {
  return [...doc.datamodel.enums ?? [], ...baseDataModel(doc)?.enums ?? []];
}
function allRuleRefs(doc) {
  const refs = baseRuleRefs(doc);
  for (const rule of doc.rules) {
    const ref = rule.ref.trim();
    if (ref) refs.add(ref);
  }
  return refs;
}
function resolveDataModelRef(doc, ref) {
  const clean = ref.trim();
  const entities = [...doc.datamodel.entities, ...baseDataModel(doc)?.entities ?? []];
  const findEntity = (name) => entities.find((e) => e.name.trim().toLowerCase() === name.trim().toLowerCase());
  const dot = clean.indexOf(".");
  if (dot === -1) {
    return findEntity(clean) ? { ok: true, kind: "entity" } : { ok: false, reason: "unknown-entity" };
  }
  const prefix = clean.slice(0, dot);
  const suffix = clean.slice(dot + 1).trim();
  const entity = findEntity(prefix);
  if (entity) {
    const hasAttr = entity.attributes.some((a) => a.name.trim().toLowerCase() === suffix.toLowerCase());
    return hasAttr ? { ok: true, kind: "attribute" } : { ok: false, reason: "unknown-attribute" };
  }
  const enumDef = allDataModelEnums(doc).find((e) => e.name.trim().toLowerCase() === prefix.toLowerCase());
  if (enumDef) {
    const hasValue = enumDef.values.some((v) => v.name.trim().toLowerCase() === suffix.toLowerCase());
    return hasValue ? { ok: true, kind: "enum-value" } : { ok: false, reason: "unknown-enum-value" };
  }
  return { ok: false, reason: "unknown-entity" };
}

// src/crosscheck.ts
function validateCrossReferences(doc) {
  const issues = [];
  let n = 0;
  const push = (severity, code, chapter, message, targetIds = [], transitionIds = []) => issues.push({ id: `x-${code}-${n++}`, severity, code, message, chapter, stateIds: [], transitionIds, targetIds });
  const { useCases, diagrams, rules, machine } = doc;
  const ucRefs = new Set(useCases.map((uc) => uc.ref.trim()).filter(Boolean));
  const ruleRefs = allRuleRefs(doc);
  const seenUcRefs = /* @__PURE__ */ new Map();
  for (const uc of useCases) {
    const ref = uc.ref.trim();
    if (!ref) {
      push("error", "uc-no-ref", "usecases", "A use case without a reference (UC-NN) cannot be traced \u2014 set its UC ID.", [uc.id]);
    } else if (!seenUcRefs.has(ref)) {
      seenUcRefs.set(ref, []);
    }
    seenUcRefs.get(ref)?.push(uc);
    if (!uc.title.trim()) {
      push("warning", "uc-no-title", "usecases", `Use case ${ref || "(no ref)"} has no title.`, [uc.id]);
    }
    for (const ruleRef of uc.ruleRefs) {
      const clean = ruleRef.trim();
      if (clean && !ruleRefs.has(clean)) {
        push(
          "error",
          "uc-unknown-rule",
          "usecases",
          `${ref || "This use case"} exercises rule "${clean}" \u2014 no such functional rule exists (chapter 6).`,
          [uc.id]
        );
      }
    }
    const relation = (target, kind) => {
      const clean = target.trim();
      if (!clean) return;
      if (clean === ref) {
        push(
          "error",
          `uc-self-${kind}`,
          "usecases",
          `${ref || "This use case"} \xAB${kind}\xBBs itself \u2014 a use case cannot include or extend itself.`,
          [uc.id]
        );
        return;
      }
      if (!ucRefs.has(clean)) {
        push(
          "error",
          `uc-unknown-${kind}`,
          "usecases",
          `${ref || "This use case"} \xAB${kind}\xBBs "${clean}" \u2014 no such use case exists.`,
          [uc.id]
        );
      }
    };
    for (const included of uc.includes) relation(included, "include");
    relation(uc.extends, "extend");
  }
  for (const [ref, group] of seenUcRefs) {
    if (ref && group.length > 1) {
      push(
        "error",
        "uc-duplicate-ref",
        "usecases",
        `Duplicate use case reference "${ref}" (${group.length} use cases share it) \u2014 refs must be unique to stay traceable.`,
        group.map((uc) => uc.id)
      );
    }
  }
  const exercisedBy = /* @__PURE__ */ new Map();
  for (const uc of useCases) {
    for (const ruleRef of uc.ruleRefs) {
      const clean = ruleRef.trim();
      if (clean) exercisedBy.set(clean, (exercisedBy.get(clean) ?? 0) + 1);
    }
  }
  const seenRuleRefs = /* @__PURE__ */ new Set();
  const baseRefs = baseRuleRefs(doc);
  for (const rule of rules) {
    const ref = rule.ref.trim();
    if (!ref) {
      push("error", "rule-no-ref", "rules", "A functional rule without a reference (BR-NN / NFR-NN) cannot be traced \u2014 set its Rule ID.", [rule.id]);
      continue;
    }
    if (seenRuleRefs.has(ref)) {
      push("error", "rule-duplicate-ref", "rules", `Duplicate rule reference "${ref}" \u2014 refs must be unique.`, [rule.id]);
    }
    if (baseRefs.has(ref)) {
      push(
        "error",
        "base-rule-duplicate-ref",
        "rules",
        `Rule ${ref} is already defined in the base rules (${doc.base?.rules?.title?.trim() || "the base"}) \u2014 a local rule must not reuse a base reference.`,
        [rule.id]
      );
    }
    seenRuleRefs.add(ref);
    if (!rule.description.trim()) {
      push("warning", "rule-no-description", "rules", `Rule ${ref} has no description.`, [rule.id]);
    }
    if (!exercisedBy.has(ref)) {
      const severity = /^BR-/i.test(ref) ? "warning" : "info";
      push(
        severity,
        "rule-not-exercised",
        "rules",
        /^BR-/i.test(ref) ? `${ref} is exercised by no use case \u2014 link it from chapter 3 ("rules exercised") or remove it.` : `${ref} is not linked from any use case \u2014 non-functional requirements may constrain the whole spec; consider stating where.`,
        [rule.id]
      );
    }
  }
  for (const rule of rules) {
    for (const ref of rule.dataModelRefs ?? []) {
      const clean = ref.trim();
      if (!clean) continue;
      const resolution = resolveDataModelRef(doc, clean);
      if (resolution.ok) continue;
      const dot = clean.indexOf(".");
      const code = resolution.reason === "unknown-attribute" ? "rule-unknown-attribute" : resolution.reason === "unknown-enum-value" ? "rule-unknown-enum-value" : "rule-unknown-entity";
      const message = resolution.reason === "unknown-attribute" ? `Rule ${rule.ref} constrains "${clean}" \u2014 the data model (chapter 2) has no such column.` : resolution.reason === "unknown-enum-value" ? `Rule ${rule.ref} constrains "${clean}" \u2014 enum "${clean.slice(0, dot)}" has no value "${clean.slice(dot + 1).trim()}".` : `Rule ${rule.ref} constrains "${clean}" \u2014 the data model (chapter 2) has no such table or enum.`;
      push("error", code, "rules", message, [rule.id]);
    }
  }
  const baseNames = baseEntityNames(doc);
  for (const entity of doc.datamodel.entities) {
    const name = entity.name.trim();
    if (name && baseNames.has(name.toLowerCase())) {
      push(
        "error",
        "base-dm-duplicate-name",
        "datamodel",
        `Entity "${name}" is already defined in the base data model (${doc.base?.dataModel?.title?.trim() || "the base"}) \u2014 local entities must not redefine base tables.`,
        [entity.id]
      );
    }
  }
  const baseEnums = baseEnumNames(doc);
  for (const enumDef of doc.datamodel.enums ?? []) {
    const name = enumDef.name.trim();
    if (name && baseNames.has(name.toLowerCase())) {
      push(
        "error",
        "base-enum-name-collision",
        "datamodel",
        `Enum "${name}" has the same name as a table in the base data model (${doc.base?.dataModel?.title?.trim() || "the base"}) \u2014 rule references resolve entity-first, so rename one of them.`,
        [enumDef.id]
      );
    }
  }
  for (const entity of doc.datamodel.entities) {
    const name = entity.name.trim();
    if (name && baseEnums.has(name.toLowerCase())) {
      push(
        "error",
        "base-enum-name-collision",
        "datamodel",
        `Entity "${name}" has the same name as an enum in the base data model (${doc.base?.dataModel?.title?.trim() || "the base"}) \u2014 rule references resolve entity-first, so rename one of them.`,
        [entity.id]
      );
    }
  }
  for (const t of machine.transitions) {
    const ref = t.useCase.trim();
    if (ref && !ucRefs.has(ref)) {
      push(
        "error",
        "transition-unknown-uc",
        "statemachine",
        `Transition "${t.trigger.trim() || t.id}" references use case "${ref}" \u2014 no such use case exists (chapter 3).`,
        [],
        [t.id]
      );
    }
  }
  for (const t of doc.petri.transitions) {
    const ref = t.useCase.trim();
    if (ref && !ucRefs.has(ref)) {
      push(
        "error",
        "petri-unknown-uc",
        "petri",
        `Petri transition "${t.name.trim() || t.id}" references use case "${ref}" \u2014 no such use case exists (chapter 3).`,
        [t.id]
      );
    }
  }
  const linkedUcs = /* @__PURE__ */ new Set();
  for (const diagram of diagrams) {
    const name = `"${diagram.title.trim() || "(untitled)"}"`;
    const participantIds = new Set(diagram.participants.map((p) => p.id));
    const ref = diagram.useCase.trim();
    let linkedUc;
    if (ref) {
      linkedUcs.add(ref);
      linkedUc = useCases.find((uc) => uc.ref.trim() === ref);
      if (!linkedUc) {
        push(
          "error",
          "diagram-unknown-uc",
          "sequences",
          `Sequence diagram ${name} references use case "${ref}" \u2014 no such use case exists (chapter 3).`,
          [diagram.id]
        );
      }
    }
    if (diagram.participants.length === 0) {
      push(
        "warning",
        "diagram-no-participants",
        "sequences",
        `Sequence diagram ${name} has no participants \u2014 add the actors and systems that interact.`,
        [diagram.id]
      );
    } else if (diagram.messages.length === 0) {
      push(
        "info",
        "diagram-no-messages",
        "sequences",
        `Sequence diagram ${name} has no messages yet.`,
        [diagram.id]
      );
    }
    if (diagram.messages.some((m) => !participantIds.has(m.from) || !participantIds.has(m.to))) {
      push(
        "error",
        "diagram-dangling-message",
        "sequences",
        `Sequence diagram ${name} has a message that references a participant it does not contain.`,
        [diagram.id]
      );
    }
    const fragmentIds = new Set(diagram.fragments.map((f) => f.id));
    for (const m of diagram.messages) {
      if (m.fragment && !fragmentIds.has(m.fragment)) {
        push(
          "error",
          "diagram-unknown-fragment",
          "sequences",
          `Sequence diagram ${name} has a message that references a fragment the diagram does not contain.`,
          [diagram.id]
        );
      }
    }
    for (const fragment of diagram.fragments) {
      const memberIndices = diagram.messages.flatMap((m, i) => m.fragment === fragment.id ? [i] : []);
      if (memberIndices.length === 0) {
        push(
          "info",
          "diagram-empty-fragment",
          "sequences",
          `Sequence diagram ${name} has a ${fragment.kind} fragment with no messages grouped into it yet.`,
          [diagram.id]
        );
        continue;
      }
      const hasGap = diagram.messages.slice(memberIndices[0], memberIndices[memberIndices.length - 1] + 1).some((m) => m.fragment !== fragment.id);
      if (hasGap) {
        push(
          "error",
          "diagram-fragment-gap",
          "sequences",
          `Sequence diagram ${name}: the messages of a ${fragment.kind} fragment are not consecutive \u2014 move the foreign message out of the frame's range or back into the frame.`,
          [diagram.id]
        );
      }
      if (fragment.kind === "alt") {
        const bad = diagram.messages.find((m) => m.fragment === fragment.id && ((m.branch ?? 0) < 0 || (m.branch ?? 0) >= fragment.conditions.length));
        if (bad) {
          push(
            "warning",
            "diagram-fragment-branch",
            "sequences",
            `Sequence diagram ${name}: a message of the ${fragment.kind} fragment sits outside its ${fragment.conditions.length} branch${fragment.conditions.length === 1 ? "" : "es"} \u2014 reassign it or add a branch.`,
            [diagram.id]
          );
        }
      }
    }
    if (linkedUc && linkedUc.primaryActor.trim() && !diagram.participants.some((p) => p.name.trim().toLowerCase() === linkedUc.primaryActor.trim().toLowerCase())) {
      push(
        "info",
        "diagram-actor-missing",
        "sequences",
        `Sequence diagram ${name} does not include the primary actor "${linkedUc.primaryActor.trim()}" of ${linkedUc.ref} \u2014 check the lifelines.`,
        [diagram.id]
      );
    }
  }
  if (machine.transitions.length > 0) {
    const linkedTransitions = new Set(machine.transitions.map((t) => t.useCase.trim()).filter(Boolean));
    for (const uc of useCases) {
      const ref = uc.ref.trim();
      if (ref && !linkedTransitions.has(ref)) {
        push(
          "info",
          "uc-no-transitions",
          "usecases",
          `${ref} does not trigger any state transition \u2014 the transition table has no "Use case" entry for it.`,
          [uc.id]
        );
      }
    }
  }
  if (diagrams.length > 0) {
    for (const uc of useCases) {
      const ref = uc.ref.trim();
      if (ref && !linkedUcs.has(ref)) {
        push(
          "info",
          "uc-no-diagram",
          "sequences",
          `${ref} (${uc.title.trim() || "untitled"}) is not illustrated by any sequence diagram.`,
          [uc.id]
        );
      }
    }
  }
  return issues;
}
function validateDocument(doc) {
  return [
    ...validateDataModel(doc.datamodel),
    ...validateMachine(doc.machine),
    ...analyzePetri(doc.petri),
    ...validateCrossReferences(doc)
  ];
}

// scripts/sdd-cli.ts
function baseReport(doc) {
  const base = doc.base;
  if (!base) return void 0;
  const dm = base.dataModel;
  const rules = base.rules;
  return {
    ...dm ? {
      dataModel: {
        title: dm.title,
        version: dm.version,
        source: dm.source,
        entities: dm.content.entities.map((e) => e.name),
        enums: (dm.content.enums ?? []).map((e) => e.name)
      }
    } : {},
    ...rules ? {
      rules: {
        title: rules.title,
        version: rules.version,
        source: rules.source,
        refs: rules.content.map((r) => r.ref)
      }
    } : {}
  };
}
function inspectDocument(value, file = "") {
  const doc = requireDocument(value, file);
  const issues = validateDocument(doc);
  const counts = { error: 0, warning: 0, info: 0 };
  for (const issue of issues) counts[issue.severity] += 1;
  return {
    file,
    title: doc.title,
    schemaVersion: doc.schemaVersion ?? null,
    chapters: {
      useCases: doc.useCases.length,
      diagrams: doc.diagrams.length,
      rules: doc.rules.length,
      states: doc.machine.states.length,
      transitions: doc.machine.transitions.length,
      entities: doc.datamodel.entities.length,
      relationships: doc.datamodel.relationships.length,
      enums: (doc.datamodel.enums ?? []).length,
      petriPlaces: doc.petri.places.length,
      petriTransitions: doc.petri.transitions.length
    },
    index: {
      useCases: doc.useCases.map((uc) => ({ id: uc.id, ref: uc.ref, title: uc.title, ruleRefs: uc.ruleRefs })),
      rules: doc.rules.map((rule) => ({ id: rule.id, ref: rule.ref, source: rule.source, dataModelRefs: rule.dataModelRefs ?? [] })),
      states: doc.machine.states.map((s) => ({ id: s.id, name: s.name, initial: s.initial, final: s.final })),
      diagrams: doc.diagrams.map((d) => ({ id: d.id, title: d.title, useCase: d.useCase })),
      entities: doc.datamodel.entities.map((e) => ({ id: e.id, name: e.name, attributes: e.attributes.map((a) => a.name) })),
      enums: (doc.datamodel.enums ?? []).map((e) => ({ id: e.id, name: e.name, values: e.values.map((v) => v.name) }))
    },
    base: baseReport(doc),
    issues,
    counts,
    ok: counts.error === 0
  };
}
function stripPosition(entity) {
  const { position: _position, ...rest } = entity;
  return rest;
}
function keyedLists(doc) {
  return {
    // Use cases and rules are cited by their BA-facing reference — a changed
    // ref is a new reference, so it shows up as removed + added.
    useCases: doc.useCases.map((e) => ({ key: e.ref || e.id, body: stripPosition(e) })),
    rules: doc.rules.map((e) => ({ key: e.ref || e.id, body: stripPosition(e) })),
    states: doc.machine.states.map((e) => ({ key: e.id, body: stripPosition(e) })),
    transitions: doc.machine.transitions.map((e) => ({ key: e.id, body: e })),
    diagrams: doc.diagrams.map((e) => ({ key: e.id, body: e })),
    // Entities are cited by name — their ids come from the DBML parse.
    entities: doc.datamodel.entities.map((e) => ({ key: e.name, body: stripPosition(e) })),
    // Enums are cited by name too — the type a column references.
    enums: (doc.datamodel.enums ?? []).map((e) => ({ key: e.name, body: e }))
  };
}
function layerChange(from, to) {
  if (!from && !to) return void 0;
  const versionChanged = (from?.version ?? null) !== (to?.version ?? null);
  const contentChanged = JSON.stringify(from?.content ?? null) !== JSON.stringify(to?.content ?? null);
  if (!versionChanged && !contentChanged) return void 0;
  return { from: from?.version ?? null, to: to?.version ?? null, contentChanged };
}
function changedFields(a, b) {
  const fields = /* @__PURE__ */ new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...fields].filter((f) => JSON.stringify(a[f]) !== JSON.stringify(b[f])).sort();
}
function issueCounts(doc) {
  const counts = { error: 0, warning: 0, info: 0 };
  for (const issue of validateDocument(doc)) counts[issue.severity] += 1;
  return counts;
}
function diffDocuments(fromValue, toValue, files) {
  const from = requireDocument(fromValue, files.from);
  const to = requireDocument(toValue, files.to);
  const before = keyedLists(from);
  const after = keyedLists(to);
  const added = {};
  const removed = {};
  const changed = {};
  for (const kind of Object.keys(before)) {
    const oldByKey = new Map(before[kind].map((e) => [e.key, e]));
    const newByKey = new Map(after[kind].map((e) => [e.key, e]));
    for (const key of oldByKey.keys()) {
      if (!newByKey.has(key)) (removed[kind] ??= []).push(key);
    }
    for (const [key, entry] of newByKey) {
      const oldEntry = oldByKey.get(key);
      if (!oldEntry) {
        (added[kind] ??= []).push(key);
        continue;
      }
      const fields = changedFields(oldEntry.body, entry.body);
      if (fields.length > 0) (changed[kind] ??= []).push({ key, fields });
    }
  }
  const base = {};
  const dataModelChange = layerChange(from.base?.dataModel, to.base?.dataModel);
  const rulesChange = layerChange(from.base?.rules, to.base?.rules);
  if (dataModelChange) base.dataModel = dataModelChange;
  if (rulesChange) base.rules = rulesChange;
  return {
    files,
    title: from.title !== to.title ? { from: from.title, to: to.title } : null,
    added,
    removed,
    changed,
    ...Object.keys(base).length > 0 ? { base } : {},
    issues: { from: issueCounts(from), to: issueCounts(to) }
  };
}
var UsageError = class extends Error {
};
function requireDocument(value, file) {
  const doc = migrateDocument(value);
  if (!isDocument(doc)) {
    throw new Error(`${file ? `"${file}" is` : "The value is"} not an SDD document \u2014 expected the exported Document JSON.`);
  }
  return doc;
}
function loadDocument(file) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch (err) {
    throw new Error(`cannot read ${file}: ${err instanceof Error ? err.message : String(err)}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(
      `${file} is not valid JSON \u2014 the contract file is the exported Document JSON; convert Markdown/AsciiDoc carriers through the sdd-editor first (see references/carriers.md).`
    );
  }
}
function main(argv) {
  const [command, ...rest] = argv;
  try {
    if (command === "inspect") {
      const file = rest[0];
      if (!file) throw new UsageError("usage: sdd.mjs inspect <file.json>");
      const report = inspectDocument(loadDocument(file), file);
      process.stdout.write(`${JSON.stringify(report, null, 2)}
`);
      process.exitCode = report.ok ? 0 : 1;
      return;
    }
    if (command === "diff") {
      const [from, to] = rest;
      if (!from || !to) throw new UsageError("usage: sdd.mjs diff <old.json> <new.json>");
      const report = diffDocuments(loadDocument(from), loadDocument(to), { from, to });
      process.stdout.write(`${JSON.stringify(report, null, 2)}
`);
      return;
    }
    throw new UsageError("usage: sdd.mjs inspect <file.json>  |  sdd.mjs diff <old.json> <new.json>");
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}
`);
    process.exitCode = err instanceof UsageError ? 2 : 2;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
export {
  diffDocuments,
  inspectDocument
};
