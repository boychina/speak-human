import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { checkModels, loadCorpus, prepare, score, sourceFor } from "../evals/benchmark.mjs";
import { renderEvidence, renderHtml, renderMarkdown, validate } from "../scripts/core.mjs";

const cases = await loadCorpus();
const exampleDir = new URL("../examples/requirements/", import.meta.url);

test("benchmark prepares 20 sources and keeps reference answers out of reader packets", async () => {
  const root = await mkdtemp(join(tmpdir(), "speak-human-corpus-"));
  try {
    const out = join(root, "corpus");
    await prepare(cases, out);
    const types = new Set(cases.map(fixture => fixture.type));
    assert.equal(types.size, 5);
    for (const fixture of cases) {
      assert.equal(await readFile(join(out, fixture.id, "original.md"), "utf8"), sourceFor(fixture));
      const packet = JSON.parse(await readFile(join(out, fixture.id, "questions.json"), "utf8"));
      assert.deepEqual(packet.questions.map(q => Object.keys(q)), fixture.gold.map(() => ["id", "question"]));
    }
    const longSource = sourceFor(cases.find(fixture => fixture.id === "buried-exception"));
    assert.ok(longSource.length > 8000);
    assert.match(longSource.trimEnd().split("\n").at(-1), /不能自动转派/);
    await assert.rejects(prepare(cases, out), { code: "EEXIST" });
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test("v2 requirements example keeps six blockers in main and six others in evidence", async () => {
  const fixture = cases.find(({ id }) => id === "account-clarification");
  const modelText = await readFile(new URL("model.json", exampleDir), "utf8");
  const model = JSON.parse(modelText);
  const source = await readFile(new URL("before.md", exampleDir), "utf8");
  const template = await readFile(new URL("../templates/report.html", import.meta.url), "utf8");
  assert.equal(source, sourceFor(fixture));
  assert.deepEqual(validate(model, source), []);
  assert.deepEqual(model.decisions.map(({ id }) => id), fixture.pending);
  assert.equal(model.decisions.filter(({ priority }) => priority === "blocking").length, 6);
  const report = renderMarkdown(model);
  const appendix = renderEvidence(model);
  const html = renderHtml(model, template);
  for (const d of model.decisions) {
    const renderedText = `**${d.text}**`;
    assert.equal(report.includes(renderedText), d.priority === "blocking", d.id);
    if (d.priority === "other") assert.match(appendix, new RegExp(d.text + "：", "u"));
  }
  assert.match(report, /原文有冲突.*#src-row-account-model.*#src-account-draft/);
  assert.match(report, /撤回授权立即生效/);
  assert.ok(report.indexOf("### 待拍板") < report.indexOf("### 谁负责授权"));
  assert.ok(html.indexOf("<h3>待拍板</h3>") < html.indexOf("<figure>"));
  assert.equal(report, await readFile(new URL("report.md", exampleDir), "utf8"));
  assert.equal(appendix, await readFile(new URL("evidence.md", exampleDir), "utf8"));
  assert.equal(html, await readFile(new URL("report.html", exampleDir), "utf8"));
  const dir = await mkdtemp(join(tmpdir(), "speak-human-models-"));
  try {
    await writeFile(join(dir, fixture.id + ".json"), modelText);
    const results = await checkModels(cases, dir);
    assert.equal(results.find(result => result.caseId === fixture.id).status, "passed");
    assert.equal(results.filter(result => result.status === "missing").length, cases.length - 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("human scores separate conditions and reject that reader seeing the same source twice", () => {
  const row = { caseId: "rollback-window", condition: "A", participant: "p1", seconds: 38, correctAnswers: ["threshold", "content"] };
  const input = {
    mode: "human",
    observations: [row, { ...row, condition: "C", participant: "p2", seconds: 32, correctAnswers: ["threshold", "approval", "content"] }],
  };
  const { arms } = score(cases, input);
  assert.equal(arms.A.accuracy, 2 / 3);
  assert.equal(arms.C.medianSeconds, 32);
  assert.equal(arms.B.medianSeconds, null);
  assert.equal(arms.B.missingCases.length, cases.length);
  assert.throws(() => score(cases, { ...input, observations: [row, { ...row, condition: "C" }] }), /repeated participant/);
});

test("artifact scores report retention, duplication, visual accuracy and pending counts", () => {
  const row = {
    caseId: "retention-conflict", condition: "C", retainedFacts: ["dispute"], hallucinations: 0,
    duplicateUnits: 1, totalUnits: 4, visibleLength: 56,
    visualsCorrect: 2, visualsTotal: 3, matchedPending: ["log-retention"], extraPending: 1,
  };
  const { arms } = score(cases, { mode: "artifact", observations: [row] });
  assert.equal(arms.C.retention, 1);
  assert.equal(arms.C.visibleLength.en.mean, 56);
  assert.equal(arms.C.visibleLength["zh-CN"].mean, null);
  assert.equal(arms.C.duplicateRate, 0.25);
  assert.equal(arms.C.visualAccuracy, 2 / 3);
  assert.equal(arms.C.pendingPrecision, 0.5);
  assert.equal(arms.C.pendingRecall, 1);
  assert.equal(arms.A.hallucinations, null);
  assert.throws(() => score(cases, { mode: "artifact", observations: [{ ...row, duplicateUnits: 5 }] }), /invalid artifact/);
});
