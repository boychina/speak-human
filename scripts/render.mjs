import { constants } from "node:fs";
import { readFile, mkdir, lstat, open, unlink } from "node:fs/promises";
import { resolve, join } from "node:path";
import { parseArgs } from "node:util";
import { inspectReader, readingBudget, renderHtml, renderMarkdown, renderEvidence } from "./core.mjs";

const usage = "Usage: node scripts/render.mjs model.json --source source.txt (--check | --out new-output-dir)";

function options(args) {
  const { values, positionals, tokens } = parseArgs({
    args,
    allowPositionals: true,
    tokens: true,
    options: { source: { type: "string" }, out: { type: "string" }, check: { type: "boolean" } },
  });
  const flags = tokens.filter(token => token.kind === "option").map(token => token.name);
  if (positionals.length !== 1 || !positionals[0] || !values.source ||
      (values.check ? values.out !== undefined : !values.out) ||
      flags.length !== new Set(flags).size) throw Error(usage);
  return { modelPath: positionals[0], ...values };
}

async function readInput(path, limitMiB) {
  const limit = limitMiB * 1024 ** 2;
  const handle = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw Error("expected a regular file");
    if (stat.size > limit) throw Error(`input exceeds the ${limitMiB} MiB limit`);

    const chunks = [];
    let total = 0;
    // Stream at most one byte beyond the limit if the file grows after stat().
    for await (const chunk of handle.createReadStream({ end: limit, autoClose: false })) {
      total += chunk.length;
      if (total > limit) throw Error(`input exceeds the ${limitMiB} MiB limit`);
      chunks.push(chunk);
    }
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, total));
    } catch {
      throw Error("expected valid UTF-8 text");
    }
  } finally {
    await handle.close();
  }
}

async function writeReports(directory, reports) {
  const paths = reports.map(([name]) => join(directory, name));
  await mkdir(directory, { recursive: true });
  for (const path of paths) {
    const exists = await lstat(path).then(() => true, error => {
      if (error.code === "ENOENT") return false;
      throw error;
    });
    if (exists) throw Error("Refusing to overwrite " + path);
  }

  const created = [];
  try {
    for (const [i, path] of paths.entries()) {
      const file = await open(path, "wx");
      created.push(path);
      try {
        await file.writeFile(reports[i][1], "utf8");
      } finally {
        await file.close();
      }
    }
  } catch (error) {
    const cleanup = await Promise.allSettled(created.map(path => unlink(path)));
    if (cleanup.some(result => result.status === "rejected")) {
      throw Error(`${error.message}; failed to remove incomplete outputs in ${directory}`);
    }
    if (error.code === "EEXIST") throw Error("Refusing to overwrite " + error.path);
    throw error;
  }
  return paths;
}

function validationFailure(groups, check) {
  const diagnostics = Object.entries(groups).flatMap(([stage, errors]) => errors.map(error => {
    const split = error.indexOf(":");
    return { stage, path: error.slice(0, split), message: error.slice(split + 1).trim() };
  }));
  if (!check) {
    const errors = diagnostics.map(({ stage, path, message }) => `[${stage}] ${path}: ${message}`);
    throw Error("Validation failed:\n" + errors.join("\n"));
  }
  console.log(JSON.stringify({
    structuralValidation: groups.structure.length ? "failed" : "passed",
    qualityValidation: "failed",
    diagnostics,
  }));
  process.exitCode = 1;
}

async function main() {
  const args = options(process.argv.slice(2));
  const inputs = await Promise.allSettled([readInput(args.modelPath, 4), readInput(args.source, 32)]);
  const readErrors = inputs.flatMap((result, index) => result.status === "rejected" ?
    [`${index === 0 ? "model" : "sourceText"}: ${result.reason.message}`] : []);
  if (readErrors.length) return validationFailure({ structure: readErrors, budget: [], semantic: [] }, args.check);
  const [{ value: raw }, { value: source }] = inputs;
  let model;
  try {
    model = JSON.parse(raw);
  } catch {
    return validationFailure({ structure: ["model: expected valid JSON"], budget: [], semantic: [] }, args.check);
  }
  const findings = inspectReader(model, source);
  if (Object.values(findings).some(group => group.length)) return validationFailure(findings, args.check);

  const summary = {
    structuralValidation: "passed",
    qualityValidation: "passed",
    semanticReview: model.audit.status,
    readingBudget: readingBudget(model),
  };
  if (args.check) {
    console.log(JSON.stringify(summary));
    return;
  }
  const template = await readFile(new URL("../templates/report.html", import.meta.url), "utf8");
  const files = await writeReports(resolve(args.out), [
    ["report.html", renderHtml(model, template)],
    ["report.md", renderMarkdown(model)],
    ["evidence.md", renderEvidence(model)],
  ]);
  console.log(JSON.stringify({ files, ...summary }));
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
