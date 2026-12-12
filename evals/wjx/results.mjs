import { readFile } from "node:fs/promises";
import { basename, extname } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { median } from "../benchmark.mjs";
import { identifyForm } from "./study.mjs";

const normalize = value => String(value ?? "").normalize("NFKC").replace(/\s/gu, "");
const stripType = value => value.replace(/\[(RADIO|FILLBLANK|单选题|填空题)\]$/iu, "");
const numbered = /^(\d+)[.、:](.+)$/u;
const formCodeSuffix = /\(问卷编号SH-[0-9A-F]{12}\)$/u;
const formCode = /\bSH-[0-9A-F]{12}\b/u;
const read = async filename => (await readFile(new URL(filename, import.meta.url), "utf8")).replace(/\r\n/gu, "\n");

const [template, guide] = await Promise.all([read("./备用-仅题目.txt"), read("./组织者说明.txt")]);
const questions = template.trim().split(/\n\n/u).map(block => {
  const [heading, ...options] = block.split("\n");
  return { title: stripType(normalize(heading).match(numbered)[2]), options };
});
const entries = [...(guide.split("组织者计分\n")[1] ?? "").matchAll(/^([1-7])\. (.+)$/gmu)];
const key = entries.map(match => normalize(match[2]));
if (questions.length !== 10 || key.length !== 7 || entries.some(([, number], index) =>
  Number(number) !== index + 1 || !questions[index].options.some(option => normalize(option) === key[index]))) {
  throw Error("Check the survey template and its answer key");
}
const uninterrupted = questions[8].options[0];

function exportColumns(headers) {
  const indexes = new Map();
  for (const [index, header] of headers.entries()) {
    const match = stripType(normalize(header)).match(numbered);
    if (!match) continue;
    const number = Number(match[1]);
    const title = number === 10 ? match[2].replace(formCodeSuffix, "") : match[2];
    if (!questions[number - 1] || indexes.has(number) || title !== questions[number - 1].title) {
      throw Error(`Unexpected or repeated question ${number} in the export headers`);
    }
    indexes.set(number, index);
  }
  if (indexes.size !== questions.length) throw Error("Export all ten questions with their original titles");
  const time = headers.findIndex(header => ["所用时间", "时长(秒)"].includes(normalize(header)));
  if (time < 0) throw Error("Export the questionnaire submission duration");
  return {
    indexes, time,
    serial: headers.findIndex(header => normalize(header) === "序号"),
    optionalHeader: String(headers[indexes.get(10)]),
  };
}

function readResponse(row, columns, rowNumber) {
  const answers = questions.slice(0, 9).map(({ options }, index) => {
    const text = normalize(row[columns.indexes.get(index + 1)]);
    if (!text) return "";
    const answer = options.find(option => normalize(option) === text);
    if (!answer) throw Error(`Row ${rowNumber}, question ${index + 1}: export the available option text`);
    return answer;
  });
  const rawSeconds = normalize(row[columns.time]);
  const seconds = rawSeconds ? Number(rawSeconds.replace(/秒$/u, "")) : null;
  if (rawSeconds && (!/^\d+(?:\.\d+)?秒?$/u.test(rawSeconds) || !Number.isFinite(seconds) || seconds <= 0)) {
    throw Error(`Row ${rowNumber}: expected a positive submission duration in seconds`);
  }
  const hasComment = Boolean(normalize(row[columns.indexes.get(10)]));
  const serial = normalize(row[columns.serial]);
  return { serial, answers, seconds, hasComment };
}

function summarize(rows) {
  const count = rows.length;
  const questionResults = key.map((correct, index) => {
    const correctCount = rows.filter(row => normalize(row.answers[index]) === correct).length;
    return { question: index + 1, correct: correctCount, accuracy: count ? correctCount / count : null };
  });
  const submissionTime = selected => {
    const times = selected.map(row => row.seconds).filter(seconds => seconds !== null);
    return { responses: times.length, median: median(times) };
  };
  const tallies = index => Object.fromEntries(questions[index].options.map(option =>
    [option, rows.filter(row => row.answers[index] === option).length]));
  return {
    responses: count,
    meanScoreOutOf7: count ? questionResults.reduce((sum, row) => sum + row.correct, 0) / count : null,
    questions: questionResults,
    difficulty: tallies(7), interruption: tallies(8),
    commentsProvided: rows.filter(row => row.hasComment).length,
    submissionSeconds: submissionTime(rows),
    uninterruptedWithoutCommentSeconds: submissionTime(rows.filter(row => row.answers[8] === uninterrupted && !row.hasComment)),
  };
}

function supersededSnapshots(workbooks, filenames) {
  const snapshots = workbooks.map(([headers, ...rows], index) => {
    const id = basename(filenames[index] ?? "").match(/^(\d+)_按文本_/u)?.[1];
    if (!id || headers?.some(header => formCode.test(String(header)))) return null;
    const counts = new Map();
    for (const row of rows) {
      const key = JSON.stringify(row);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return { id, headers: JSON.stringify(headers), counts, size: rows.length };
  });
  return snapshots.flatMap((snapshot, index) => snapshot && snapshots.some(other =>
    other && other.id === snapshot.id && other.headers === snapshot.headers && other.size > snapshot.size &&
    [...snapshot.counts].every(([row, count]) => (other.counts.get(row) ?? 0) >= count)) ? [index + 1] : []);
}

export function summarizeExports(workbooks, study, { filenames = [] } = {}) {
  if (study && !Array.isArray(study.forms)) throw Error("Provide the study.json generated for this Wenjuanxing batch");
  const groups = new Map(study?.forms.map(form => [form.code, new Map()]));
  const unassigned = [];
  const supersededExports = supersededSnapshots(workbooks, filenames);
  let duplicateCopies = 0;
  for (const [exportIndex, workbook] of workbooks.entries()) {
    if (supersededExports.includes(exportIndex + 1)) continue;
    try {
      const [headers, ...rows] = workbook;
      const columns = exportColumns(headers ?? []);
      const form = study && formCode.test(columns.optionalHeader) ? identifyForm(study, columns.optionalHeader) : undefined;
      const local = [];
      for (const [i, row] of rows.entries()) {
        const response = readResponse(row, columns, i + 2);
        const { serial, seconds, answers, hasComment } = response;
        if (!serial && seconds === null && !answers.some(Boolean) && !hasComment) continue;
        if (!form) {
          local.push(response);
          continue;
        }
        if (!/^\d+$/u.test(serial)) throw Error(`Row ${i + 2}: keep the original response serial number for deduplication`);
        const group = groups.get(form.code);
        const previous = group.get(serial);
        if (!previous) group.set(serial, response);
        else if (JSON.stringify(previous) === JSON.stringify(response)) duplicateCopies++;
        else throw Error(`Row ${i + 2}: conflicting copies of a reply in this form`);
      }
      if (!form) unassigned.push({ export: exportIndex + 1, ...summarize(local) });
    } catch (error) {
      throw Error(`Export ${exportIndex + 1}: ${error.message}`);
    }
  }
  return {
    studyId: study?.studyId ?? null, format: study?.format ?? null, duplicateCopies,
    forms: (study?.forms ?? []).map(({ code, condition }) => ({ code, condition, ...summarize([...groups.get(code).values()]) })),
    unassigned, supersededExports,
  };
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { study: { type: "string" } },
  });
  if (!positionals.length || positionals.some(path => extname(path).toLowerCase() !== ".xlsx")) {
    throw Error("Usage: node evals/wjx/results.mjs [--study study.json] export.xlsx [more-export.xlsx ...]");
  }
  let readSheet;
  try {
    ({ readSheet } = await import("read-excel-file/universal"));
  } catch (error) {
    if (error.code === "ERR_MODULE_NOT_FOUND") throw Error("Install the local XLSX reader with npm ci --prefix evals/wjx");
    throw error;
  }
  const study = values.study ? JSON.parse(await readFile(values.study, "utf8")) : undefined;
  const workbooks = [];
  for (const [index, path] of positionals.entries()) {
    try {
      workbooks.push(await readSheet(await readFile(path)));
    } catch {
      throw Error(`Export ${index + 1}: could not read the first worksheet as XLSX`);
    }
  }
  console.log(JSON.stringify(summarizeExports(workbooks, study, { filenames: positionals }), null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
