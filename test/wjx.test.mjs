import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const read = filename => readFile(new URL(`../evals/wjx/${filename}.txt`, import.meta.url), "utf8");
const blocks = text => text.trim().split("\n\n");
const questionStart = /^\d+\. /u;

test("Wenjuanxing options stay distinct from question numbers in every import", async () => {
  const variants = ["00-图片版导入", "01-原文版", "02-普通摘要版", "03-Reader版"];
  const shared = blocks(await read("备用-仅题目"));
  assert.equal(shared.length, 10);
  for (const [index, block] of shared.entries()) {
    const [heading, ...options] = block.split("\n");
    assert.ok(heading.startsWith(`${index + 1}. `));
    assert.equal(options.length, [4, 4, 4, 4, 4, 4, 4, 5, 3, 0][index]);
    for (const option of options) assert.doesNotMatch(option, /^\p{N}/u);
  }
  assert.deepEqual(shared[4].split("\n").slice(1, 3), ["共 6 套", "共 3 套"]);
  assert.match(shared[9], /\[填空题\]$/u);
  assert.match(await read("组织者说明"), /^5\. 共 3 套$/mu);
  for (const variant of variants) {
    const importBlocks = blocks(await read(variant));
    assert.deepEqual(importBlocks.filter(block => questionStart.test(block)), shared, variant);
    const first = importBlocks.findIndex(block => block.startsWith("材料一｜"));
    const second = importBlocks.findIndex(block => block.startsWith("材料二｜"));
    assert.ok(first >= 0 && first < importBlocks.indexOf(shared[0]));
    assert.ok(second > importBlocks.indexOf(shared[3]) && second < importBlocks.indexOf(shared[4]));
  }
});

test("versioned Wenjuanxing imports carry an opaque batch code through the existing optional question", async () => {
  const { prepareStudy, identifyForm } = await import("../evals/wjx/study.mjs");
  const root = await mkdtemp(join(tmpdir(), "speak-human-wjx-"));
  try {
    const folder = join(root, "study");
    await prepareStudy(folder, { format: "text" });
    const study = JSON.parse(await readFile(join(folder, "study.json"), "utf8"));
    const repeat = await prepareStudy(join(root, "repeat"), { format: "text" });
    assert.notEqual(study.studyId, repeat.studyId);
    assert.equal(study.materialsDigest, repeat.materialsDigest);
    assert.equal(new Set(study.forms.map(form => form.code)).size, 3);
    const variants = ["01-原文版", "02-普通摘要版", "03-Reader版"];
    for (const [index, form] of study.forms.entries()) {
      const text = await readFile(join(folder, form.importFile), "utf8");
      assert.match(form.code, /^SH-[0-9A-F]{12}$/u);
      assert.equal(form.condition, ["A", "B", "C"][index]);
      assert.deepEqual(form.cards, []);
      const marker = `（问卷编号 ${form.code}）`;
      const original = await read(variants[index]);
      assert.equal(text.replace(marker, ""), original);
      const question = blocks(text).find(block => block.startsWith("10. "));
      assert.ok(question.endsWith(marker + "[填空题]"));
      const alternateExport = question.replace("10. ", "10、").replace("[填空题]", "[FILLBLANK]");
      assert.equal(identifyForm(study, alternateExport).condition, form.condition);
      assert.throws(() => identifyForm(repeat, alternateExport), /does not belong/u);
      assert.notEqual(form.importDigest, repeat.forms[index].importDigest);
    }
    assert.throws(() => identifyForm(study, "10. 哪一点最容易看错或最难找？"), /exactly one/u);
    assert.throws(() => identifyForm(study, `${study.forms[0].code} ${study.forms[1].code}`), /exactly one/u);
    assert.throws(() => identifyForm({ assignments: [] }, study.forms[0].code), /Wenjuanxing batch/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("survey exports are grouped by the workbook header and overlapping copies count once", async () => {
  const { summarizeExports } = await import("../evals/wjx/results.mjs");
  const code = "SH-112233445566";
  const study = { studyId: "synthetic", format: "text", forms: [{ code, condition: "A" }] };
  const titles = blocks(await read("备用-仅题目")).map(block => block.split("\n")[0].replace(/^\d+\. /u, ""));
  const headers = (marker, timing, suffix = "") => ["序号", timing, "IP地址", ...titles.map((title, i) =>
    `${i + 1}、${title.replace("[填空题]", i === 9 && marker ? `（问卷编号 ${marker}）` : "")}${suffix}`)];
  const replies = [
    [1, "90秒", "ignored-metadata", "仅内部项目，且不开放匿名访问", "撤回后立即生效", "不能，账号模型仍待产品拍板",
      "安全负责人", "共3套", "新增存储容量获批", "有人提出，会议尚未确认", "比较容易", "没有，基本连续完成", ""],
    [2, "120.50", "ignored-metadata", ...Array(7).fill("不确定"), "一般", "有，中途离开或暂停过", "ignored free text"],
  ];
  const result = summarizeExports([
    [headers(code, "所用时间"), replies[0]],
    [headers(code, "时长（秒）", "[RADIO]"), ...replies],
    [headers("", "所用时间"), replies[0]],
  ], study);
  assert.equal(result.duplicateCopies, 1);
  assert.equal(result.forms[0].responses, 2);
  assert.equal(result.forms[0].meanScoreOutOf7, 3.5);
  assert.deepEqual(result.forms[0].submissionSeconds, { responses: 2, median: 105.25 });
  assert.deepEqual(result.forms[0].uninterruptedWithoutCommentSeconds, { responses: 1, median: 90 });
  assert.equal(result.forms[0].commentsProvided, 1);
  assert.equal(result.forms[0].questions[4].correct, 1);
  assert.equal(result.unassigned[0].responses, 1);
  assert.doesNotMatch(JSON.stringify(result), /ignored/u);

  const changed = [...replies[0]];
  changed[3] = "不确定";
  assert.throws(() => summarizeExports([
    [headers(code, "所用时间"), replies[0]], [headers(code, "所用时间"), changed],
  ], study), /conflicting copies/u);
  assert.throws(() => summarizeExports([[headers("SH-FFEEDDCCBBAA", "所用时间"), replies[0]]], study), /does not belong/u);
  const ordinal = [...replies[0]];
  ordinal[3] = 2;
  assert.throws(() => summarizeExports([[headers(code, "所用时间"), ordinal]], study), /question 1.*option text/u);

  const earlier = [headers("", "所用时间"), replies[0]];
  const later = [headers("", "所用时间"), ...replies];
  const filenames = ["123_按文本_问卷_1.xlsx", "123_按文本_问卷_2.xlsx", "456_按文本_问卷_1.xlsx"];
  const snapshots = summarizeExports([earlier, later, earlier], undefined, { filenames });
  assert.deepEqual(snapshots.supersededExports, [1]);
  assert.deepEqual(snapshots.unassigned.map(item => [item.export, item.responses]), [[2, 2], [3, 1]]);
  const different = summarizeExports([earlier, [later[0], changed, replies[1]]], undefined, { filenames });
  assert.equal(different.unassigned.length, 2);
});
