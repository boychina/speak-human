import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { corpusDigest, loadCorpus } from "../evals/benchmark.mjs";
import { preparePilot } from "../evals/pilot.mjs";

const cases = await loadCorpus();
const assignments = ["A", "B", "C"].map((condition, i) => ({
  caseId: "rollback-window", group: `group-${i + 1}`, order: 1, condition,
}));
const study = {
  studyId: "184bf024-77be-49c3-a594-46d39c65e5b2", corpusDigest: corpusDigest(cases), assignments,
  materialsDigest: "a".repeat(64), presentationDigest: "b".repeat(64),
};
const responses = assignments.map((assignment, i) => ({
  studyId: study.studyId,
  group: assignment.group,
  caseId: assignment.caseId,
  participant: `p${i + 1}`,
  seconds: [80, 60, 40][i],
  answers: { threshold: "two consecutive samples", approval: "", content: "preserved" },
}));

test("CLI collects packet exports alongside earlier individual replies without double-counting", async () => {
  const root = await mkdtemp(join(tmpdir(), "speak-human-reply-packet-"));
  try {
    const manifest = join(root, "study.json");
    const directory = join(root, "replies");
    const grades = join(root, "grades.json");
    await mkdir(directory);
    const extraCase = cases.find(fixture => fixture.id === "weekly-progress");
    const first = responses[0];
    const extra = { ...first, caseId: extraCase.id, answers: Object.fromEntries(extraCase.gold.map(item => [item.id, ""])) };
    const extendedStudy = { ...study, assignments: [...assignments, { ...assignments[0], order: 2, caseId: extraCase.id }] };
    await writeFile(manifest, JSON.stringify(extendedStudy));
    const run = command => JSON.parse(execFileSync(process.execPath, [
      "evals/human.mjs", command, manifest, directory, ...(command === "coverage" ? [] : [grades]),
    ], { cwd: new URL("../", import.meta.url), encoding: "utf8" }));
    const empty = run("coverage");
    assert.equal(empty.readers, 0);
    assert.equal(empty.matchedCases, 0);
    assert.deepEqual(empty.groupCoverage[0], {
      group: "group-1", assignedTasks: 2, readersWithReplies: 0, completedPackets: 0,
      missingCaseIds: ["rollback-window", "weekly-progress"],
    });
    const packet = join(directory, "packet.json");
    await writeFile(packet, JSON.stringify({ replies: [first, extra] }));
    await writeFile(join(directory, "individual.json"), JSON.stringify({ ...first, participant: "partial-reader" }));
    await writeFile(join(directory, "duplicate.json"), JSON.stringify(first));
    const intake = run("coverage");
    assert.equal(intake.duplicateCopies, 1);
    assert.equal(intake.matchedCases, 0);
    assert.deepEqual(intake.groupCoverage[0], {
      group: "group-1", assignedTasks: 2, readersWithReplies: 2, completedPackets: 1, missingCaseIds: [],
    });
    assert.deepEqual(intake.groupCoverage[1].missingCaseIds, ["rollback-window"]);
    assert.doesNotMatch(JSON.stringify(intake), /partial-reader|two consecutive samples/u);
    assert.equal(run("collect").duplicateCopies, 1);
    const grading = JSON.parse(await readFile(grades, "utf8"));
    assert.equal(grading.replies.length, 3);
    for (const reply of grading.replies) reply.correctAnswers = [];
    await writeFile(grades, JSON.stringify(grading));
    const result = run("score");
    assert.equal(result.study.duplicateCopies, 1);
    assert.equal(result.study.readers, 2);
    assert.deepEqual(result.study.groupCoverage, intake.groupCoverage);

    await writeFile(packet, JSON.stringify({ replies: [first, responses[1]] }));
    assert.throws(() => run("score"), /packet\.json: Reply packet must contain one reader, group and study/u);

    await writeFile(packet, JSON.stringify({ replies: [first, extra] }));
    const foreign = join(directory, "another-batch.json");
    await writeFile(foreign, JSON.stringify({ replies: [{ ...first, studyId: "other-run" }] }));
    assert.throws(() => run("coverage"), /another-batch\.json: Reply belongs to a different study/u);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test("omitting one participant measures sensitivity on the same matched cases", async () => {
  const { prepareGrading, scoreStudy } = await import("../evals/human.mjs");
  const extra = { ...responses[2], participant: "p4", seconds: 100 };
  const submitted = [...responses, extra];
  const grading = prepareGrading(cases, study, submitted);
  for (const [index, row] of submitted.entries()) {
    const { replies: [reference] } = prepareGrading(cases, study, [row]);
    grading.replies.find(reply => reply.id === reference.id).correctAnswers =
      [[], ["threshold"], ["threshold", "content"], []][index];
  }
  const report = scoreStudy(cases, study, submitted, grading);
  assert.equal(report.study.taskTimeReductionVsOriginal, 0.125);
  assert.equal(report.study.accuracyDifferenceVsSummary, 0);
  assert.deepEqual(report.study.readerSensitivity, {
    testedReaders: 4,
    comparableOmissions: 2,
    omissionsLosingCoverage: 2,
    taskTimeReductionVsOriginal: { min: -0.25, max: 0.5 },
    accuracyDifferenceVsSummary: { min: -1 / 3, max: 1 / 3 },
  });
  assert.doesNotMatch(JSON.stringify(report.study.readerSensitivity), /"p[1-4]"/u);
});

test("distribution-ready tasks keep the grading key and arm outside reader HTML", async () => {
  const root = await mkdtemp(join(tmpdir(), "speak-human-study-"));
  try {
    const dir = join(root, "pilot");
    await preparePilot(dir);
    const manifest = JSON.parse(await readFile(join(dir, "study.json"), "utf8"));
    assert.match(manifest.studyId, /^[\da-f-]{36}$/);
    assert.equal(manifest.timing, "read-then-answer");
    const row = manifest.assignments.find(item => item.condition === "C" && item.caseId === "rollback-window");
    const ordinal = String(row.order).padStart(2, "0");
    const html = await readFile(join(dir, "reader-packets", row.group, `${ordinal}-${row.caseId}`, "task.html"), "utf8");
    assert.match(html, /<iframe[^>]*sandbox="allow-scripts"/);
    assert.match(html, new RegExp(manifest.studyId));
    const session = JSON.parse(html.match(/<script type="application\/json" id="task">([^]*?)<\/script>/u)[1]);
    assert.equal(session.bundled, false);
    assert.equal(session.tasks.length, 1);
    const [task] = session.tasks;
    assert.equal(task.material, await readFile(join(dir, "reader-packets", row.group, `${ordinal}-${row.caseId}`, "read.html"), "utf8"));
    assert.deepEqual(Object.keys(task).sort(), ["caseId", "material", "prompt", "questions"]);
    assert.ok(task.questions.every(q => Object.keys(q).length === 2 && !Object.hasOwn(q, "answer")));
    const guide = await readFile(join(dir, "reader-packets", row.group, "index.html"), "utf8");
    assert.match(guide, /task\.html/);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test("phased studies validate and summarize initial reading time separately from task time", async () => {
  const { prepareGrading, scoreStudy } = await import("../evals/human.mjs");
  const phased = { ...study, timing: "read-then-answer" };
  const timed = responses.map((row, index) => ({ ...row, initialReadingSeconds: [30, 20, 15][index] }));
  assert.throws(() => prepareGrading(cases, phased, responses), /initial reading seconds/i);
  assert.throws(() => prepareGrading(cases, phased, [{ ...timed[0], initialReadingSeconds: 90 }]), /initial reading seconds/i);
  assert.throws(() => prepareGrading(cases, study, timed), /timing protocol/i);
  assert.throws(() => prepareGrading(cases, phased, [...timed, { ...timed[0], initialReadingSeconds: 31 }]), /conflicting replies/i);
  const grading = prepareGrading(cases, phased, timed);
  for (const reply of grading.replies) reply.correctAnswers = [];
  const result = scoreStudy(cases, phased, timed, grading);
  assert.equal(result.study.timing, "read-then-answer");
  assert.deepEqual(result.study.initialReadingByArm, {
    A: { replies: 1, medianSeconds: 30 },
    B: { replies: 1, medianSeconds: 20 },
    C: { replies: 1, medianSeconds: 15 },
  });
  assert.equal(result.study.taskTimeReductionVsOriginal, 0.5);
});

test("initial reading comparison excludes cases missing one or more conditions", async () => {
  const { prepareGrading, scoreStudy } = await import("../evals/human.mjs");
  const extraCase = cases.find(fixture => fixture.id === "weekly-progress");
  const extraAssignment = { ...assignments[0], caseId: extraCase.id, order: 2 };
  const phased = { ...study, timing: "read-then-answer", assignments: [...assignments, extraAssignment] };
  const matched = responses.map((row, index) => ({ ...row, initialReadingSeconds: [30, 20, 25][index] }));
  const unmatched = {
    ...matched[0], caseId: extraCase.id, seconds: 200, initialReadingSeconds: 170,
    answers: Object.fromEntries(extraCase.gold.map(({ id }) => [id, ""])),
  };
  const report = submitted => {
    const grading = prepareGrading(cases, phased, submitted);
    for (const reply of grading.replies) reply.correctAnswers = [];
    return scoreStudy(cases, phased, submitted, grading).study;
  };
  const result = report([...matched, unmatched]);
  assert.equal(result.matchedCases, 1);
  assert.deepEqual(result.initialReadingByArm.A, { replies: 2, medianSeconds: 100 });
  assert.deepEqual(result.matchedInitialReadingByArm, { A: 30, B: 20, C: 25 });
  assert.equal(result.taskTimeReductionVsOriginal, 0.5);
  assert.deepEqual(report([unmatched]).matchedInitialReadingByArm, { A: null, B: null, C: null });
});

test("collected replies are unlabeled for grading and rejoin by opaque reply ID", async () => {
  const { prepareGrading, scoreStudy } = await import("../evals/human.mjs");
  const bundle = prepareGrading(cases, study, responses);
  assert.equal(bundle.replies.length, 3);
  for (const reply of bundle.replies) {
    assert.deepEqual(Object.keys(reply).sort(), ["caseId", "correctAnswers", "id", "items"].sort());
    assert.equal(reply.correctAnswers, null);
  }
  assert.throws(() => scoreStudy(cases, study, responses, bundle), /ungraded/);
  const incomplete = prepareGrading(cases, study, [responses[0]]);
  incomplete.replies[0].correctAnswers = ["threshold"];
  const partial = scoreStudy(cases, study, [responses[0]], incomplete);
  assert.equal(partial.study.matchedCases, 0);
  assert.equal(partial.study.taskTimeReductionVsOriginal, null);
  assert.deepEqual(partial.study.caseSensitivity, []);
  const graded = {
    ...bundle, replies: bundle.replies.map(reply => ({ ...reply, correctAnswers: ["threshold", "content"] })),
  };
  const result = scoreStudy(cases, study, responses, graded);
  assert.ok(!Object.hasOwn(result.study, "matchedInitialReadingByArm"));
  assert.equal(result.arms.A.medianSeconds, 80);
  assert.equal(result.arms.C.medianSeconds, 40);
  assert.equal(result.arms.B.accuracy, 2 / 3);
  assert.equal(result.study.matchedCases, 1);
  assert.equal(result.study.materialsDigest, study.materialsDigest);
  assert.equal(result.study.presentationDigest, study.presentationDigest);
  assert.equal(result.study.coverage.find(row => row.caseId === "rollback-window").A, 1);
  assert.equal(result.study.taskTimeReductionVsOriginal, 0.5);
  assert.equal(result.study.accuracyDifferenceVsSummary, 0);
  assert.deepEqual(result.study.caseSensitivity, []);
  assert.throws(() => scoreStudy(cases, study, responses, { ...graded, replies: graded.replies.slice(1) }), /every collected reply/);
  const changed = [{ ...responses[0], seconds: 81 }, ...responses.slice(1)];
  assert.throws(() => scoreStudy(cases, study, changed, graded), /every collected reply/);

  const extra = { ...responses[0], caseId: "weekly-progress", seconds: 300 };
  extra.answers = Object.fromEntries(cases.find(fixture => fixture.id === extra.caseId).gold.map(({ id }) => [id, ""]));
  const extendedStudy = { ...study, assignments: [...assignments, { group: extra.group, caseId: extra.caseId, condition: "A" }] };
  const extended = [...responses, extra];
  const extendedGrades = prepareGrading(cases, extendedStudy, extended);
  for (const reply of extendedGrades.replies) reply.correctAnswers = [];
  const matched = scoreStudy(cases, extendedStudy, extended, extendedGrades);
  assert.equal(matched.arms.A.medianSeconds, 190);
  assert.equal(matched.study.taskTimeReductionVsOriginal, 0.5);
  assert.equal(matched.study.matchedCases, 1);
});

test("study import rejects fabricated assignments, mixing study IDs, and repeat exposure", async () => {
  const { prepareGrading } = await import("../evals/human.mjs");
  const first = responses[0];
  assert.throws(() => prepareGrading(cases, study, [{ ...first, studyId: "other-run" }]), /different study/);
  assert.throws(() => prepareGrading(cases, study, [{ ...first, group: "group-99" }]), /not assigned/);
  assert.throws(() => prepareGrading(cases, study, [{ ...first, caseId: "weekly-progress" }]), /not assigned/);
  assert.throws(() => prepareGrading(cases, study, [...responses, { ...first, group: "group-2" }]), /one group per reader|repeat/);
  assert.throws(() => prepareGrading(cases, study, [first, { ...first, seconds: first.seconds + 1 }]), /conflicting replies/i);
  assert.throws(() => prepareGrading(cases.slice(1), study, responses), /different reference corpus/);
  assert.throws(() => prepareGrading(cases, study, [{ ...first, answers: { threshold: "" } }]), /one answer per question/);
});

test("saving the same completed reply twice never changes the reader comparison", async () => {
  const { prepareGrading, scoreStudy } = await import("../evals/human.mjs");
  const first = responses[0];
  const copy = { ...first, answers: { content: first.answers.content, approval: "", threshold: first.answers.threshold } };
  const downloaded = [...responses, copy, { ...responses[2] }];
  const singleCopies = prepareGrading(cases, study, responses);
  assert.deepEqual(prepareGrading(cases, study, downloaded), singleCopies);
  for (const reply of singleCopies.replies) reply.correctAnswers = ["threshold"];

  const baseline = scoreStudy(cases, study, responses, singleCopies);
  const result = scoreStudy(cases, study, downloaded, singleCopies);
  assert.equal(baseline.study.duplicateCopies, 0);
  assert.equal(result.study.duplicateCopies, 2);
  assert.deepEqual(result.arms, baseline.arms);
  assert.deepEqual(result.study.coverage, baseline.study.coverage);
  assert.equal(result.study.taskTimeReductionVsOriginal, 0.5);
  assert.equal(result.study.accuracyDifferenceVsSummary, 0);

  const changed = { ...copy, answers: { ...copy.answers, content: "different answer" } };
  assert.throws(() => scoreStudy(cases, study, [...downloaded, changed], singleCopies), /conflicting replies/i);
});

test("recalculating the comparison without each matched case reveals when the direction changes", async () => {
  const { prepareGrading, scoreStudy } = await import("../evals/human.mjs");
  const weeklyCase = cases.find(({ id }) => id === "weekly-progress");
  const weeklyAssignments = assignments.map(assignment => ({ ...assignment, caseId: weeklyCase.id, order: 2 }));
  const extendedStudy = { ...study, assignments: [...assignments, ...weeklyAssignments] };
  const rollback = responses.map(reply => ({ ...reply, answers: { ...reply.answers, approval: "Commander" } }));
  const weekly = responses.map((reply, index) => ({
    ...reply, caseId: weeklyCase.id, seconds: [40, 50, 60][index],
    answers: Object.fromEntries(weeklyCase.gold.map(({ id, answer }) => [id, answer])),
  }));
  const submitted = [...rollback, ...weekly];
  const grading = prepareGrading(cases, extendedStudy, submitted);
  for (const reply of grading.replies) reply.correctAnswers = [];
  for (const row of [rollback[2], weekly[1]]) {
    const { replies: [reference] } = prepareGrading(cases, extendedStudy, [row]);
    grading.replies.find(reply => reply.id === reference.id).correctAnswers = Object.keys(row.answers);
  }

  const result = scoreStudy(cases, extendedStudy, submitted, grading).study;
  assert.equal(result.matchedCases, 2);
  assert.equal(result.taskTimeReductionVsOriginal, 1 - 50 / 60);
  assert.equal(result.accuracyDifferenceVsSummary, 0);
  assert.deepEqual(result.caseSensitivity, [
    { omittedCaseId: "rollback-window", taskTimeReductionVsOriginal: -0.5, accuracyDifferenceVsSummary: -1 },
    { omittedCaseId: "weekly-progress", taskTimeReductionVsOriginal: 0.5, accuracyDifferenceVsSummary: 1 },
  ]);
  assert.deepEqual(result.readerSensitivity, {
    testedReaders: 3,
    comparableOmissions: 0,
    omissionsLosingCoverage: 3,
    taskTimeReductionVsOriginal: null,
    accuracyDifferenceVsSummary: null,
  });
});
