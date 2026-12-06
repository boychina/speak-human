import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { renderHtml, validate } from "../scripts/core.mjs";
import { countReadingUnits, readingBudget } from "../scripts/reading-budget.mjs";
import { corpusDigest } from "./benchmark.mjs";
import { regressionCases } from "./regression.mjs";
import { readerGuide, renderReadingTask } from "./reading-task.mjs";

const conditions = ["A", "B", "C"];

// The synthetic source corpus uses plain text, headings and pipe-delimited tables.
function authoredSourceText(source) {
  return source.split("\n").filter(line => !/^\s*\|[| :\s-]+$/u.test(line))
    .map(line => line.replace(/^#{1,6}\s+/u, "").replace(/\s*\|\s*/gu, " ")).join("\n");
}

export async function preparePilot(directory) {
  const [cases, baselinesRaw, template, taskTemplate] = await Promise.all([
    regressionCases(),
    readFile(new URL("./pilot-summaries.json", import.meta.url), "utf8"),
    readFile(new URL("../templates/report.html", import.meta.url), "utf8"),
    readFile(new URL("./task.html", import.meta.url), "utf8"),
  ]);
  const summaries = JSON.parse(baselinesRaw);
  for (const { fixture, model, source } of cases) {
    if (!summaries[fixture.id]?.trim()) throw Error(fixture.id + ": missing ordinary summary");
    const errors = validate(model, source);
    if (errors.length) throw Error(fixture.id + ": " + errors.join("\n"));
  }

  await mkdir(directory);
  const groups = join(directory, "reader-packets");
  await mkdir(groups);
  const assignments = [];
  const studyId = randomUUID();
  const variantCounts = new Map();
  const firstConditions = new Map();
  const startConditions = cases.map(({ fixture }) => {
    if (!firstConditions.has(fixture.type)) firstConditions.set(fixture.type, firstConditions.size % conditions.length);
    const index = variantCounts.get(fixture.type) ?? 0;
    variantCounts.set(fixture.type, index + 1);
    return (firstConditions.get(fixture.type) + index) % conditions.length;
  });

  for (let groupIndex = 0; groupIndex < conditions.length; groupIndex++) {
    const group = "group-" + (groupIndex + 1);
    const path = join(groups, group);
    await mkdir(path);
    const rotation = Math.floor(cases.length * groupIndex / conditions.length);
    for (let order = 0; order < cases.length; order++) {
      const index = (rotation + order) % cases.length;
      const { fixture, model, source } = cases[index];
      const condition = conditions[(startConditions[index] + groupIndex) % conditions.length];
      const trial = `${String(order + 1).padStart(2, "0")}-${fixture.id}`;
      const packet = join(path, trial);
      const questions = fixture.gold.map(({ id, question }) => ({ id, question }));
      await mkdir(packet);
      const content = condition === "A" ? source :
        condition === "B" ? summaries[fixture.id].trim() + "\n" : renderHtml(model, template);
      const document = condition === "C" ? "read.html" : "read.md";
      await Promise.all([
        writeFile(join(packet, document), content, { flag: "wx" }),
        writeFile(join(packet, "task.html"), renderReadingTask(taskTemplate, fixture, {
          group, studyId, text: content, isReport: condition === "C",
        }), { flag: "wx" }),
        writeFile(join(packet, "questions.json"), JSON.stringify({
          caseId: fixture.id, task: fixture.task, language: fixture.language, document, questions,
        }, null, 2) + "\n", { flag: "wx" }),
      ]);
      assignments.push({ group, order: order + 1, caseId: fixture.id, condition });
    }
    await writeFile(join(path, "index.html"), readerGuide(assignments.filter(row => row.group === group)), { flag: "wx" });
  }

  await writeFile(join(directory, "assignments.json"), JSON.stringify(assignments, null, 2) + "\n", { flag: "wx" });
  const study = { studyId, corpusDigest: corpusDigest(cases.map(({ fixture }) => fixture)), assignments };
  await writeFile(join(directory, "study.json"), JSON.stringify(study, null, 2) + "\n", { flag: "wx" });
  const lengths = cases.map(({ fixture, model, source }) => {
    const { unit, main } = readingBudget(model);
    return {
      caseId: fixture.id, language: fixture.language, unit,
      A: countReadingUnits(authoredSourceText(source), fixture.language),
      B: countReadingUnits(summaries[fixture.id], fixture.language),
      C: main,
    };
  });
  await writeFile(join(directory, "artifact-lengths.json"), JSON.stringify(lengths, null, 2) + "\n", { flag: "wx" });
  return { directory, cases: cases.length, groups: conditions.length, packets: assignments.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [directory, ...extra] = process.argv.slice(2);
  if (directory && !extra.length) {
    preparePilot(directory).then(result => console.log(JSON.stringify(result))).catch(error => {
      console.error(error.message);
      process.exitCode = 1;
    });
  } else {
    console.error("Usage: node evals/pilot.mjs new-output-dir");
    process.exitCode = 1;
  }
}
