import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { checkModels, loadCorpus, prepare, score, sourceFor } from "../evals/benchmark.mjs";
import { prepareGrading, scoreStudy } from "../evals/human.mjs";
import { preparePilot } from "../evals/pilot.mjs";
import { regressionCases } from "../evals/regression.mjs";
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
    if (d.priority === "other") assert.ok(appendix.includes(`- ${d.text} — **原文建议（未定）**：`), d.id);
  }
  assert.match(report, /原文有冲突.*#src-row-account-model.*#src-account-draft/);
  assert.match(report, /本期授权仅限内部项目，生产项目和匿名访问均不在范围内/);
  assert.match(report, /账号模型仍待拍板，正文已写明每人只使用一个账号/);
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

test("all 20 hand-authored regression models validate and render three outputs", async () => {
  const candidates = await regressionCases();
  assert.equal(candidates.length, 20);
  const template = await readFile(new URL("../templates/report.html", import.meta.url), "utf8");
  for (const { fixture, model, source } of candidates) {
    assert.deepEqual(validate(model, source), [], fixture.id);
    const report = renderMarkdown(model);
    const html = renderHtml(model, template);
    const evidence = renderEvidence(model);
    const links = [...report.matchAll(/\]\(evidence\.md#(src-[a-z0-9-]+)\)/g)];
    assert.ok(links.length, fixture.id);
    for (const [, id] of links) assert.match(evidence, new RegExp(`id="${id}"`));
    assert.match(html, /<details><summary>/);
    if (fixture.visual === "none") assert.equal(model.diagrams.length, 0, fixture.id);
    if (fixture.partial) assert.match(html, /Source coverage is partial/);
    assert.deepEqual(model.decisions.map(({ id }) => id), fixture.pending ?? [], fixture.id);
  }
});

test("the standalone Markdown appendix keeps comparison headers and per-row evidence", async () => {
  const pricing = (await regressionCases()).find(({ fixture }) => fixture.id === "pricing-matrix");
  assert.deepEqual(validate(pricing.model, pricing.source), []);
  const report = renderMarkdown(pricing.model);
  const appendix = renderEvidence(pricing.model);
  const headers = "| Plan | Region | Exports | Reset | Sources |";
  assert.ok(report.includes(headers));
  assert.ok(appendix.includes(headers));
  assert.ok(appendix.includes("| Audit | US | 10 files/day with approval | 05:00 UTC | [4](#src-line-7) |"));
  assert.match(appendix, /id="src-line-7"/u);
});

test("pilot packets rotate each source across A/B/C and keep assignments private", async () => {
  const root = await mkdtemp(join(tmpdir(), "speak-human-pilot-"));
  try {
    const directory = join(root, "pilot");
    const result = await preparePilot(directory);
    assert.deepEqual(result, { directory, cases: 20, groups: 3, packets: 60 });
    const assignments = JSON.parse(await readFile(join(directory, "assignments.json"), "utf8"));
    const manifest = JSON.parse(await readFile(join(directory, "study.json"), "utf8"));
    const presentation = createHash("sha256");
    for (const { caseId, condition, group, order } of assignments) {
      const folder = `${String(order).padStart(2, "0")}-${caseId}`;
      const document = condition === "C" ? "read.html" : "read.md";
      const content = await readFile(join(directory, "reader-packets", group, folder, document), "utf8");
      presentation.update(JSON.stringify([caseId, condition, content]));
    }
    assert.equal(manifest.presentationDigest, presentation.digest("hex"));
    const lengths = JSON.parse(await readFile(join(directory, "artifact-lengths.json"), "utf8"));
    assert.equal(lengths.length, cases.length);
    const example = lengths.find(({ caseId }) => caseId === "account-clarification");
    assert.equal(example.C, 199);
    assert.ok(lengths.find(({ caseId }) => caseId === "buried-exception").A > 8000);
    for (const { id } of cases) {
      const trials = assignments.filter(({ caseId }) => caseId === id);
      assert.deepEqual(trials.map(trial => trial.condition).sort(), ["A", "B", "C"]);
      assert.equal(new Set(trials.map(({ group }) => group)).size, 3);
      for (const trial of trials) {
        const run = `${String(trial.order).padStart(2, "0")}-${id}`;
        const packet = join(directory, "reader-packets", trial.group, run);
        const questions = JSON.parse(await readFile(join(packet, "questions.json"), "utf8"));
        assert.ok(!Object.hasOwn(questions, "condition"));
        assert.ok(questions.questions.every(q => !Object.hasOwn(q, "answer")));
        const report = await readFile(join(packet, questions.document), "utf8");
        if (trial.condition === "C") assert.match(report, /<!doctype html>/i);
      }
    }
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test("short pilot reduces each reader's workload and keeps every case in the three-way comparison", async () => {
  const root = await mkdtemp(join(tmpdir(), "speak-human-short-pilot-"));
  try {
    const directory = join(root, "short");
    const result = await preparePilot(directory, { short: true });
    assert.deepEqual(result, { directory, cases: 20, groups: 18, packets: 60 });
    const study = JSON.parse(await readFile(join(directory, "study.json"), "utf8"));
    const byCase = new Map(cases.map(fixture => [fixture.id, fixture]));
    assert.equal(study.blocks.length, 6);
    assert.equal(new Set(study.blocks.flatMap(block => block.groups)).size, result.groups);
    for (const block of study.blocks) {
      assert.equal(block.groups.length, 3);
      const variants = block.groups.map(group => study.assignments.filter(row => row.group === group));
      assert.ok(variants.every(rows => rows.length >= 3 && rows.length <= 4));
      const caseIds = variants[0].map(row => row.caseId).sort();
      for (const rows of variants) {
        assert.deepEqual(rows.map(row => row.caseId).sort(), caseIds);
        assert.equal(new Set(rows.map(row => row.condition)).size, 3);
        assert.ok(rows.every(row => byCase.get(row.caseId).language === block.language));
        const guide = await readFile(join(directory, "reader-packets", rows[0].group, "index.html"), "utf8");
        const embedded = JSON.parse(guide.match(/<script type="application\/json" id="task">([^]*?)<\/script>/u)?.[1] ?? "null");
        assert.ok(embedded?.bundled);
        assert.equal(embedded.studyId, study.studyId);
        assert.equal(embedded.group, rows[0].group);
        assert.deepEqual(embedded.tasks.map(task => task.caseId), rows.map(row => row.caseId));
        assert.ok(embedded.tasks.every(task => task.material.startsWith("<!doctype html>") &&
          task.questions.every(question => !Object.hasOwn(question, "answer"))));
      }
      for (const caseId of caseIds) {
        assert.equal(new Set(variants.flat().filter(row => row.caseId === caseId).map(row => row.order)).size, 3);
      }
    }
    for (const { id } of cases) {
      assert.deepEqual(study.assignments.filter(row => row.caseId === id).map(row => row.condition).sort(), ["A", "B", "C"]);
    }
    const full = join(root, "full");
    await preparePilot(full);
    const fullStudy = JSON.parse(await readFile(join(full, "study.json"), "utf8"));
    assert.equal(study.corpusDigest, fullStudy.corpusDigest);
    assert.equal(study.materialsDigest, fullStudy.materialsDigest);
    assert.equal(study.presentationDigest, fullStudy.presentationDigest);
    assert.notEqual(study.packetDigest, fullStudy.packetDigest);

    const responses = study.assignments.map(({ caseId, group }) => ({
      studyId: study.studyId, caseId, group, participant: "test-" + group,
      seconds: 90, initialReadingSeconds: 45,
      answers: Object.fromEntries(byCase.get(caseId).gold.map(item => [item.id, ""])),
    }));
    const grading = prepareGrading(cases, study, responses);
    for (const reply of grading.replies) reply.correctAnswers = [];
    const scored = scoreStudy(cases, study, responses, grading);
    assert.equal(scored.study.readers, 18);
    assert.equal(scored.study.matchedCases, 20);
    assert.ok(scored.study.coverage.every(row => row.A === 1 && row.B === 1 && row.C === 1));
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test("the pilot packet fingerprint detects a timing-page change across otherwise identical studies", async () => {
  const root = await mkdtemp(join(tmpdir(), "speak-human-packet-digest-"));
  try {
    const build = async (name, generate) => {
      const directory = join(root, name);
      await generate(directory);
      return JSON.parse(await readFile(join(directory, "study.json"), "utf8"));
    };
    const original = await build("original", preparePilot);
    const repeat = await build("repeat", preparePilot);
    assert.notEqual(repeat.studyId, original.studyId);
    assert.match(original.packetDigest, /^[a-f0-9]{64}$/u);
    assert.equal(repeat.packetDigest, original.packetDigest);

    const changed = join(root, "changed");
    await Promise.all(["evals", "scripts", "templates", "examples"].map(name =>
      cp(new URL(`../${name}/`, import.meta.url), join(changed, name), { recursive: true })));
    const task = join(changed, "evals/task.html");
    const before = await readFile(task, "utf8");
    await writeFile(task, before.replace("started = performance.now();", "started = performance.now() - 250;"));
    const { preparePilot: changedPilot } = await import(pathToFileURL(join(changed, "evals/pilot.mjs")));
    const changedRun = await build("changed-run", changedPilot);
    assert.equal(changedRun.materialsDigest, original.materialsDigest);
    assert.equal(changedRun.presentationDigest, original.presentationDigest);
    assert.notEqual(changedRun.packetDigest, original.packetDigest);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test("regression briefs preserve scheduled risk and the difference between review and approval", async () => {
  const candidates = await regressionCases();
  const overview = id => candidates.find(({ fixture }) => fixture.id === id).model.overview.text;
  assert.match(overview("weekly-progress"), /may miss next Wednesday/);
  assert.match(overview("label-explainer"), /绿色表示通过复核/);
});

test("pilot uses complete independent material and rejects invalid replacement before writing", async () => {
  const root = await mkdtemp(join(tmpdir(), "speak-human-independent-pilot-"));
  try {
    const candidates = await regressionCases();
    const materials = Object.fromEntries(candidates.map(({ fixture, model }) => [
      fixture.id, { model, summary: `Independent summary for ${fixture.id}` },
    ]));
    const bundle = join(root, "materials.json");
    const study = join(root, "study");
    await writeFile(bundle, JSON.stringify({ cases: materials }));
    await preparePilot(study, { materials: bundle });
    const manifest = JSON.parse(await readFile(join(study, "study.json"), "utf8"));
    const armB = manifest.assignments.find(row => row.condition === "B");
    const packet = join(study, "reader-packets", armB.group, `${String(armB.order).padStart(2, "0")}-${armB.caseId}`);
    assert.equal(await readFile(join(packet, "read.md"), "utf8"), `Independent summary for ${armB.caseId}\n`);
    assert.equal(manifest.materials, "provided");
    assert.match(manifest.materialsDigest, /^[a-f0-9]{64}$/);

    const invalidFolder = join(root, "invalid");
    materials[armB.caseId].model.anchors[0].quote = "This excerpt does not occur in the source.";
    await writeFile(bundle, JSON.stringify({ cases: materials }));
    await assert.rejects(preparePilot(invalidFolder, { materials: bundle }), /not found in declared source lines/);
    await assert.rejects(readFile(join(invalidFolder, "study.json")), { code: "ENOENT" });

    delete materials[armB.caseId];
    await writeFile(bundle, JSON.stringify({ cases: materials }));
    await assert.rejects(preparePilot(invalidFolder, { materials: bundle }), /missing independent case/);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test("archived independent study reproduces the material scores for all cases", async () => {
  const root = await mkdtemp(join(tmpdir(), "speak-human-reviewed-corpus-"));
  try {
    const observations = JSON.parse(await readFile(new URL("../evals/independent-observations.json", import.meta.url), "utf8"));
    await preparePilot(join(root, "run"), {
      materials: new URL("../evals/independent-materials.json", import.meta.url),
    });
    const manifest = JSON.parse(await readFile(join(root, "run", "study.json"), "utf8"));
    assert.equal(manifest.materialsDigest, observations.materialsDigest);
    assert.notEqual(manifest.presentationDigest, observations.presentationDigest);
    const { arms } = score(cases, observations);
    assert.deepEqual(Object.values(arms).map(arm => arm.casesSeen), [20, 20, 20]);
    assert.deepEqual(Object.values(arms).map(arm => arm.retained), [48, 48, 49]);
    assert.equal(arms.C.goldFacts, 49);
    assert.equal(arms.C.hallucinations, 0);
    assert.equal(arms.C.visualsCorrect, 14);
    assert.equal(arms.C.visualsTotal, 14);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
