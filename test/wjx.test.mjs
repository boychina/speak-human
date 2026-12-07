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
