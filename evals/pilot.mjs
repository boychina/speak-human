import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { renderHtml, validate } from "../scripts/core.mjs";
import { countReadingUnits, readingBudget } from "../scripts/reading-budget.mjs";
import { corpusDigest, loadCorpus, sourceFor } from "./benchmark.mjs";
import { regressionCases } from "./regression.mjs";
import { readerGuide, renderReadingPacket, renderReadingTask, taskTiming } from "./reading-task.mjs";

const conditions = ["A", "B", "C"];
const maxShortTasks = 4;

// The synthetic source corpus uses plain text, headings and pipe-delimited tables.
function authoredSourceText(source) {
  return source.split("\n").filter(line => !/^\s*\|[| :\s-]+$/u.test(line))
    .map(line => line.replace(/^#{1,6}\s+/u, "").replace(/\s*\|\s*/gu, " ")).join("\n");
}

async function pilotMaterial(path) {
  if (!path) {
    const [cases, raw] = await Promise.all([
      regressionCases(),
      readFile(new URL("./pilot-summaries.json", import.meta.url), "utf8"),
    ]);
    return { cases, summaries: JSON.parse(raw), origin: "regression" };
  }

  const [fixtures, raw] = await Promise.all([loadCorpus(), readFile(path, "utf8")]);
  const bundle = JSON.parse(raw);
  if (bundle?.corpusDigest !== undefined && bundle.corpusDigest !== corpusDigest(fixtures)) {
    throw Error("Independent materials use a different source corpus");
  }
  const entries = bundle?.cases;
  if (!entries || typeof entries !== "object" || Array.isArray(entries)) throw Error("Expected a cases object in independent materials");
  const summaries = {};
  const cases = fixtures.map(fixture => {
    if (!Object.hasOwn(entries, fixture.id)) throw Error("missing independent case: " + fixture.id);
    const { model, summary } = entries[fixture.id] ?? {};
    if (model?.version !== 2 || model.language !== fixture.language ||
        model.source?.coverage !== (fixture.partial ? "partial" : "complete")) {
      throw Error(fixture.id + ": expected a v2 model with the case language and source coverage");
    }
    summaries[fixture.id] = summary;
    return { fixture, model, source: sourceFor(fixture) };
  });
  if (Object.keys(entries).length !== fixtures.length) throw Error("Independent materials include unknown cases");
  return { cases, summaries, origin: "provided" };
}

function counterbalancedGroups(indices, startConditions, rotate) {
  return conditions.map((_, variant) => indices.map((_, order) => {
    const position = (rotate(variant) + order) % indices.length;
    const condition = conditions[(startConditions[position] + variant) % conditions.length];
    return { index: indices[position], condition };
  }));
}

function shortBlocks(cases) {
  const byLanguage = new Map();
  cases.forEach(({ fixture }, index) => {
    if (!byLanguage.has(fixture.language)) byLanguage.set(fixture.language, []);
    byLanguage.get(fixture.language).push(index);
  });
  return [...byLanguage].flatMap(([language, indices]) => {
    const count = Math.ceil(indices.length / maxShortTasks);
    const blocks = Array.from({ length: count }, () => ({ language, indices: [] }));
    // Give the longest sources different blocks within a language.
    indices.sort((a, b) => cases[b].source.length - cases[a].source.length);
    indices.forEach((index, position) => blocks[position % count].indices.push(index));
    return blocks;
  });
}

const groupName = index => "group-" + (index + 1);

export async function preparePilot(directory, { materials, short = false } = {}) {
  const [{ cases, summaries, origin }, template, taskTemplate] = await Promise.all([
    pilotMaterial(materials),
    readFile(new URL("../templates/report.html", import.meta.url), "utf8"),
    readFile(new URL("./task.html", import.meta.url), "utf8"),
  ]);
  for (const { fixture, model, source } of cases) {
    const summary = summaries[fixture.id];
    if (typeof summary !== "string" || !summary.trim()) throw Error(fixture.id + ": missing ordinary summary");
    const errors = validate(model, source);
    if (errors.length) throw Error(fixture.id + ": " + errors.join("\n"));
  }
  const digest = createHash("sha256");
  const presentation = createHash("sha256");
  const packetContent = createHash("sha256");
  for (const { fixture, model } of cases) digest.update(JSON.stringify([fixture.id, summaries[fixture.id], model]));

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
  const indices = cases.map((_, index) => index);
  const fullGroups = counterbalancedGroups(indices, startConditions,
    variant => Math.floor(cases.length * variant / conditions.length));
  const blocks = short ? shortBlocks(cases) : [];
  const trialGroups = short ? blocks.flatMap(block =>
    counterbalancedGroups(block.indices, block.indices.map((_, position) => position), variant => variant)) : fullGroups;
  const documents = cases.map(({ fixture, model, source }) => ({
    A: source,
    B: summaries[fixture.id].trim() + "\n",
    C: renderHtml(model, template),
  }));
  // Preserve the existing presentation digest when only the distribution changes.
  for (const group of fullGroups) {
    for (const { index, condition } of group) {
      presentation.update(JSON.stringify([cases[index].fixture.id, condition, documents[index][condition]]));
    }
  }

  await mkdir(directory);
  const groups = join(directory, "reader-packets");
  await mkdir(groups);
  for (const [groupIndex, trials] of trialGroups.entries()) {
    const group = groupName(groupIndex);
    const path = join(groups, group);
    const entries = [];
    await mkdir(path);
    for (const [order, { index, condition }] of trials.entries()) {
      const { fixture } = cases[index];
      const trial = `${String(order + 1).padStart(2, "0")}-${fixture.id}`;
      const packet = join(path, trial);
      const questions = fixture.gold.map(({ id, question }) => ({ id, question }));
      await mkdir(packet);
      const content = documents[index][condition];
      entries.push({ fixture, text: content, isReport: condition === "C" });
      const document = condition === "C" ? "read.html" : "read.md";
      const task = renderReadingTask(taskTemplate, fixture, { group, studyId, text: content, isReport: condition === "C" });
      const questionFile = JSON.stringify({
        caseId: fixture.id, task: fixture.task, language: fixture.language, document, questions,
      }, null, 2) + "\n";
      // A fresh study ID separates replies without changing the packet's presentation.
      packetContent.update(JSON.stringify(["task", group, trial, task.replaceAll(studyId, "{studyId}"), questionFile]));
      await Promise.all([
        writeFile(join(packet, document), content, { flag: "wx" }),
        writeFile(join(packet, "task.html"), task, { flag: "wx" }),
        writeFile(join(packet, "questions.json"), questionFile, { flag: "wx" }),
      ]);
      assignments.push({ group, order: order + 1, caseId: fixture.id, condition });
    }
    const guide = short ? renderReadingPacket(taskTemplate, entries, { group, studyId }) :
      readerGuide(assignments.filter(row => row.group === group));
    packetContent.update(JSON.stringify(["guide", group, guide.replaceAll(studyId, "{studyId}")]));
    await writeFile(join(path, "index.html"), guide, { flag: "wx" });
  }

  await writeFile(join(directory, "assignments.json"), JSON.stringify(assignments, null, 2) + "\n", { flag: "wx" });
  const presentationDigest = presentation.digest("hex");
  const study = {
    studyId,
    corpusDigest: corpusDigest(cases.map(({ fixture }) => fixture)),
    materials: origin,
    materialsDigest: digest.digest("hex"),
    presentationDigest,
    packetDigest: packetContent.update(presentationDigest).digest("hex"),
    timing: taskTiming,
    ...(short ? { blocks: blocks.map(({ language }, index) => ({
      language, groups: conditions.map((_, variant) => groupName(index * conditions.length + variant)),
    })) } : {}),
    assignments,
  };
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
  return { directory, cases: cases.length, groups: trialGroups.length, packets: assignments.length };
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { materials: { type: "string" }, short: { type: "boolean" } },
  });
  if (positionals.length !== 1) throw Error("Usage: node evals/pilot.mjs new-output-dir [--materials materials.json] [--short]");
  console.log(JSON.stringify(await preparePilot(positionals[0], values)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
