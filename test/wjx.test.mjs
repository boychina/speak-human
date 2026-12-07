import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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
