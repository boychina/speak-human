import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readingBudget, renderEvidence, renderHtml, renderMarkdown, validate } from "../scripts/core.mjs";

const source = readFileSync(new URL("../examples/before.md", import.meta.url), "utf8");
const example = readFileSync(new URL("../examples/model.json", import.meta.url), "utf8");
const makeModel = () => JSON.parse(example);

test("budget counts visible document metadata, warnings and each bar unit", () => {
  const m = makeModel();
  m.diagrams = [];
  const baseline = readingBudget(m).main;
  m.title += "甲";
  m.source.name += "乙";
  m.source.coverage = "partial";
  m.source.note = "缺一页";
  m.audit = { status: "needs-review", notes: ["待补齐", "折叠记录"] };
  assert.equal(readingBudget(m).main, baseline + 8);
  m.diagrams = [{
    type: "bars", title: "数量", unit: "万", refs: ["scope"],
    items: [{ label: "甲", value: 1, refs: ["scope"] }, { label: "乙", value: 2, refs: ["scope"] }],
  }];
  assert.equal(readingBudget(m).main, baseline + 16);
});

test("v1 detailed reports count only the metadata they display", () => {
  const m = makeModel();
  m.mode = "detailed";
  const original = readingBudget(m);
  m.modeReason = "这段文字只在新版报告中使用";
  const template = readFileSync(new URL("../templates/report.html", import.meta.url), "utf8");
  assert.doesNotMatch(renderHtml(m, template), /这段文字只在新版报告中使用/u);
  assert.doesNotMatch(renderMarkdown(m), /这段文字只在新版报告中使用/u);
  assert.deepEqual(readingBudget(m), original);
});

test("exact repetition identifies prose and figure paths without merging different numbers", () => {
  const m = makeModel();
  m.diagrams[0].nodes[0].label = "生产不受影响！";
  m.keyPoints[0].text = "生产不受影响。";
  assert.ok(validate(m, source).some(e => e.includes("diagrams[0].nodes[0].label") && e.includes("keyPoints[0].text")));
  m.keyPoints[0].text = "费用 1.0 元";
  m.keyPoints[1].text = "费用 10 元";
  assert.ok(!validate(m, source).some(e => e.includes("repeats")));
});

test("a repeated conclusion and a comparison cell trigger rejection", () => {
  const m = makeModel();
  m.diagrams = [{
    type: "comparison", title: "范围", refs: ["scope"], columns: ["对象", "覆盖"],
    rows: [{ cells: ["测试", m.keyPoints[0].text], refs: ["scope"] }],
  }];
  assert.ok(validate(m, source).some(e => e.includes("diagrams[0].rows[0].cells[1]") && e.includes("repeats")));
  m.diagrams[0].rows.push({ cells: ["生产", m.diagrams[0].rows[0].cells[1]], refs: ["prod"] });
  m.keyPoints[0].text = "数据见表";
  assert.ok(!validate(m, source).some(e => e.includes("repeats")), "reused data cells within one table are allowed");
});

test("rendered diagram labels preserve whole words and are counted as single fields", () => {
  const m = makeModel();
  m.language = "en";
  const label = "Retention threshold";
  m.diagrams[0].nodes[0].label = label;
  const template = readFileSync(new URL("../templates/report.html", import.meta.url), "utf8");
  assert.deepEqual(validate(m, source), []);
  const html = renderHtml(m, template);
  assert.match(html, /<foreignObject[^>]*><div class="diagram-node-label" data-reader-text>Retention threshold<\/div><\/foreignObject>/u);
  assert.match(html, /<h1 data-reader-text>/u);
  assert.match(html, /<section class="level" data-reader-quick>/u);
  assert.match(renderEvidence(m), /Retention threshold/u);
});

function makeV2() {
  const m = makeModel();
  m.version = 2;
  m.documentType = "technical-design";
  for (const [index, claim] of [m.overview, ...m.keyPoints, ...m.actions, ...m.details, ...m.risks].entries()) {
    Object.assign(claim, { id: `claim-${index}`, priority: "P1", status: "fact" });
  }
  m.risks[0].status = "proposal";
  for (const [index, question] of m.questions.entries()) {
    Object.assign(question, { id: `question-${index}`, priority: "P1", status: "gap" });
  }
  Object.assign(m.diagrams[0], { id: "account-flow", priority: "P1", status: "fact" });
  m.conflicts = [];
  m.audit.semantic = {
    checks: { fidelity: "pass", redundancy: "pass", coverage: "pass", visuals: "pass", decisions: "not-applicable" },
    findings: [],
  };
  return m;
}

test("v2 validates identity, status, priority and shared document types", () => {
  const m = makeV2();
  assert.deepEqual(validate(m, source), []);
  m.overview.id = m.keyPoints[0].id;
  m.overview.status = "inferred";
  m.overview.priority = "P3";
  m.documentType = "unrecognized";
  const errors = validate(m, source);
  for (const field of ["documentType", "keyPoints[0].id", "overview.kind", "overview.priority"]) {
    assert.ok(errors.some(e => e.startsWith(field + ":")), errors);
  }
});

test("v2 keeps a contested decision unresolved with evidence from both passages", () => {
  const m = makeV2();
  m.documentType = "requirements";
  m.decisions = [{
    id: "account-model", importance: "P0", status: "conflicting", topic: "rule",
    text: "确定账号模型", owner: "产品", proposal: "沿用个人账号",
    priority: "blocking", refs: ["personal", "service"],
  }];
  m.audit.semantic.checks.decisions = "pass";
  m.conflicts = [{ items: ["account-model"], refs: ["personal", "service"] }];
  assert.deepEqual(validate(m, source), []);
  m.decisions[0].status = "fact";
  assert.ok(validate(m, source).some(e => e.startsWith("decisions[0].status:")));
  m.decisions[0].status = "conflicting";
  m.conflicts[0].refs = ["service", "service"];
  assert.ok(validate(m, source).some(e => e.startsWith("conflicts[0].refs:")));
});

test("v2 rejects unexplained detailed mode and failed semantic review with repair directions", () => {
  const m = makeV2();
  m.mode = "detailed";
  m.audit.semantic.checks.redundancy = "fail";
  m.audit.semantic.findings.push({
    check: "redundancy", path: "diagrams[0].title", reason: "标题复述速览", repair: "保留图的关系，删除重复标题内容",
  });
  const errors = validate(m, source);
  assert.ok(errors.some(e => e.startsWith("modeReason:")));
  assert.ok(errors.some(e => e.startsWith("diagrams[0].title:") && e.includes("删除重复")));
  m.modeReason = "用户要求保留迁移细节";
  m.audit.semantic.checks.redundancy = "unresolved";
  m.audit.status = "needs-review";
  m.audit.notes = ["仍需核对图中表达"];
  assert.deepEqual(validate(m, source), []);
});

test("v2 rejects malformed semantic model objects without throwing", () => {
  const m = makeV2();
  Object.assign(m, { keyPoints: [null, { refs: [{ toString: null }] }], conflicts: [null] });
  m.audit.semantic.findings = [null, { check: { toString: null } }];
  assert.ok(validate(m, source).length > 0);
});

test("v2 output labels proposals, plans and conflicts and links both source positions", () => {
  const m = makeV2();
  m.mode = "detailed";
  m.modeReason = "用户要求保留具体窗口";
  m.overview.status = "plan";
  m.keyPoints[0].status = "proposal";
  m.decisions = [{
    id: "account-model", importance: "P0", status: "conflicting",
    text: "账号模型", priority: "blocking", proposal: "保留现状", owner: "产品", refs: ["personal"],
  }];
  m.conflicts = [{ items: ["account-model"], refs: ["personal", "service"] }];
  m.audit.semantic.checks.decisions = "pass";
  assert.deepEqual(validate(m, source), []);
  const template = readFileSync(new URL("../templates/report.html", import.meta.url), "utf8");
  const html = renderHtml(m, template);
  const markdown = renderMarkdown(m);
  for (const output of [html, markdown]) {
    assert.match(output, /用户要求保留具体窗口/);
    assert.match(output, /待确认 · 原文有冲突[^\n]*账号模型[^\n]*#src-personal[^\n]*#src-service/);
  }
  assert.match(html, /<span class="tag tag-plan">计划<\/span>/);
  assert.match(html, /<span class="tag tag-proposal">建议<\/span>/);
  assert.match(html, /<div class="decision-fields"><span><b>原文建议（未定）<\/b>：<span data-reader-text>保留现状<\/span><\/span> <span><b>拍板人<\/b>：<span data-reader-text>产品<\/span><\/span><\/div>/);
  assert.match(markdown, /\*\*原文建议（未定）\*\*：保留现状 · \*\*拍板人\*\*：产品/);

  m.language = "en";
  assert.match(renderHtml(m, template), /Pending · Source conflict/);
  assert.match(renderMarkdown(m), /\*\*Decision owner\*\*: 产品/);
});

test("CLI check mode reports structured budget and errors without writing files", async () => {
  const dir = await mkdtemp(join(tmpdir(), "speak-human-check-"));
  try {
    const args = ["scripts/render.mjs", join(dir, "model.json"), "--source", "examples/before.md", "--check"];
    const m = makeV2();
    await writeFile(args[1], JSON.stringify(m));
    const success = spawnSync(process.execPath, args, { encoding: "utf8" });
    assert.equal(success.status, 0, success.stderr);
    assert.equal(JSON.parse(success.stdout).structuralValidation, "passed");
    m.overview.text = "字".repeat(151);
    await writeFile(args[1], JSON.stringify(m));
    const failure = spawnSync(process.execPath, args, { encoding: "utf8" });
    assert.equal(failure.status, 1, failure.stderr);
    const result = JSON.parse(failure.stdout);
    assert.equal(result.structuralValidation, "passed");
    assert.equal(result.qualityValidation, "failed");
    assert.ok(result.diagnostics.some(d => d.stage === "budget" && d.path === "overview.text"));
    const reviewed = makeV2();
    reviewed.audit.semantic.checks.redundancy = "fail";
    reviewed.audit.semantic.findings.push({ check: "redundancy", path: "overview", reason: "There is a paraphrase", repair: "Remove the repeated clause" });
    await writeFile(args[1], JSON.stringify(reviewed));
    const blocked = spawnSync(process.execPath, args, { encoding: "utf8" });
    assert.equal(blocked.status, 1);
    assert.deepEqual(JSON.parse(blocked.stdout).diagnostics.map(d => [d.stage, d.path]), [["semantic", "overview"]]);
    await writeFile(args[1], "{");
    const malformed = spawnSync(process.execPath, args, { encoding: "utf8" });
    assert.equal(malformed.status, 1);
    assert.deepEqual(JSON.parse(malformed.stdout).diagnostics, [{ stage: "structure", path: "model", message: "expected valid JSON" }]);
    assert.deepEqual(await readdir(dir), ["model.json"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("v2 partial reports lead with the answer and render one coverage warning", () => {
  const m = makeV2();
  m.source.coverage = "partial";
  m.source.note = "第 2 页缺失，登记结果待核对。";
  m.audit.status = "needs-review";
  m.audit.notes = ["由于第 2 页缺失，登记结果仍待核对。"];
  m.audit.semantic.checks.coverage = "unresolved";
  m.audit.semantic.findings.push({ check: "coverage", path: "source.coverage", reason: "第二页未获得", repair: "取得后核对登记结果" });
  assert.deepEqual(validate(m, source), []);
  const template = readFileSync(new URL("../templates/report.html", import.meta.url), "utf8");
  const html = renderHtml(m, template);
  const markdown = renderMarkdown(m);
  assert.match(html, /<aside class="warning"[^>]*>[^]*?第 2 页缺失，登记结果待核对。[^]*?<\/aside>/u);
  const warning = html.match(/<aside class="warning"[^>]*>([^]*?)<\/aside>/u)[1];
  assert.doesNotMatch(warning, /由于第 2 页/);
  assert.ok(html.indexOf(m.overview.text) < html.indexOf("<aside"));
  assert.ok(markdown.indexOf(m.overview.text) < markdown.indexOf(m.source.note));
  assert.doesNotMatch(markdown, /由于第 2 页/);
  assert.doesNotMatch(html, /30 秒速览|3 分钟看懂/);
  const full = readingBudget(m).main;
  m.audit.notes[0] += "附录讨论可以展开查看。";
  assert.equal(readingBudget(m).main, full);
});

test("partial coverage keeps an independent review concern visible in both reports", () => {
  const m = makeV2();
  const reason = "现有原文没有登记链接，需要向权限平台确认入口。";
  m.source.coverage = "partial";
  m.source.note = "缺少迁移附表。";
  m.audit.status = "needs-review";
  m.audit.notes = ["缺少迁移附表，补齐后核对。", reason];
  m.audit.semantic.checks.coverage = "unresolved";
  m.audit.semantic.findings = [{ check: "coverage", path: "sourceText", reason: "附表未提供", repair: "核对附表" }];
  const baseline = readingBudget(m);
  m.audit.semantic.checks.fidelity = "unresolved";
  m.audit.semantic.findings.push({ check: "fidelity", path: "actions[1]", reason, repair: "核对可用入口" });
  assert.deepEqual(validate(m, source), []);

  const template = readFileSync(new URL("../templates/report.html", import.meta.url), "utf8");
  const warning = renderHtml(m, template).match(/<aside class="warning">([^]*?)<\/aside>/u)[1];
  for (const output of [warning, renderMarkdown(m)]) {
    assert.ok(output.includes(m.source.note));
    assert.ok(output.includes(reason));
    assert.doesNotMatch(output, /缺少迁移附表，补齐后核对/);
  }
  const reading = readingBudget(m);
  assert.equal(reading.quick, baseline.quick);
  assert.equal(reading.main, baseline.main + Array.from(reason).length);
});

test("CLI rejects oversized, undecodable and non-file inputs before rendering", async () => {
  const dir = await mkdtemp(join(tmpdir(), "speak-human-inputs-"));
  try {
    const file = join(dir, "input.txt");
    const modelPath = "examples/model.json";
    const sourcePath = "examples/before.md";
    const check = (model, source, field, message) => {
      const result = spawnSync(process.execPath, ["scripts/render.mjs", model, "--source", source, "--check"], {
        encoding: "utf8", timeout: 3000,
      });
      assert.equal(result.status, 1, result.stderr);
      const diagnostic = JSON.parse(result.stdout).diagnostics[0];
      assert.equal(diagnostic.path, field);
      assert.match(diagnostic.message, message);
    };

    await writeFile(file, Buffer.from([0xf0, 0x80]));
    check(modelPath, file, "sourceText", /UTF-8/);
    check(file, sourcePath, "model", /UTF-8/);
    check(modelPath, dir, "sourceText", /regular file/);
    await truncate(file, 4 * 1024 ** 2 + 1);
    check(file, sourcePath, "model", /4 MiB/);
    await truncate(file, 32 * 1024 ** 2 + 1);
    check(modelPath, file, "sourceText", /32 MiB/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("v2 short reports keep all authored content and link directly to the evidence", () => {
  const m = makeV2();
  m.actions = [];
  m.risks = [];
  m.questions = [];
  m.diagrams = [];
  m.details = [];
  m.decisions = [];
  m.audit.notes = [];
  m.audit.semantic.checks.visuals = "not-applicable";
  m.audit.semantic.checks.decisions = "not-applicable";
  assert.deepEqual(validate(m, source), []);
  const template = readFileSync(new URL("../templates/report.html", import.meta.url), "utf8");
  const budget = readingBudget(m);
  const html = renderHtml(m, template);
  const md = renderMarkdown(m);
  assert.ok(html.includes(m.source.name));
  assert.match(md, /原文: before\\\.md/);
  for (const output of [html, md]) {
    assert.ok(output.includes(m.title));
    assert.ok(output.includes(m.overview.text));
    assert.match(output, /未登记的服务账号调用返回 401/);
    assert.doesNotMatch(output, /速览|关键结论|按需深入|如有冲突，以原文为准/);
  }
  assert.match(html, /<details><summary>原文依据/);
  assert.match(html, /href="#src-[a-z-]+"/);
  assert.match(md, /\[原文依据\]\(evidence\.md\)/);
  assert.match(md, /evidence\.md#src-[a-z-]+/);
  assert.deepEqual(readingBudget(m), budget);

  m.mode = "detailed";
  m.modeReason = "读者明确要求完整解释。";
  assert.match(renderHtml(m, template), /按需深入/);
  assert.match(renderMarkdown(m), /## 速览/);
});

test("Markdown preserves authored text and evidence after source-like indentation and markers", () => {
  const m = JSON.parse(readFileSync(new URL("../examples/requirements/model.json", import.meta.url), "utf8"));
  const requirements = readFileSync(new URL("../examples/requirements/before.md", import.meta.url), "utf8");
  m.mode = "detailed";
  m.modeReason = "- - -";
  const [goal, decision] = m.overview.text.split("，");
  m.overview.text = `    ${goal}，\r${decision}`;
  const decisionText = m.decisions[0].text;
  m.decisions[0].text = ` ${decisionText} `;
  assert.deepEqual(validate(m, requirements), []);

  const markdown = renderMarkdown(m);
  assert.ok(markdown.includes("\n\\- - -\n"));
  assert.ok(markdown.includes(`\n${goal}， ${decision} [1](evidence.md#src-purpose)`));
  assert.ok(markdown.includes(`**${decisionText}**`));
});

test("bars keep readable values, per-item evidence and finite proportional marks", () => {
  const m = makeV2();
  const template = readFileSync(new URL("../templates/report.html", import.meta.url), "utf8");
  const label = "这是一条较长的图表分类说明，应该可以完整显示并直接展开对应原文";
  const unit = "完成本次测试流程的有效记录";
  const original = source.trimEnd().split("\n");
  const [first, second] = [`${label} ${Number.MAX_VALUE}`, `另一组记录 ${Number.MAX_VALUE / 2}`]
    .map((quote, i) => ({
      id: `scale-row-${i}`, location: `Scale sample row ${i + 1}`,
      startLine: original.length + i + 1, endLine: original.length + i + 1, quote,
    }));
  m.anchors.push(first, second);
  const chart = {
    id: "test-values", type: "bars", title: "测试分布", priority: "P1", status: "fact",
    refs: [first.id, second.id], unit,
    items: [
      { label, value: Number.MAX_VALUE, refs: [first.id] },
      { label: "另一组记录", value: Number.MAX_VALUE / 2, refs: [second.id] },
    ],
  };
  m.diagrams = [chart];
  assert.deepEqual(validate(m, [...original, first.quote, second.quote].join("\n")), []);
  const widths = html => [...html.matchAll(/<rect width="([^"]+)"/gu)].map(match => Number(match[1]));
  const html = renderHtml(m, template);
  assert.deepEqual(widths(html), [100, 50]);
  assert.match(html, /class="bar-chart"/u);
  assert.match(html, /<svg[^>]*aria-hidden="true"/u);
  assert.match(html, new RegExp(`<span data-reader-text>${label}</span><span class="bar-value">[^]*?<span data-reader-text>${unit}</span> [^]*?href="#src-${first.id}"`, "u"));
  assert.doesNotMatch(html, /width="Infinity"|<text[^>]*>/u);
  assert.match(renderMarkdown(m), new RegExp(`evidence\\.md#src-${second.id}`, "u"));
  const appendix = renderEvidence(m);
  assert.ok(appendix.includes(`| 图解 | ${unit} | 依据 |`));
  assert.ok(appendix.includes(`| ${label} | ${Number.MAX_VALUE} | [`));
  assert.match(appendix, new RegExp(`\\]\\(#src-${first.id}\\) \\|`, "u"));

  chart.items[0].value = Number.MIN_VALUE;
  chart.items[1].value = Number.MIN_VALUE * 2;
  assert.deepEqual(widths(renderHtml(m, template)), [50, 100]);
  chart.items[0].value = 0;
  chart.items[1].value = 0;
  assert.deepEqual(widths(renderHtml(m, template)), [0, 0]);
});

test("crossing arrows with the same label centre retain readable, traceable conditions", () => {
  const m = makeV2();
  m.diagrams = [{
    id: "migration-paths", type: "relationship", title: "迁移登记分流", priority: "P1", status: "fact",
    refs: ["personal", "service"],
    nodes: [
      { id: "person", label: "个人账号", row: 0, col: 0, refs: ["personal"] },
      { id: "service", label: "服务账号", row: 0, col: 1, refs: ["service"] },
      { id: "manual", label: "人工登记", row: 1, col: 0, refs: ["service"] },
      { id: "automatic", label: "自动迁移", row: 1, col: 1, refs: ["personal"] },
    ],
    edges: [
      { from: "person", to: "automatic", label: "用户无需额外操作", refs: ["personal"] },
      { from: "service", to: "manual", label: "由服务负责人办理", refs: ["service"] },
    ],
  }];
  assert.deepEqual(validate(m, source), []);
  const template = readFileSync(new URL("../templates/report.html", import.meta.url), "utf8");
  const html = renderHtml(m, template);
  const svg = html.match(/<svg[^]*?<\/svg>/u)[0];
  assert.doesNotMatch(svg, /用户无需额外操作|由服务负责人办理/u);
  const markers = [...svg.matchAll(/<circle cx="([^"]+)" cy="([^"]+)"/gu)];
  assert.equal(markers.length, 2);
  assert.ok(Math.hypot(markers[0][1] - markers[1][1], markers[0][2] - markers[1][2]) > 18);
  assert.match(html, /<ol class="edge-labels"><li><span data-reader-text>用户无需额外操作<\/span> [^]*?#src-personal[^]*?<\/li><li><span data-reader-text>由服务负责人办理<\/span> [^]*?#src-service/u);
  assert.match(renderMarkdown(m), /用户无需额外操作[^]*由服务负责人办理/u);

  const [, , manual, automatic] = m.diagrams[0].nodes;
  manual.col = 1;
  automatic.col = 2;
  assert.deepEqual(validate(m, source), []);
  const wide = renderHtml(m, template);
  const wideMarkers = [...wide.matchAll(/<circle cx="([^"]+)" cy="([^"]+)"/gu)].map(match => match.slice(1).map(Number));
  const boxes = [...wide.matchAll(/<rect x="([^"]+)" y="([^"]+)" width="208" height="54"/gu)].map(match => match.slice(1).map(Number));
  assert.equal(wideMarkers.length, 2);
  for (const [x, y] of wideMarkers) {
    for (const [left, top] of boxes) {
      assert.ok(Math.hypot(Math.max(left - x, 0, x - left - 208), Math.max(top - y, 0, y - top - 54)) >= 10);
    }
  }
});

test("edge labels that would cover a node move to a numbered condition with its own evidence", () => {
  const m = makeV2();
  const condition = "由服务负责人办理";
  m.diagrams = [{
    id: "migration-steps", type: "flow", title: "服务账号登记", priority: "P1", status: "fact",
    refs: ["service"],
    nodes: [
      { id: "service", label: "服务账号", row: 0, col: 0, refs: ["service"] },
      { id: "register", label: "人工登记", row: 0, col: 1, refs: ["service"] },
    ],
    edges: [{ from: "service", to: "register", label: condition, refs: ["service"] }],
  }];
  const template = readFileSync(new URL("../templates/report.html", import.meta.url), "utf8");
  assert.deepEqual(validate(m, source), []);
  const html = renderHtml(m, template);
  const svg = html.match(/<svg[^]*?<\/svg>/u)[0];
  assert.doesNotMatch(svg, /由服务负责人办理/u);
  assert.match(svg, /<path d="M229 62 L251 62"[^>]*marker-end="url\(#arrow-0\)"\/>/u);
  assert.match(svg, /<circle cx="240" cy="48"[^>]*\/>.*>1<\/text>/u);
  assert.match(html, /<ol class="edge-labels"><li><span data-reader-text>由服务负责人办理<\/span> [^]*?#src-service[^]*?<\/li><\/ol>/u);
  assert.match(renderMarkdown(m), /由服务负责人办理/u);
  assert.match(renderEvidence(m), /由服务负责人办理/u);

  Object.assign(m.diagrams[0].nodes[1], { row: 1, col: 0 });
  assert.deepEqual(validate(m, source), []);
  const vertical = renderHtml(m, template);
  assert.match(vertical.match(/<svg[^]*?<\/svg>/u)[0], /由服务负责人办理/u);
  assert.doesNotMatch(vertical, /class="edge-labels"/u);
});
