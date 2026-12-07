import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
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
    const task = JSON.parse(html.match(/<script type="application\/json" id="task">([^]*?)<\/script>/u)[1]);
    const material = JSON.parse(html.match(/<script type="application\/json" id="material">([^]*?)<\/script>/u)[1]);
    assert.equal(material, await readFile(join(dir, "reader-packets", row.group, `${ordinal}-${row.caseId}`, "read.html"), "utf8"));
    assert.deepEqual(Object.keys(task).sort(), ["caseId", "group", "questions", "studyId"].sort());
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
});
