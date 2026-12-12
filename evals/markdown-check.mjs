import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { chromium } from "playwright";
import { renderEvidence, renderMarkdown, validate } from "../scripts/core.mjs";
import { regressionCases } from "./regression.mjs";

const run = promisify(execFile);
const origin = "https://reader-markdown.test";
const sourceLink = /\[(\d+)\]\(((?:evidence\.md)?#src-[a-z0-9-]+)\)/gu;

async function convert(directory, filename, markdown) {
  const path = join(directory, filename);
  await writeFile(path, markdown);
  const { stdout } = await run("pandoc", ["-f", "gfm", "-t", "html", path]);
  return `<!doctype html><meta charset="utf-8">${stdout}`;
}

async function verifyLinks(page, markdown, filename) {
  const selector = filename === "report.md" ? 'a[href^="evidence.md#src-"]' : 'a[href^="#src-"]';
  const expected = Array.from(markdown.matchAll(sourceLink), ([, number, href]) => [href, number]);
  const rendered = await page.locator(selector).evaluateAll(links => links.map(link => [
    link.getAttribute("href"), link.textContent.trim(),
  ]));
  assert.deepEqual(rendered, expected, filename);
  if (filename === "report.md") {
    assert.ok(rendered.length, "Report lost all numbered source links");
    assert.equal(await page.locator('a[href="evidence.md"]').count(), 1);
  }
  return rendered;
}

async function verifyPair(page, documents, directory, model) {
  const report = renderMarkdown(model);
  const evidence = renderEvidence(model);
  const [reportHtml, evidenceHtml] = await Promise.all([
    convert(directory, "report.md", report),
    convert(directory, "evidence.md", evidence),
  ]);
  documents.set("/report.md", reportHtml);
  documents.set("/evidence.md", evidenceHtml);

  await page.goto(`${origin}/report.md`);
  const reportLinks = await verifyLinks(page, report, "report.md");
  await page.goto(`${origin}/evidence.md`);
  const evidenceLinks = await verifyLinks(page, evidence, "evidence.md");
  const anchors = model.anchors.map(({ id }, index) => [`src-${id}`, String(index + 1)]);
  const targets = await page.locator('[id^="src-"]').evaluateAll(elements => elements.map(element => [
    element.id, element.localName, element.hasAttribute("href"),
  ]));
  assert.deepEqual(targets, anchors.map(([id]) => [id, "a", false]), "Source anchor IDs and order");
  const numbers = new Map(anchors);
  const links = [...reportLinks, ...evidenceLinks];
  for (const [href, number] of links) {
    assert.equal(numbers.get(href.split("#")[1]), number, href);
  }
  return links.length;
}

async function verifyNavigation(page) {
  const fragment = "#src-collision-1";
  await page.goto(`${origin}/report.md`);
  await page.locator(`a[href="evidence.md${fragment}"]`).first().click();
  await page.waitForURL(`${origin}/evidence.md${fragment}`);
  await page.locator(`a${fragment}:target`).waitFor({ state: "attached" });
  await page.goto(`${origin}/evidence.md`);
  await page.locator(`h3 a[href="${fragment}"]`).click();
  await page.waitForURL(`${origin}/evidence.md${fragment}`);
  await page.locator(`a${fragment}:target`).waitFor({ state: "attached" });
}

async function collisionSample() {
  const original = await readFile(new URL("../examples/model.json", import.meta.url), "utf8");
  const { anchors: [first] } = JSON.parse(original);
  const model = JSON.parse(original.replaceAll(JSON.stringify(first.id), '"collision-1"'));
  model.language = "en";
  model.diagrams[0].title = "Src Collision";
  model.diagrams[0].refs = ["collision-1"];
  const source = await readFile(new URL("../examples/before.md", import.meta.url), "utf8");
  assert.deepEqual(validate(model, source), []);
  return model;
}

async function main() {
  const [channel, ...extra] = process.argv.slice(2);
  if (extra.length || (channel && channel !== "chrome")) {
    throw Error("Usage: node evals/markdown-check.mjs [chrome]");
  }
  const [regressions, independent, collision] = await Promise.all([
    regressionCases(),
    readFile(new URL("./independent-materials.json", import.meta.url), "utf8"),
    collisionSample(),
  ]);
  const cases = [
    ...regressions.map(({ fixture, model }) => [`regression/${fixture.id}`, model]),
    ...Object.entries(JSON.parse(independent).cases).map(([id, { model }]) => [`study/${id}`, model]),
    ["legacy/collision", collision],
  ];
  const directory = await mkdtemp(join(tmpdir(), "reader-markdown-check-"));
  try {
    const browser = await chromium.launch({ channel });
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(8000);
      const documents = new Map();
      await page.route("**/*", route => {
        const url = new URL(route.request().url());
        const body = url.origin === origin && documents.get(url.pathname);
        return body ? route.fulfill({ contentType: "text/html; charset=utf-8", body }) : route.abort();
      });
      let linkCount = 0;
      for (const [id, model] of cases) {
        try {
          linkCount += await verifyPair(page, documents, directory, model);
        } catch (error) {
          throw Error(`${id}: Markdown verification failed`, { cause: error });
        }
      }
      await verifyNavigation(page);
      console.log(`GFM: ${cases.length} report and appendix pairs, ${linkCount} numbered links and two browser jumps passed`);
    } finally {
      await browser.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
