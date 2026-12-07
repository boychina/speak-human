# Reader evaluation

[Fixtures](fixtures.json) defines 20 synthetic source documents across the five Reader types, with a reading task, gold answers and critical facts. Cases include repeated prose, a long document with a final exception, conflicting requirements, 12 pending decisions, a table, parallel steps, incomplete source, important constraints and cases where a figure adds no value.

## Prepare and reproduce

```sh
node evals/benchmark.mjs prepare /path/to/new-fixtures-dir
node evals/benchmark.mjs check-models /path/to/model-dir
node evals/benchmark.mjs score /path/to/observations.json
node evals/regression.mjs /path/to/new-regression-output
node evals/pilot.mjs /path/to/new-pilot-dir
```

The first command generates `original.md` and `questions.json` per case. Gold answers stay in the corpus. Run locally with synthetic or authorized inputs. For condition A, use the original. For B, give the same model the same source and task and ask for an ordinary concise summary without Reader instructions. For C, use the project Skill and share the rendered brief with its appendix. Store C models as `<caseId>.json` in the model directory. Keep the prompts, model/version and report formats consistent across runs. The structural check validates candidate models and reports each missing or failed case. The [requirements example](../examples/requirements/model.json) is a committed C regression fixture, authored alongside the reference.

The regression command renders all 20 hand-authored C fixtures, preserving the model, source, HTML, report Markdown and evidence Markdown. It is a reproducible rendering and validation check. The pilot command packages A original text, B ordinary summaries and C offline HTML into three counterbalanced groups of 20 tasks. It rotates order between groups. Give each reader one group from `reader-packets/`; keep `study.json`, `assignments.json`, and `artifact-lengths.json` with the organiser. The latter records authored text lengths in each arm. The default B summaries and C models were authored with access to the reference, and serve as regression and exploratory material. To use a separate generation pass, supply the archived independent bundle with `--materials evals/independent-materials.json`.

Use the same questions across conditions. Randomize conditions across readers, counterbalance by document type, and give each reader a source only once. Hide condition labels from graders where possible. Record human observations and artifact grading in separate files. Report counts, case coverage and uncertainty before comparing scores.

## Run the offline reader pilot

1. Generate a fresh pilot with `node evals/pilot.mjs /path/to/new-pilot-dir`. Keep the generated study manifest and use the same reference corpus and packet set throughout the run. Keep trials with different study IDs separate.
2. Give each reader an anonymous code and the folder for one assigned group. Their entry point is `index.html`. Ask them to follow its task order. The material appears first. The reader opens the questions when ready and can still consult the material while answering. Finishing freezes elapsed time and downloads a JSON reply. Keep only replies from completed tasks and record dropouts separately. The packets work locally in Chrome.
3. Put the returned JSON files in a local directory. Build a grading packet, then give only that packet to the grader. It contains questions, references and answers with opaque reply IDs. Reader aliases, group labels and timings stay with the organiser.

```sh
node evals/human.mjs coverage /path/to/pilot/study.json /path/to/replies
node evals/human.mjs collect /path/to/pilot/study.json /path/to/replies /path/to/grading.json
node evals/human.mjs score /path/to/pilot/study.json /path/to/replies /path/to/graded.json
```

Run `coverage` as replies arrive, even with an empty reply directory. It counts readers with replies, complete packets and cases with zero replies by group. A group can cover all its cases through several partial returns while having zero complete packets. The report also counts cases with replies from all three conditions. It contains the study and packet IDs and counts without reader codes, timings or answer text. If a different batch's reply is in the directory, the command identifies the file so the organiser can return it to the matching batch.

Before scoring, the grader replaces every `correctAnswers: null` with the IDs of fully correct answers or `[]`. Blank answers count toward the denominator. Collection and scoring count identical re-exports once and report `duplicateCopies`. Replies with different answers or elapsed times for the same reader and case require the organiser to resolve the conflict. The scorer checks study IDs and matches each distinct reply to its grade. Keep participant responses and grades outside Git.

The results include counts, time and accuracy per arm and case coverage. The manifest and results record `materialsDigest` for the authored summaries and models, `presentationDigest` for the rendered reading files, and `packetDigest` for the reading files, timed task pages, questions and group guides. Each new study gets its own ID, and identical packets share the same `packetDigest`. Earlier manifests still score with the fingerprints they contain.

New packets embed each assigned material inside its timed task. The answer file links to that task through the study ID, group and case. Under the `read-then-answer` timing protocol, `initialReadingSeconds` runs from material display to opening the questions, and `seconds` runs from material display to finishing the task. The reading material remains available during the second interval. `study.initialReadingByArm` reports the reply count and median before questions opened. For the same cases matched across all three arms, `study.matchedInitialReadingByArm` reports the median of case-level initial reading medians in seconds. Its values are null until at least one case has replies in all three arms. The 50% reduction target uses full task time, which includes any reading done after opening the questions. Keep earlier timing batches separate.

### Short packets

```sh
node evals/pilot.mjs /path/to/new-short-pilot --materials evals/independent-materials.json --short
```

Each participant gets one group folder containing three or four tasks in the same language. The 20-case corpus is divided into six sets. Each set has three group folders with the same cases and questions. The groups rotate both the case order and which case uses each material version. All 20 cases still appear once in each arm across the 18 folders.

Give the participant their group's `index.html`. It contains the whole packet and works on its own in Chrome. They enter their anonymous code once and download one JSON file after the last task. Between tasks, readers can save the completed tasks if they need to leave early. The organiser can put full packet files, partial packet files and individual task replies in the same collection folder for that study. Identical completed tasks in multiple exports are counted once.

Use `study.json` → `blocks` to find the three groups for each set and their language. Assign each participant one group and distribute readers evenly among the three groups in each set. Full corpus matching needs a reply to every task across all 18 groups. One complete return per group meets that coverage threshold. The number of readers and the uncertainty of the estimates still matter for interpreting the study. The same collection and scoring commands apply. The short and standard distributions have separate study IDs and packet fingerprints.

The `study` comparisons use only cases with responses from all three arms. Time compares the median of each case’s median task time, and accuracy averages case-level accuracy equally. Missing coverage yields no comparison, and small or uneven samples should be treated as exploratory.

With at least two matched cases, `study.caseSensitivity` reports both differences again after dropping each matched case in turn. Use the recalculations to see whether the direction or size of an estimated effect depends on an individual case. Read them alongside the participant counts and coverage. An empty list means fewer than two cases were matched.

`study.readerSensitivity` separately removes all answers from one reader at a time. The ranges summarize how much the two comparisons vary across these omissions while keeping the same set of matched cases. An omission that leaves any of those cases without a condition is counted in `omissionsLosingCoverage`. If every omission loses coverage, both ranges are null. These are descriptive sensitivity ranges. Interpret them with the sample size and assignment coverage.

## 问卷星短版试测

问卷使用权限评审和恢复演练两份合成材料。每位参与者只看一个版本，三版使用相同的九道单选题和一道选填题。可导入完整纯文本，或导入 `00-图片版导入.txt` 后为每份问卷插入对应两张图。使用已安装 Playwright 的环境和本地 Chrome 运行 `node evals/wjx/cards.mjs <新目录>` 可重建六张 PNG。前七题计分，总提交耗时用于探索性比较。[导入、发放及答案](wjx/组织者说明.txt)

后续发放可生成带编号的版本包。一个批次统一使用同一种格式。

```sh
node evals/wjx/study.mjs prepare /path/to/new-wjx-study --format image
node evals/wjx/study.mjs identify /path/to/new-wjx-study/study.json '第 10 题的完整导出列名'
```

`--format text` 生成全文导入文件。图片版生成每份问卷的导入文本及对应两张 PNG。每份问卷的第 10 题保留选填，在题干末尾加匿名问卷编号。发布时保存编号和问卷链接的对应关系。回收时按题干和选项文本导出，保留第 10 题列名，亦可用核对过的编号命名导出文件。组织者用该批次的 `study.json` 还原版本，保留材料指纹与发放说明。旧导出缺少编号时需通过原始发放记录确认版本。此短问卷用于探索性反馈。

直接分析按选项文本导出的 Excel 答卷时，用 Node.js 20.12 或更高版本安装问卷星工具的读取依赖。

```sh
npm ci --prefix evals/wjx --ignore-scripts
node evals/wjx/results.mjs --study /path/to/wjx-study/study.json /path/to/exports/*.xlsx
```

工具读取每份工作簿的第一个工作表，按第 10 题列名中的编号归组。同一组的重叠导出按原始序号核对，处于同一序号但答案或时长不同的记录会报错。缺少编号的导出各自汇总。省略 `--study` 时，每份文件单独汇总，不分配材料版本。

旧式「按文本」导出沿用原始文件名时，工具会检查同一问卷编号下的累计快照。只有题头完全相同且另一份文件包含这份快照的全部记录及额外记录时，才将较小快照列为 `supersededExports`。

输出包括前七题的正确率、平均得分、难度和中断分布、总提交时长中位数，以及连续完成且未填简答的用时中位数。输出为 JSON 汇总，不含 IP、地理位置或简答原文。

## Observation format

Human run:

```json
{
  "mode": "human",
  "observations": [
    {"caseId":"rollback-window","condition":"A","participant":"p1","seconds":74,"correctAnswers":["threshold","content"]}
  ]
}
```

Use anonymous reader IDs and task completion time from first seeing the document through submitting the answers. Grade each complete answer against the gold response. The runner rejects repeat exposure to the same case for one reader.

Artifact grading:

```json
{
  "mode": "artifact",
  "observations": [
    {
      "caseId":"retention-conflict","condition":"C","retainedFacts":["dispute"],
      "hallucinations":0,"totalUnits":1,"duplicateUnits":0,"visibleLength":38,
      "visualsCorrect":0,"visualsTotal":0,"matchedPending":["log-retention"],"extraPending":0
    }
  ]
}
```

The entries above illustrate the schema. For artifact grading, count retained critical facts in the explanation and applicable details using gold IDs. Record whether a fact appears only in an evidence quote, so the reader burden is visible during review. Count unsupported critical facts individually. Count main semantic units across prose, tables and figures, and count each unnecessary repetition once. Count only default authored content for visible length, using English words and Chinese non-whitespace characters. For visual accuracy, grade independently verifiable relations, conditions, values and units. Use zero denominator if absent. Separately record whether a visual was useful for the stated reader task, especially for cases tagged `visual: none`. Match pending decisions with the supplied IDs, including appendix decisions, and count spurious decisions.

The runner reports task time and accuracy for human observations. It reports retained facts, unsupported facts, semantic repetition, visible length, visual accuracy and pending decision precision/recall for artifact observations. Both output per-condition counts, case coverage and per-type breakdowns. Rates without observations or denominators are null. Node tests cover corpus preparation, structural validation and scoring arithmetic. Semantic judgments still come from a reviewer or Agent.

## Targets to validate

Compare C with A for 50% lower median task time and with B for higher understanding accuracy. Aim for at least 95% critical-fact retention, zero invented critical facts and at least 95% visual semantic accuracy. Results below these targets should be described with the measured sample size and uncertainty. The initial sample, fixtures and scoring checks do not establish a human outcome.

## 离线浏览器回归

```sh
npm install --no-save --no-package-lock --ignore-scripts playwright@1.62.1
npx --no-install playwright install chromium webkit
node evals/browser-check.mjs
```

检查 42 份报告，包括 20 份 v2 回归报告、试测包内 20 份独立生成的 C 组报告、一份 v1 CLI 报告和一份含长标签及柱状图的详细报告。浏览器直接打开本地文件，拦截外部 HTTP 请求，在 320px 和 1280px 下逐项核对默认正文内容及出现次数，复算速览和正文预算，并检查图解标签是否被裁切。还会校验引用唯一性、附录默认折叠、点击后定位、直接打开带锚点的链接和页面溢出。三个计时任务和一个短包另外覆盖独立材料的三组显示、Reader 内嵌引用跳转及答卷下载。GitHub Actions 的浏览器作业会安装两个引擎及系统依赖。本机已安装 Chrome 时，可用 `node evals/browser-check.mjs chrome` 跳过浏览器下载。浏览器工具只用于验证。[Playwright 浏览器安装说明](https://playwright.dev/docs/browsers)

安装 Pandoc 和 Playwright 后，运行 `node evals/markdown-check.mjs` 可另行验证 Markdown 导出。本机也可传入 `chrome`。检查将 41 组正文和附录转换为 GFM HTML，核对每条编号引用和唯一原文锚点，并针对容易生成同名锚点的图解标题执行两次实际点击，覆盖从正文和附录跳转到原文的位置。浏览器请求由本地检查脚本响应。GitHub Actions 的浏览器作业也运行此项检查。

## 首轮独立材料评阅

用 `node evals/benchmark.mjs score evals/pilot-observations.json` 复算。该档案对应材料提交 `5903b2e`。评阅者按匿名选项比较五类文档的五个样本和参考答案。可直接回答当前条目的引用证据计入保留。原文与其他选项的格式及内容差异仍可能暴露分组。普通摘要与 Reader 材料在同一开发会话制作，因此这是试测。

| 结果 | A 原文 | B 普通摘要 | C Reader |
| --- | ---: | ---: | ---: |
| 预设关键事实保留 | 16/16 | 11/16 | 16/16 |
| 明确待定事项保留 | 13/13 | 5/13 | 13/13 |
| 实质虚构 | 0 | 0 | 0 |
| 超出需要的默认语义重复 | 0/32 | 0/26 | 0/26 |
| 图解关系核验 | 无图 | 无图 | 1/1 |

评阅另发现两项未纳入预设参考题的条件，分别是周报的周三延期风险和看板绿色表示通过复核。已在 Reader 回归材料补齐，保留历史评分以便复查。该抽样仍待扩展，真实读者时间和理解准确率暂无观测。

## 20 例独立材料评阅

两位隔离的生成者各处理 10 份原文。每位生成者先完成普通摘要，再读取 Skill 生成 Reader 报告。两组使用相同原文和阅读任务，生成者看不到参考题或答案。另两位评分者按匿名选项独立评阅；原文与输出格式的差异仍有可能暴露分组。素材与评分均可复算。材料评阅对应渲染提交 `e6693b2`，渲染指纹见 `independent-observations.json`。同一批模型可在新版渲染器上生成新的试测包。

```sh
node evals/pilot.mjs /path/to/new-pilot-dir --materials evals/independent-materials.json
node evals/benchmark.mjs score evals/independent-observations.json
```

要复核评分对应的历史呈现，从仓库目录运行以下命令。历史清单只保存材料指纹，脚本按清单顺序读取 60 份阅读文件，复算呈现指纹并与评阅档案核对。

```sh
review=$(mktemp -d)
git archive e6693b2 | LC_ALL=C tar -x -C "$review"
(cd "$review" && node evals/pilot.mjs reviewed --materials evals/independent-materials.json)
node --input-type=module - "$review/reviewed" <<'NODE'
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = path => readFileSync(path, 'utf8');
const directory = process.argv[2];
const study = JSON.parse(read(join(directory, 'study.json')));
const review = JSON.parse(read('evals/independent-observations.json'));
const presentation = createHash('sha256');
for (const { group, order, caseId, condition } of study.assignments) {
  const task = `${String(order).padStart(2, '0')}-${caseId}`;
  const document = condition === 'C' ? 'read.html' : 'read.md';
  const content = read(join(directory, 'reader-packets', group, task, document));
  presentation.update(JSON.stringify([caseId, condition, content]));
}
assert.equal(study.assignments.length, 60);
assert.equal(study.materialsDigest, review.materialsDigest);
assert.equal(presentation.digest('hex'), review.presentationDigest);
console.log('Archived reading materials match the review');
NODE
```

| 材料指标 | A 原文 | B 普通摘要 | C Reader |
| --- | ---: | ---: | ---: |
| 预设关键事实保留 | 48/49 | 48/49 | 49/49 |
| 实质虚构或事实状态失真 | 0 | 1 | 0 |
| 默认正文的语义重复 | 501/586 | 2/85 | 0/77 |
| 待定事项保留 | 14/14 | 14/14 | 14/14 |
| 可核查图表事实或关系正确 | 8/8 | 8/8 | 14/14 |

原文的一项漏计是未直接给出转化率的计算结论。普通摘要的一项失真是把记录的续期决议写成已执行的续期。原文的重复计数中，499 次来自一份专门的长文压力样例。图表的准确分母只包括实际呈现的内容，不能判断是否有必要配图。Reader 仍有一张可省的颜色释义表。6 份 Reader 模型的文档类型与语料标签不同，主要集中在产品规则、技术运营和已有规则说明的交界处。

这批独立材料的默认正文长度中位数，中文 A/B/C 分别为 67/67/66 字，英文为 35/33/36 词。固定界面文字不在长度统计中，短文输出的界面开销仍值得验证。以上为材料评阅，真实读者耗时和理解准确率待采集。

### 简版追踪

简版将来源完整、复核已完成且只含速览与要点的 v2 简报直接排成标题、正文、原文依据。20 份评阅材料中有 11 份适用。重渲染前后，这 20 份正文预算和证据附录均一致。320px 离线 Chrome 中，英语短说明的可见文字从 45 词降到 32 词，含标题、引用号码和界面标签。原文依据入口从页面顶端 448px 移到 324px。该测量记录界面变化，真实阅读时间仍待采集。
