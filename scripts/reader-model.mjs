const documentTypes = ["requirements", "technical-design", "project-report", "meeting-notes", "knowledge", "general"];
const claimStates = ["fact", "proposal", "plan", "inferred", "pending", "conflicting"];
const topics = ["goal", "process", "in-scope", "out-of-scope", "rule", "acceptance"];
const semanticChecks = ["fidelity", "redundancy", "coverage", "visuals", "decisions"];
const array = value => Array.isArray(value) ? value : [];
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const nonempty = value => typeof value === "string" && Boolean(value.trim());
const validId = value => typeof value === "string" && /^[a-z][a-z0-9-]{0,39}$/.test(value);

function itemEntries(model) {
  const sections = ["keyPoints", "actions", "risks", "questions", "diagrams", "decisions", "details"];
  return [
    ["overview", model.overview, "quick", "claim"],
    ...sections.flatMap(section => array(model[section]).map((item, index) => {
      const layer = section === "keyPoints" ? "quick" :
        section === "details" || (section === "decisions" && item?.priority === "other") ? "appendix" : "main";
      const kind = ["decisions", "questions", "diagrams"].includes(section) ? section : "claim";
      return [`${section}[${index}]`, item, layer, kind];
    })),
  ];
}

function validFindingPath(model, path) {
  if (!nonempty(path)) return false;
  if (["main", "quick", "sourceText"].includes(path)) return true;
  if (!/^[a-zA-Z]\w*(?:(?:\.\w+)|(?:\[\d+\]))*$/u.test(path)) return false;
  return path.match(/\w+/gu).every(key => {
    if (!Object.hasOwn(model ?? {}, key)) return false;
    model = model[key];
    return true;
  });
}

function validateReview(model, bad, semanticFailure) {
  const review = model.audit?.semantic;
  if (!object(review) || !object(review.checks) || !Array.isArray(review.findings)) {
    bad("audit.semantic", "provide checks and findings after comparing the final model with the source");
    return;
  }
  const issueCounts = new Map();
  for (const [i, finding] of review.findings.entries()) {
    const path = `audit.semantic.findings[${i}]`;
    const check = finding?.check;
    if (!semanticChecks.includes(check) || !["fail", "unresolved"].includes(review.checks[check])) {
      bad(path + ".check", "findings must refer to a failed or unresolved semantic check");
      continue;
    }
    if (!validFindingPath(model, finding.path) || !nonempty(finding.reason) || !nonempty(finding.repair)) {
      bad(path, "provide a model path, reason and concrete repair");
      continue;
    }
    issueCounts.set(check, (issueCounts.get(check) ?? 0) + 1);
    if (review.checks[check] === "fail") {
      semanticFailure(finding.path, `${check}: ${finding.reason}; repair: ${finding.repair}`);
    }
  }
  for (const check of semanticChecks) {
    const value = review.checks[check];
    const path = `audit.semantic.checks.${check}`;
    const absent = (check === "visuals" && array(model.diagrams).length === 0) ||
      (check === "decisions" && array(model.decisions).length === 0 && array(model.conflicts).length === 0);
    if (absent && value === "not-applicable") continue;
    if (!["pass", "fail", "unresolved"].includes(value)) {
      bad(path, "record pass, fail or unresolved, or not-applicable for absent visuals/decisions");
    } else if (value !== "pass" && !issueCounts.has(check)) {
      bad(path, "add a finding with the affected path, reason and repair");
    } else if (value === "unresolved" && model.audit.status !== "needs-review") {
      bad(path, "unresolved review findings require needs-review and a visible note");
    }
  }
  if (model.source?.coverage === "partial" && review.checks.coverage === "pass") {
    bad("audit.semantic.checks.coverage", "record unresolved coverage for inaccessible source content");
  }
}

export function validateReaderV2(model, anchors, validateRefs, bad, semanticFailure) {
  if (!documentTypes.includes(model.documentType)) {
    bad("documentType", `choose ${documentTypes.join(", ")}`);
  }
  if (model.mode === "detailed" && !nonempty(model.modeReason)) {
    bad("modeReason", "explain the reader request or the essential information that cannot fit in brief mode");
  }
  if (model.mode !== "detailed" && model.modeReason !== undefined) {
    bad("modeReason", "only used in detailed mode");
  }

  const items = new Map();
  for (const [path, item, layer, kind] of itemEntries(model)) {
    if (!object(item)) continue;
    if (!validId(item.id)) bad(path + ".id", "provide a stable lower-case item ID");
    else if (items.has(item.id)) bad(path + ".id", `duplicate of ${items.get(item.id).path}.id`);
    else items.set(item.id, { item, path });

    const field = kind === "decisions" ? "importance" : "priority";
    const priorities = layer === "appendix" ? ["P0", "P1", "P2"] : ["P0", "P1"];
    if (!priorities.includes(item[field])) bad(path + "." + field, `choose ${priorities.join(" or ")} for the ${layer} layer`);
    const states = kind === "decisions" ? ["pending", "conflicting"] : kind === "questions" ? ["gap"] : claimStates;
    if (!states.includes(item.status)) bad(path + ".status", `choose ${states.join(", ")}`);
    if (kind === "claim" && (item.kind === "inferred") !== (item.status === "inferred")) {
      bad(path + ".kind", "use inferred only when status is inferred");
    }
    if (item.decisionStatus !== undefined && (kind !== "claim" || item.decisionStatus !== "confirmed" || item.status !== "fact")) {
      bad(path + ".decisionStatus", "confirmed requires a source-confirmed factual claim; use decisions for pending choices");
    }
    if (item.topic !== undefined && !topics.includes(item.topic)) bad(path + ".topic", `choose ${topics.join(", ")}`);
  }

  const evidenceById = new Map(anchors.filter(object).map(anchor => [anchor.id, anchor]));
  const disputedItems = new Set();
  if (!Array.isArray(model.conflicts)) bad("conflicts", "provide an array of conflicts, empty when none were found");
  for (const [i, conflict] of array(model.conflicts).entries()) {
    const path = `conflicts[${i}]`;
    if (!object(conflict)) {
      bad(path, "expected object");
      continue;
    }
    validateRefs(conflict.refs, path + ".refs");
    const refs = array(conflict.refs);
    const excerpts = new Set(refs.map(id => evidenceById.get(id)?.quote).filter(nonempty).map(quote => quote.replace(/\s+/gu, " ").trim()));
    if (excerpts.size < 2) bad(path + ".refs", "cite two distinct excerpts that show the disagreement");
    const ids = array(conflict.items);
    if (!ids.length || new Set(ids).size !== ids.length) bad(path + ".items", "name one or more distinct disputed item IDs");
    for (const id of ids) {
      const linked = items.get(id);
      if (!linked || linked.item.status !== "conflicting") {
        bad(path + ".items", "all linked items must exist and have conflicting status");
      } else {
        if (!array(linked.item.refs).some(ref => refs.includes(ref))) {
          bad(linked.path + ".refs", `cite evidence from ${path}`);
        }
        disputedItems.add(id);
      }
    }
  }
  for (const [id, { item, path }] of items) {
    if (item.status === "conflicting" && !disputedItems.has(id)) bad(path + ".status", "link the disputed item in conflicts with evidence from both positions");
  }
  validateReview(model, bad, semanticFailure);
}

const statusLabels = {
  en: { proposal: "Proposal", plan: "Plan", inferred: "Inference", pending: "Pending", conflicting: "Source conflict", confirmed: "Confirmed" },
  "zh-CN": { proposal: "建议", plan: "计划", inferred: "推断", pending: "待确认", conflicting: "原文有冲突", confirmed: "已确认" },
};

export function statusLabel(model, item) {
  const isDecision = ["blocking", "other"].includes(item.priority);
  if (item.status === "pending" && isDecision) return undefined;
  const status = model.version === 2 ? item.decisionStatus ?? item.status : item.kind === "inferred" ? "inferred" : undefined;
  const labels = statusLabels[model.language];
  if (labels && isDecision && status === "conflicting") return `${labels.pending} · ${labels.conflicting}`;
  return labels?.[status];
}

export function visibleWarning(model) {
  if (model.audit?.status !== "needs-review") return {};
  const sourceNote = model.source?.coverage === "partial" && nonempty(model.source.note) ? model.source.note : undefined;
  if (model.version !== 2 || !sourceNote) return { sourceNote, auditNote: model.audit.notes?.[0] };

  const review = model.audit.semantic;
  const findings = array(review?.findings);
  const index = findings.findIndex(finding => {
    const check = finding?.check;
    return semanticChecks.includes(check) && check !== "coverage" && review?.checks?.[check] === "unresolved" &&
      nonempty(finding.reason) && finding.reason.trim() !== sourceNote.trim();
  });
  if (index < 0) return { sourceNote };
  return { sourceNote, auditNote: findings[index].reason, auditNotePath: `audit.semantic.findings[${index}].reason` };
}

export function evidenceRefs(model) {
  const disputed = new Map();
  for (const conflict of model.version === 2 ? model.conflicts : []) {
    for (const id of conflict.items) disputed.set(id, [...(disputed.get(id) ?? []), ...conflict.refs]);
  }
  return item => [...new Set([...item.refs, ...(disputed.get(item.id) ?? [])])];
}
