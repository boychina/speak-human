import { visibleWarning } from "./reader-model.mjs";

const array = value => Array.isArray(value) ? value : [];

export function countReadingUnits(text, language) {
  if (typeof text !== "string" || !text.trim()) return 0;
  return language === "en" ? text.trim().split(/\s+/u).length : Array.from(text.replace(/\s/gu, "")).length;
}

// Authored text shown in the default report. Count the fuller representation
// when formats differ, such as one unit per bar in HTML.
export function readingEntries(model) {
  const entries = [];
  const add = (path, text, options = {}) => {
    entries.push({ path, text, ...options });
  };
  const claim = (path, value, options) => add(path + ".text", value?.text, { group: path, ...options });

  add("title", model.title);
  add("source.name", model.source?.name);
  if (model.version === 2 && model.mode === "detailed") add("modeReason", model.modeReason);
  const { sourceNote, auditNote, auditNotePath = "audit.notes[0]" } = visibleWarning(model);
  add("source.note", sourceNote);
  add(auditNotePath, auditNote);

  claim("overview", model.overview, { quick: true });
  for (const key of ["keyPoints", "actions", "risks", "questions"]) {
    array(model[key]).forEach((item, i) => {
      const path = `${key}[${i}]`;
      claim(path, item, { quick: key === "keyPoints" });
      if (key === "questions") add(path + ".why", item?.why, { group: path });
    });
  }
  array(model.decisions).forEach((decision, i) => {
    if (decision?.priority !== "blocking") return;
    const path = `decisions[${i}]`;
    claim(path, decision);
    add(path + ".proposal", decision.proposal, { limited: true });
    add(path + ".owner", decision.owner, { limited: true });
  });

  array(model.diagrams).forEach((diagram, i) => {
    const path = `diagrams[${i}]`;
    const addLabel = (suffix, value, title = false) => add(path + suffix, value, { visual: true, title, limited: model.version === 2 });
    addLabel(".title", diagram?.title, true);
    if (diagram?.type === "comparison") {
      array(diagram.columns).forEach((column, j) => addLabel(`.columns[${j}]`, column));
      array(diagram.rows).forEach((row, j) => {
        array(row?.cells).forEach((cell, k) => addLabel(`.rows[${j}].cells[${k}]`, cell));
      });
    } else if (diagram?.type === "bars") {
      array(diagram.items).forEach((item, j) => {
        addLabel(`.items[${j}].label`, item?.label);
        if (typeof item?.value === "number") add(`${path}.items[${j}].value`, String(item.value));
        add(path + ".unit", diagram.unit, { limited: j === 0 });
      });
    } else {
      for (const key of ["nodes", "edges"]) {
        array(diagram?.[key]).forEach((item, j) => addLabel(`.${key}[${j}].label`, item?.label));
      }
    }
  });
  return entries;
}

function budgetLimits(model) {
  const detailed = model.mode === "detailed";
  if (model.language === "en") {
    return detailed ? { quickLimit: 120, mainLimit: 650, itemLimit: 65 } : { quickLimit: 65, mainLimit: 260, itemLimit: 35 };
  }
  return detailed ? { quickLimit: 240, mainLimit: 1500, itemLimit: 120 } : { quickLimit: 150, mainLimit: 600, itemLimit: 65 };
}

export function readingBudget(model, entries = readingEntries(model)) {
  const english = model.language === "en";
  const total = entries.reduce(({ quick, main }, entry) => {
    const length = countReadingUnits(entry.text, model.language);
    return { quick: quick + (entry.quick ? length : 0), main: main + length };
  }, { quick: 0, main: 0 });
  return { ...total, ...budgetLimits(model), unit: english ? "words" : "non-whitespace characters" };
}

function exactText(text) {
  return text?.normalize("NFC").toLowerCase().replace(/\s+/gu, " ").trim().replace(/[。.!！?？]+$/u, "").trim();
}

export function brevityErrors(model) {
  const errors = [];
  const entries = readingEntries(model);
  const budget = readingBudget(model, entries);
  const detailed = model.mode === "detailed";
  if (model.mode !== undefined && !["brief", "detailed"].includes(model.mode)) errors.push("mode: expected brief or detailed");
  if (budget.quick > budget.quickLimit) errors.push(`quick: ${budget.quick}/${budget.quickLimit} ${budget.unit}; shorten overview and key points`);
  if (budget.main > budget.mainLimit) errors.push(`main: ${budget.main}/${budget.mainLimit} ${budget.unit}; remove semantic repeats, move supporting detail to appendix`);

  const limits = { keyPoints: detailed ? 5 : 3, actions: detailed ? 5 : 3, risks: detailed ? 5 : 3, questions: detailed ? 6 : 3 };
  for (const [key, limit] of Object.entries(limits)) {
    if (array(model[key]).length > limit) errors.push(`${key}: at most ${limit} main items`);
  }
  const blockingLimit = detailed ? 12 : 6;
  if (array(model.decisions).filter(d => d?.priority === "blocking").length > blockingLimit) {
    errors.push(`decisions: at most ${blockingLimit} blocking decisions; split by reader task if all are essential`);
  }

  const prose = new Map();
  const captions = new Map();
  for (const { path, text, group, limited, visual, title } of entries) {
    if (typeof text !== "string") continue;
    if ((group || limited) && countReadingUnits(text, model.language) > budget.itemLimit) {
      errors.push(`${path}: exceeds ${budget.itemLimit} ${budget.unit}; shorten while preserving the condition or move supporting detail to appendix`);
    }
    if (!group && !visual) continue;
    const normalized = exactText(text);
    if (!normalized || !/\p{L}/u.test(normalized)) continue;
    // Labels can name the same category in figures explaining different relationships.
    const previous = prose.get(normalized) ?? (title ? captions.get(normalized) : undefined);
    if (previous) errors.push(`${path}: repeats ${previous}; give this information a single place`);
    else if (group) prose.set(normalized, path);
    else if (title) captions.set(normalized, path);
  }
  return errors;
}
