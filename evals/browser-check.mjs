import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { chromium, webkit } from "playwright";

const root = fileURLToPath(new URL("../", import.meta.url));
const run = promisify(execFile);
const engines = {
  chromium: () => chromium.launch(),
  webkit: () => webkit.launch(),
  chrome: () => chromium.launch({ channel: "chrome" }),
};

async function waitForEvidence(page, hash) {
  await page.waitForFunction(expected => {
    const target = document.querySelector("ol.evidence > li:target");
    if (location.hash !== expected || !target?.closest("details")?.open) return false;
    const box = target.getBoundingClientRect();
    return box.bottom > 0 && box.top < innerHeight;
  }, hash);
}

async function verifyReport(page, url, description) {
  await page.goto(url);
  const initial = await page.locator("main").evaluate(main => ({
    open: main.querySelectorAll("details[open]").length,
    width: document.documentElement.scrollWidth,
    viewport: innerWidth,
    references: Array.from(main.querySelectorAll("a.ref"), link => ({
      hash: link.hash,
      targets: link.hash.startsWith("#src-") ?
        Array.from(main.querySelectorAll("ol.evidence > li")).filter(item => "#" + item.id === link.hash).length : 0,
    })),
  }));
  assert.equal(initial.open, 0, description + ": evidence must start collapsed");
  assert.ok(initial.width <= initial.viewport, description + ": horizontal page overflow");
  assert.ok(initial.references.length > 0, description + ": no evidence links");
  for (const { hash, targets } of initial.references) {
    assert.equal(targets, 1, description + ": expected one evidence target for " + hash);
  }

  const link = page.locator("main .lede .ref").first();
  const hash = await link.getAttribute("href");
  await link.click();
  await waitForEvidence(page, hash);

  await page.goto("about:blank");
  const direct = initial.references.at(-1).hash;
  await page.goto(url + direct);
  await waitForEvidence(page, direct);
}

async function verifyPrint(page, url) {
  await page.goto(url);
  await page.locator("main .lede .ref").first().click();
  await page.evaluate(() => {
    const openSections = () => document.querySelectorAll("main details[open]").length;
    window.printState = { before: openSections(), total: document.querySelectorAll("main details").length };
    window.addEventListener("beforeprint", () => { window.printState.during = openSections(); }, { once: true });
  });
  await page.pdf({ format: "A4" });
  const state = await page.evaluate(() => ({
    ...window.printState, after: document.querySelectorAll("main details[open]").length,
  }));
  assert.equal(state.before, 1, "one evidence section should be open before printing");
  assert.ok(state.total > state.before, "the print sample must include collapsed disclosures");
  assert.equal(state.during, state.total, "printing must show all disclosures");
  assert.equal(state.after, state.before, "printing must restore the reader's disclosure state");
}

async function checkBrowser(name, reports) {
  const browser = await engines[name]();
  try {
    for (const width of [320, 1280]) {
      const context = await browser.newContext({ viewport: { width, height: 850 } });
      try {
        // WebKit's offline emulation also rejects local file navigation on Linux.
        await context.route(/^https?:/u, route => route.abort("internetdisconnected"));
        const page = await context.newPage();
        const requests = [];
        const pageErrors = [];
        page.setDefaultTimeout(8000);
        context.on("request", request => {
          if (/^https?:/u.test(request.url())) requests.push(request.url());
        });
        page.on("pageerror", error => pageErrors.push(error.message));
        for (const { id, url } of reports) {
          const description = `${name} ${width}px ${id}`;
          try {
            await verifyReport(page, url, description);
          } catch (error) {
            throw Error(description + ": browser verification failed", { cause: error });
          }
        }
        if (width === 1280 && name !== "webkit") {
          await verifyPrint(page, reports[0].url);
          console.log(`${name}: A4 printing expanded disclosures and restored the open section`);
        }
        assert.deepEqual(requests, [], `${name} ${width}px made a network request`);
        assert.deepEqual(pageErrors, [], `${name} ${width}px had a page error`);
        console.log(`${name} ${width}px: ${reports.length} offline reports, evidence click and direct link passed`);
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}

async function main() {
  const [engine, ...extra] = process.argv.slice(2);
  if (extra.length || (engine && !Object.hasOwn(engines, engine))) {
    throw Error("Usage: node evals/browser-check.mjs [chromium|webkit|chrome]");
  }

  const out = await mkdtemp(join(tmpdir(), "reader-browser-check-"));
  try {
    const fixtures = join(out, "fixtures");
    const legacy = join(out, "legacy");
    await run(process.execPath, ["evals/regression.mjs", fixtures], { cwd: root });
    await run(process.execPath, [
      "scripts/render.mjs", "examples/model.json", "--source", "examples/before.md", "--out", legacy,
    ], { cwd: root });
    const makeReport = (id, dir) => ({ id, url: pathToFileURL(join(dir, "report.html")).href });
    const reports = [makeReport("legacy", legacy),
      ...(await readdir(fixtures)).sort().map(id => makeReport(id, join(fixtures, id)))];
    for (const name of engine ? [engine] : ["chromium", "webkit"]) await checkBrowser(name, reports);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
