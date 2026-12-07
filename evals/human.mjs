import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { corpusDigest, loadCorpus, median, score } from "./benchmark.mjs";
import { taskTiming } from "./reading-task.mjs";

const conditions = ["A", "B", "C"];
const readerCode = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/u;

function validatedReplies(cases, study, responses, { allowEmpty = false } = {}) {
  if (typeof study?.studyId !== "string" || !study.studyId || !Array.isArray(study.assignments)) {
    throw Error("Provide the study.json generated with the reader packets");
  }
  if (study.corpusDigest !== corpusDigest(cases)) throw Error("Study uses a different reference corpus");
  const phased = study.timing === taskTiming;
  if (study.timing !== undefined && !phased) throw Error("Unsupported study timing protocol");
  if (!Array.isArray(responses) || (!allowEmpty && !responses.length)) throw Error("No submitted reader replies");
  const fixtures = new Map(cases.map(fixture => [fixture.id, fixture]));
  const keyFor = (group, caseId) => JSON.stringify([group, caseId]);
  const assignments = new Map();
  for (const row of study.assignments) {
    const key = keyFor(row.group, row.caseId);
    if (typeof row.group !== "string" || !row.group || !fixtures.has(row.caseId) ||
        !conditions.includes(row.condition) || assignments.has(key)) throw Error("Invalid or duplicate study assignment");
    assignments.set(key, row.condition);
  }

  const visited = new Map();
  const replies = [];
  for (const reply of responses) {
    if (reply?.studyId !== study.studyId) throw Error("Reply belongs to a different study");
    const { caseId, group, participant, seconds, initialReadingSeconds, answers } = reply;
    const condition = assignments.get(keyFor(group, caseId));
    if (!condition) throw Error("Reply is not assigned to this group: " + String(caseId));
    if (typeof participant !== "string" || !readerCode.test(participant)) throw Error("Invalid anonymous participant code");
    if (!Number.isFinite(seconds) || seconds <= 0) throw Error("Reply requires positive elapsed seconds: " + caseId);
    if (phased && (!Number.isFinite(initialReadingSeconds) || initialReadingSeconds <= 0 || initialReadingSeconds > seconds)) {
      throw Error("Initial reading seconds must be positive and at most the full task time: " + caseId);
    }
    if (!phased && Object.hasOwn(reply, "initialReadingSeconds")) throw Error("Reply uses a different timing protocol");

    if (!visited.has(participant)) visited.set(participant, { group, cases: new Map() });
    const reader = visited.get(participant);
    if (reader.group !== group) throw Error("Use one group per reader");

    const fixture = fixtures.get(caseId);
    if (!answers || Object.keys(answers).length !== fixture.gold.length ||
        fixture.gold.some(({ id }) => !Object.hasOwn(answers, id) || typeof answers[id] !== "string" || answers[id].length > 8000)) {
      throw Error("Provide one answer per question, allowing blanks: " + caseId);
    }
    const items = fixture.gold.map(({ id, question, answer }) => ({
      id, question, reference: answer, response: answers[id],
    }));
    const id = createHash("sha256").update(JSON.stringify([
      study.studyId, caseId, group, participant, seconds, items.map(item => item.response),
      ...(phased ? [initialReadingSeconds] : []),
    ])).digest("hex").slice(0, 24);
    const previous = reader.cases.get(caseId);
    if (previous === id) continue;
    if (previous) throw Error("Conflicting replies for one reader and case: " + caseId);
    reader.cases.set(caseId, id);
    replies.push({ id, caseId, condition, group, participant, seconds, initialReadingSeconds, items });
  }
  return replies;
}

function replyCoverage(cases, study, replies, duplicateCopies) {
  const byCase = new Map(cases.map(({ id }) => [id, { caseId: id, A: 0, B: 0, C: 0 }]));
  const groups = new Map();
  for (const { group, caseId } of study.assignments) {
    if (!groups.has(group)) groups.set(group, { missing: new Set(), readers: new Map(), assignedTasks: 0 });
    const packet = groups.get(group);
    packet.missing.add(caseId);
    packet.assignedTasks++;
  }
  for (const { caseId, condition, group, participant } of replies) {
    byCase.get(caseId)[condition]++;
    const packet = groups.get(group);
    packet.missing.delete(caseId);
    packet.readers.set(participant, (packet.readers.get(participant) ?? 0) + 1);
  }
  const coverage = [...byCase.values()];
  const groupCoverage = [...groups].map(([group, { assignedTasks, missing, readers }]) => ({
    group, assignedTasks, readersWithReplies: readers.size,
    completedPackets: [...readers.values()].filter(count => count === assignedTasks).length,
    missingCaseIds: [...missing],
  }));
  return {
    readers: groupCoverage.reduce((sum, group) => sum + group.readersWithReplies, 0),
    duplicateCopies,
    matchedCases: coverage.filter(row => conditions.every(condition => row[condition] > 0)).length,
    coverage,
    groupCoverage,
  };
}

export function prepareGrading(cases, study, responses) {
  const replies = validatedReplies(cases, study, responses)
    .map(({ id, caseId, items }) => ({ id, caseId, items, correctAnswers: null }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return { studyId: study.studyId, replies };
}

function compareMatchedCases(perCase) {
  const comparison = Object.fromEntries(conditions.map(condition => {
    const arm = perCase.map(row => row[condition]);
    return [condition, {
      medianCaseSeconds: median(arm.map(row => row.seconds)),
      meanCaseAccuracy: arm.length ? arm.reduce((sum, row) => sum + row.accuracy, 0) / arm.length : null,
    }];
  }));
  return {
    comparison,
    taskTimeReductionVsOriginal: perCase.length ? 1 - comparison.C.medianCaseSeconds / comparison.A.medianCaseSeconds : null,
    accuracyDifferenceVsSummary: perCase.length ? comparison.C.meanCaseAccuracy - comparison.B.meanCaseAccuracy : null,
  };
}

function matchedCaseInputs(cases, observations) {
  const byCase = new Map(cases.map(({ id }) => [id, { A: [], B: [], C: [] }]));
  for (const row of observations) byCase.get(row.caseId)[row.condition].push(row);
  return cases.flatMap(({ id, gold }) => {
    const arms = byCase.get(id);
    return conditions.every(condition => arms[condition].length) ? [{ caseId: id, questions: gold.length, arms }] : [];
  });
}

function measureCases(inputs, omittedReader) {
  return inputs.flatMap(({ caseId, questions, arms }) => {
    const remaining = conditions.map(condition => arms[condition].filter(row => row.participant !== omittedReader));
    if (remaining.some(rows => !rows.length)) return [];
    const metrics = Object.fromEntries(remaining.map((rows, index) => [conditions[index], {
      seconds: median(rows.map(row => row.seconds)),
      accuracy: rows.reduce((sum, row) => sum + row.correctAnswers.length, 0) / (rows.length * questions),
    }]));
    return [{ caseId, ...metrics }];
  });
}

function measureReaderSensitivity(inputs) {
  const readers = new Set(inputs.flatMap(({ arms }) =>
    conditions.flatMap(condition => arms[condition].map(row => row.participant))));
  const comparisons = [];
  for (const reader of readers) {
    const remaining = measureCases(inputs, reader);
    if (remaining.length === inputs.length) comparisons.push(compareMatchedCases(remaining));
  }
  const extent = key => comparisons.length ? comparisons.reduce(({ min, max }, result) => ({
    min: Math.min(min, result[key]), max: Math.max(max, result[key]),
  }), { min: comparisons[0][key], max: comparisons[0][key] }) : null;
  return {
    testedReaders: readers.size,
    comparableOmissions: comparisons.length,
    omissionsLosingCoverage: readers.size - comparisons.length,
    taskTimeReductionVsOriginal: extent("taskTimeReductionVsOriginal"),
    accuracyDifferenceVsSummary: extent("accuracyDifferenceVsSummary"),
  };
}

export function scoreStudy(cases, study, responses, grading) {
  const replies = validatedReplies(cases, study, responses);
  if (grading?.studyId !== study.studyId || !Array.isArray(grading.replies)) throw Error("Provide grading for this study");
  const grades = new Map(grading.replies.map(row => [row.id, row.correctAnswers]));
  if (grading.replies.length !== replies.length || grades.size !== replies.length || replies.some(row => !grades.has(row.id))) {
    throw Error("Provide one grade for every collected reply");
  }
  const observations = replies.map(({ id, caseId, condition, participant, seconds, initialReadingSeconds, items }) => {
    const correctAnswers = grades.get(id);
    if (!Array.isArray(correctAnswers)) throw Error("Reply is ungraded: " + id);
    const eligible = new Set(items.filter(item => item.response.trim()).map(item => item.id));
    if (correctAnswers.some(question => !eligible.has(question))) throw Error("Cannot mark a blank or unknown answer correct: " + id);
    return { caseId, condition, participant, seconds, initialReadingSeconds, correctAnswers };
  });

  const scored = score(cases, { mode: "human", observations });
  const inputs = matchedCaseInputs(cases, observations);
  const perCase = measureCases(inputs);
  const caseSensitivity = perCase.length > 1 ? perCase.map(({ caseId }) => {
    const remaining = perCase.filter(row => row.caseId !== caseId);
    const { taskTimeReductionVsOriginal, accuracyDifferenceVsSummary } = compareMatchedCases(remaining);
    return { omittedCaseId: caseId, taskTimeReductionVsOriginal, accuracyDifferenceVsSummary };
  }) : [];
  const initialReadingByArm = study.timing === taskTiming ? Object.fromEntries(conditions.map(condition => {
    const times = replies.filter(reply => reply.condition === condition).map(reply => reply.initialReadingSeconds);
    return [condition, { replies: times.length, medianSeconds: median(times) }];
  })) : undefined;
  const matchedInitialReadingByArm = initialReadingByArm && Object.fromEntries(conditions.map(condition => [
    condition, median(inputs.map(({ arms }) => median(arms[condition].map(row => row.initialReadingSeconds)))),
  ]));
  return {
    ...scored,
    study: {
      studyId: study.studyId,
      ...replyCoverage(cases, study, replies, responses.length - replies.length),
      materialsDigest: study.materialsDigest,
      presentationDigest: study.presentationDigest,
      packetDigest: study.packetDigest,
      ...(initialReadingByArm ? { timing: study.timing, initialReadingByArm, matchedInitialReadingByArm } : {}),
      ...compareMatchedCases(perCase),
      caseSensitivity,
      readerSensitivity: measureReaderSensitivity(inputs),
    },
  };
}

async function readJson(path) {
  const raw = await readFile(path, "utf8");
  try {
    return JSON.parse(raw);
  } catch {
    throw Error("Invalid JSON: " + path);
  }
}

function expandReplyFile(file) {
  if (!Object.hasOwn(file ?? {}, "replies")) return [file];
  const { replies } = file;
  if (!Array.isArray(replies) || !replies.length) throw Error("Reply packet requires at least one completed task");
  const first = replies[0];
  if (!first || !replies.every(reply => reply && reply.studyId === first.studyId &&
      reply.group === first.group && reply.participant === first.participant)) {
    throw Error("Reply packet must contain one reader, group and study");
  }
  return replies;
}

async function readReplies(path, studyId) {
  const file = await readJson(path);
  try {
    const replies = expandReplyFile(file);
    if (studyId && replies.some(reply => reply?.studyId !== studyId)) {
      throw Error("Reply belongs to a different study");
    }
    return replies;
  } catch (error) {
    throw Error(`${path}: ${error.message}`, { cause: error });
  }
}

async function main() {
  const [command, manifest, responsesDir, gradingPath, ...extra] = process.argv.slice(2);
  const coverageOnly = command === "coverage";
  if (!["coverage", "collect", "score"].includes(command) || !manifest || !responsesDir ||
      (coverageOnly ? gradingPath !== undefined : !gradingPath) || extra.length) {
    throw Error("Usage: node evals/human.mjs coverage study.json responses-dir\n" +
      "       node evals/human.mjs collect|score study.json responses-dir grading.json");
  }
  const [cases, study, files] = await Promise.all([loadCorpus(), readJson(manifest), readdir(responsesDir, { withFileTypes: true })]);
  const paths = files.filter(entry => entry.isFile() && entry.name.endsWith(".json")).map(entry => join(responsesDir, entry.name));
  const responses = (await Promise.all(paths.map(path => readReplies(path, study?.studyId)))).flat();
  if (coverageOnly) {
    const replies = validatedReplies(cases, study, responses, { allowEmpty: true });
    console.log(JSON.stringify({
      studyId: study.studyId, packetDigest: study.packetDigest,
      ...replyCoverage(cases, study, replies, responses.length - replies.length),
    }, null, 2));
  } else if (command === "collect") {
    const grading = prepareGrading(cases, study, responses);
    await writeFile(gradingPath, JSON.stringify(grading, null, 2) + "\n", { flag: "wx" });
    console.log(JSON.stringify({
      replies: grading.replies.length, duplicateCopies: responses.length - grading.replies.length, grading: gradingPath,
    }));
  } else {
    const grading = await readJson(gradingPath);
    console.log(JSON.stringify(scoreStudy(cases, study, responses, grading), null, 2));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
