import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { readingBudget, renderEvidence, renderHtml, renderMarkdown, validate } from "../scripts/core.mjs";
import { loadCorpus, sourceFor } from "./benchmark.mjs";

const requirementsUrl = new URL("../examples/requirements/model.json", import.meta.url);
const candidatesUrl = new URL("./regression-candidates.json", import.meta.url);

function buildModel(fixture, draft) {
  const anchors = new Map();
  const ref = index => {
    if (!anchors.has(index)) {
      const repeatOffset = fixture.repeat && index >= fixture.repeat.beforeLine ? fixture.repeat.count : 0;
      const line = index + repeatOffset;
      anchors.set(index, {
        id: `line-${line}`, location: "original.md", startLine: line, endLine: line, quote: fixture.lines[index - 1],
      });
    }
    return anchors.get(index).id;
  };
  const refsFor = indexes => [indexes].flat().map(ref);
  const claim = (id, [text, indexes, status = "fact", decisionStatus]) => ({
    id, text, priority: "P0", status, refs: refsFor(indexes),
    kind: status === "inferred" ? "inferred" : "stated",
    ...(decisionStatus ? { decisionStatus } : {}),
  });

  const conflicts = [];
  const decisions = (draft.decisions ?? []).map(([id, text, proposal, owner, line, opposingLine]) => {
    const refs = [ref(line)];
    if (opposingLine) conflicts.push({ items: [id], refs: [...refs, ref(opposingLine)] });
    return {
      id, text, proposal, owner, refs, importance: "P0", priority: "blocking",
      status: opposingLine ? "conflicting" : "pending",
    };
  });
  const { table } = draft;
  const diagrams = table ? [{
    id: "plan-limits", priority: "P0", status: "fact", type: "comparison",
    title: table.title, refs: refsFor(table.refs), columns: table.columns,
    rows: table.rows.map(([cells, line]) => ({ cells, refs: [ref(line)] })),
  }] : [];
  const audit = {
    status: fixture.partial ? "needs-review" : "reviewed",
    notes: fixture.partial ? [draft.warning] : [],
    semantic: {
      checks: {
        fidelity: "pass", redundancy: "pass", coverage: fixture.partial ? "unresolved" : "pass",
        visuals: diagrams.length ? "pass" : "not-applicable",
        decisions: decisions.length ? "pass" : "not-applicable",
      },
      findings: fixture.partial ? [{
        check: "coverage", path: "source.coverage", reason: fixture.partial,
        repair: "Review page two if it becomes available.",
      }] : [],
    },
  };

  const model = {
    version: 2, mode: "brief", title: draft.title, language: fixture.language, documentType: fixture.type,
    source: {
      name: "original.md", coverage: fixture.partial ? "partial" : "complete",
      ...(fixture.partial ? { note: fixture.partial + " " + draft.warning } : {}),
    },
    reader: { role: "reader", goal: fixture.task },
    overview: claim("core", draft.quick),
    keyPoints: (draft.points ?? []).map((entry, i) => claim(`point-${i}`, entry)),
    actions: (draft.actions ?? []).map((entry, i) => claim(`action-${i}`, entry)),
    details: [], risks: [], questions: [], diagrams, decisions, conflicts, audit,
  };
  return { ...model, anchors: [...anchors.values()].sort((a, b) => a.startLine - b.startLine) };
}

export async function regressionCases() {
  const [cases, requirementsRaw, candidatesRaw] = await Promise.all([
    loadCorpus(), readFile(requirementsUrl, "utf8"), readFile(candidatesUrl, "utf8"),
  ]);
  const drafts = JSON.parse(candidatesRaw);
  return cases.map(fixture => {
    const model = fixture.id === "account-clarification" ? JSON.parse(requirementsRaw) : buildModel(fixture, drafts[fixture.id]);
    return { fixture, model, source: sourceFor(fixture) };
  });
}

async function main() {
  const [directory, ...extra] = process.argv.slice(2);
  if (!directory || extra.length) throw Error("Usage: node evals/regression.mjs new-output-dir");
  const cases = await regressionCases();
  const template = await readFile(new URL("../templates/report.html", import.meta.url), "utf8");
  await mkdir(directory);
  const reports = [];
  for (const { fixture, model, source } of cases) {
    const errors = validate(model, source);
    if (errors.length) throw Error(`${fixture.id}:\n${errors.join("\n")}`);
    const folder = join(directory, fixture.id);
    await mkdir(folder);
    await Promise.all([
      writeFile(join(folder, "original.md"), source, { flag: "wx" }),
      writeFile(join(folder, "model.json"), JSON.stringify(model, null, 2) + "\n", { flag: "wx" }),
      writeFile(join(folder, "report.html"), renderHtml(model, template), { flag: "wx" }),
      writeFile(join(folder, "report.md"), renderMarkdown(model), { flag: "wx" }),
      writeFile(join(folder, "evidence.md"), renderEvidence(model), { flag: "wx" }),
    ]);
    reports.push({ caseId: fixture.id, readingBudget: readingBudget(model) });
  }
  console.log(JSON.stringify({ cases: reports.length, reports }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
