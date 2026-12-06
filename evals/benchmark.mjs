import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { readingBudget, validate } from "../scripts/core.mjs";

const conditions = ["A", "B", "C"];
const idPattern = /^[a-z][a-z0-9-]*$/u;
const fixturesUrl = new URL("./fixtures.json", import.meta.url);

export async function loadCorpus() {
  const cases = JSON.parse(await readFile(fixturesUrl, "utf8"));
  if (!Array.isArray(cases) || cases.length < 20) throw Error("Corpus requires at least 20 cases");
  const ids = new Set();
  for (const fixture of cases) {
    const { id, task, lines, gold, language, pending, repeat } = fixture;
    if (!idPattern.test(id) || ids.has(id) || !task?.trim() || !["en", "zh-CN"].includes(language)) {
      throw Error("Invalid or duplicate case: " + id);
    }
    ids.add(id);
    if (!Array.isArray(lines) || !lines.length || !lines.every(line => typeof line === "string")) throw Error(id + ": invalid source lines");
    if (!Array.isArray(gold) || !gold.length || new Set(gold.map(item => item.id)).size !== gold.length ||
      !gold.every(item => idPattern.test(item.id) && item.question?.trim() && item.answer?.trim())) throw Error(id + ": invalid gold answers");
    if (pending && (!Array.isArray(pending) || !pending.every(key => idPattern.test(key)) ||
      new Set(pending).size !== pending.length)) throw Error(id + ": invalid pending decisions");
    if (repeat && (!Number.isInteger(repeat.count) || repeat.count < 1 || repeat.count > 2000 ||
      !Number.isInteger(repeat.beforeLine) || repeat.beforeLine < 1 || repeat.beforeLine > lines.length ||
      typeof repeat.line !== "string")) throw Error(id + ": invalid long-source section");
  }
  return cases;
}

export function corpusDigest(cases) {
  return createHash("sha256").update(JSON.stringify(cases)).digest("hex");
}

export function sourceFor(fixture) {
  const lines = fixture.lines.slice();
  if (fixture.repeat) {
    const { beforeLine, count, line } = fixture.repeat;
    lines.splice(beforeLine - 1, 0, ...Array(count).fill(line));
  }
  return lines.join("\n") + "\n";
}

export async function prepare(cases, directory) {
  await mkdir(directory);
  for (const fixture of cases) {
    const folder = join(directory, fixture.id);
    await mkdir(folder);
    const packet = {
      caseId: fixture.id, task: fixture.task, language: fixture.language,
      coverage: fixture.partial ? { status: "partial", note: fixture.partial } : { status: "complete" },
      questions: fixture.gold.map(({ id, question }) => ({ id, question })),
    };
    await Promise.all([
      writeFile(join(folder, "original.md"), sourceFor(fixture), { flag: "wx" }),
      writeFile(join(folder, "questions.json"), JSON.stringify(packet, null, 2) + "\n", { flag: "wx" }),
    ]);
  }
}

export async function checkModels(cases, directory) {
  const results = [];
  for (const fixture of cases) {
    let raw;
    try {
      raw = await readFile(join(directory, fixture.id + ".json"), "utf8");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      results.push({ caseId: fixture.id, status: "missing" });
      continue;
    }
    const model = JSON.parse(raw);
    const errors = validate(model, sourceFor(fixture));
    if (!errors.length) {
      if (model.version !== 2) errors.push("benchmark expects v2");
      if (model.language !== fixture.language) errors.push("language differs from reading task");
      if (model.documentType !== fixture.type) errors.push("document type differs from case");
      if (model.source.coverage !== (fixture.partial ? "partial" : "complete")) errors.push("source coverage differs from case");
    }
    results.push(errors.length ? { caseId: fixture.id, status: "failed", errors } : {
      caseId: fixture.id, status: "passed", readingBudget: readingBudget(model),
    });
  }
  return results;
}

const natural = value => Number.isSafeInteger(value) && value >= 0;
const ratio = (numerator, denominator) => denominator ? numerator / denominator : null;
const total = (rows, measure) => rows.reduce((sum, row) => sum + measure(row), 0);

function subset(items, allowed) {
  return Array.isArray(items) && new Set(items).size === items.length && items.every(id => allowed.includes(id));
}

function validCounts(part, whole) {
  return natural(part) && natural(whole) && part <= whole;
}

export function median(values) {
  if (!values.length) return null;
  const ordered = values.slice().sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
}

export function score(cases, submission) {
  const { mode, observations } = submission;
  const human = mode === "human";
  if (!(human || mode === "artifact") || !Array.isArray(observations) || !observations.length) {
    throw Error("Supply non-empty observations in human or artifact mode");
  }
  const seen = new Set();
  const byId = new Map(cases.map(fixture => [fixture.id, fixture]));
  const checked = observations.map(row => {
    const fixture = byId.get(row?.caseId);
    if (!fixture || !conditions.includes(row.condition)) throw Error("Unknown benchmark case or condition");
    const goldIds = fixture.gold.map(item => item.id);
    const pending = fixture.pending ?? [];
    const label = `${fixture.id}/${row.condition}`;
    if (human) {
      if (typeof row.participant !== "string" || !row.participant.trim() ||
        !Number.isFinite(row.seconds) || row.seconds <= 0 || !subset(row.correctAnswers, goldIds)) {
        throw Error(label + ": invalid reader ID, seconds or answer IDs");
      }
    } else if (!subset(row.retainedFacts, goldIds) || !subset(row.matchedPending, pending) ||
      !validCounts(row.duplicateUnits, row.totalUnits) || !validCounts(row.visualsCorrect, row.visualsTotal) ||
      !natural(row.hallucinations) || !natural(row.extraPending) || !natural(row.visibleLength)) {
      throw Error(label + ": invalid artifact counts or gold IDs");
    }
    const assignment = JSON.stringify([fixture.id, human ? row.participant : row.condition]);
    if (seen.has(assignment)) throw Error(label + ": repeated participant/case or artifact/condition");
    seen.add(assignment);
    return { row, fixture };
  });

  function summarize(group) {
    const observations = group.length;
    const casesSeen = new Set(group.map(({ fixture }) => fixture.id)).size;
    const gold = total(group, ({ fixture }) => fixture.gold.length);
    if (human) {
      const medianSeconds = median(group.map(({ row }) => row.seconds));
      const correct = total(group, ({ row }) => row.correctAnswers.length);
      return { observations, casesSeen, medianSeconds, correct, questions: gold, accuracy: ratio(correct, gold) };
    }
    const retained = total(group, ({ row }) => row.retainedFacts.length);
    const duplicates = total(group, ({ row }) => row.duplicateUnits);
    const units = total(group, ({ row }) => row.totalUnits);
    const visualsCorrect = total(group, ({ row }) => row.visualsCorrect);
    const visualsTotal = total(group, ({ row }) => row.visualsTotal);
    const pendingMatched = total(group, ({ row }) => row.matchedPending.length);
    const pendingExpected = total(group, ({ fixture }) => fixture.pending?.length ?? 0);
    const pendingExtra = total(group, ({ row }) => row.extraPending);
    const visibleLength = Object.fromEntries([["en", "words"], ["zh-CN", "characters"]].map(([language, unit]) => {
      const sameLanguage = group.filter(({ fixture }) => fixture.language === language);
      return [language, { unit, observations: sameLanguage.length, mean: ratio(total(sameLanguage, ({ row }) => row.visibleLength), sameLanguage.length) }];
    }));
    return {
      observations, casesSeen, retained, goldFacts: gold, retention: ratio(retained, gold),
      hallucinations: observations ? total(group, ({ row }) => row.hallucinations) : null,
      duplicates, units, duplicateRate: ratio(duplicates, units), visibleLength,
      visualsCorrect, visualsTotal, visualAccuracy: ratio(visualsCorrect, visualsTotal),
      pendingMatched, pendingExpected, pendingExtra,
      pendingPrecision: ratio(pendingMatched, pendingMatched + pendingExtra),
      pendingRecall: ratio(pendingMatched, pendingExpected),
    };
  }

  return {
    mode, corpusSize: cases.length,
    arms: Object.fromEntries(conditions.map(condition => {
      const group = checked.filter(({ row }) => row.condition === condition);
      const types = [...new Set(group.map(({ fixture }) => fixture.type))];
      const byType = Object.fromEntries(types.map(type => [type, summarize(group.filter(({ fixture }) => fixture.type === type))]));
      const covered = new Set(group.map(({ fixture }) => fixture.id));
      return [condition, { ...summarize(group), missingCases: cases.filter(fixture => !covered.has(fixture.id)).map(fixture => fixture.id), byType }];
    })),
  };
}

async function main() {
  const [command, path, ...extra] = process.argv.slice(2);
  if (!path || extra.length || !["prepare", "check-models", "score"].includes(command)) {
    throw Error("Usage: node evals/benchmark.mjs prepare output-dir | check-models model-dir | score observations.json");
  }
  const cases = await loadCorpus();
  if (command === "prepare") {
    await prepare(cases, path);
    console.log(JSON.stringify({ cases: cases.length, directory: path }));
  } else if (command === "check-models") {
    const results = await checkModels(cases, path);
    const passed = results.filter(result => result.status === "passed").length;
    console.log(JSON.stringify({ cases: cases.length, passed, results }, null, 2));
    if (passed !== cases.length) process.exitCode = 1;
  } else {
    console.log(JSON.stringify(score(cases, JSON.parse(await readFile(path, "utf8"))), null, 2));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
