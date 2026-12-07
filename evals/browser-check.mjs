import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { chromium, webkit } from "playwright";
import { preparePilot } from "./pilot.mjs";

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

  const coveredNodes = await page.locator(".diagram-scroll svg").evaluateAll(diagrams => diagrams.flatMap(diagram => {
    const boxes = [...diagram.querySelectorAll(":scope > rect")].map(node => node.getBBox());
    const overlaps = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x &&
      a.y < b.y + b.height && a.y + a.height > b.y;
    return [...diagram.querySelectorAll(":scope > text[paint-order], :scope > circle")]
      .filter(label => boxes.some(box => overlaps(label.getBBox(), box)))
      .map(label => label.textContent || "numbered marker");
  }));
  assert.deepEqual(coveredNodes, [], description + ": arrow labels must clear the diagram nodes");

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

async function fillTask(page, condition) {
  await page.locator("#start").click();
  const frame = page.frameLocator("iframe");
  if (condition === "C") {
    const link = frame.locator("a.ref").first();
    const hash = await link.getAttribute("href");
    await link.click();
    const target = frame.locator(hash + ":focus");
    await target.waitFor({ state: "visible" });
    assert.ok(await target.evaluate(node => {
      const box = node.getBoundingClientRect();
      return node.closest("details").open && box.top < innerHeight && box.bottom > 0;
    }));
  } else {
    assert.ok((await frame.locator("pre").innerText()).trim().length > 0);
  }
  assert.equal(await page.locator("#answers").isVisible(), false);
  await page.locator("#begin").click();
  assert.equal(await page.locator("#answers").isVisible(), true);
  await page.locator("#answers textarea").first().fill("synthetic answer");
}

async function downloadFrom(page, selector) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator(selector).click(),
  ]);
  return JSON.parse(await readFile(await download.path(), "utf8"));
}

function verifyReply(reply, task) {
  assert.equal(reply.studyId, task.studyId);
  assert.equal(reply.group, task.group);
  assert.equal(reply.caseId, task.caseId);
  assert.equal(reply.participant, "synthetic-browser-check");
  assert.ok(reply.initialReadingSeconds > 0 && reply.initialReadingSeconds <= reply.seconds);
  assert.ok(Object.values(reply.answers).includes("synthetic answer"));
}

async function verifyTask(page, task) {
  await page.goto(task.url);
  await page.locator("#intro input").fill("synthetic-browser-check");
  await fillTask(page, task.condition);
  verifyReply(await downloadFrom(page, "#answers button"), task);
}

async function verifyPacket(page, { url, tasks }) {
  await page.goto(url);
  await page.locator("#intro input").fill("synthetic-browser-check");
  const received = [];
  const recordDownload = download => received.push(download.suggestedFilename());
  page.on("download", recordDownload);
  try {
    for (const [index, task] of tasks.entries()) {
      assert.equal(await page.locator("#progress").innerText(), `${index + 1} / ${tasks.length}`);
      assert.equal(await page.locator("#intro input").isVisible(), index === 0);
      await fillTask(page, task.condition);
      if (index === tasks.length - 1) break;
      await page.locator("#answers button").click();
      assert.equal(await page.locator("#complete").isVisible(), false);
    }
    assert.equal(received.length, 0);
    const full = await downloadFrom(page, "#answers button");
    assert.equal(received.length, 1);
    assert.equal(full.replies.length, tasks.length);
    full.replies.forEach((reply, index) => verifyReply(reply, tasks[index]));
    assert.deepEqual(await downloadFrom(page, "#save"), full);
  } finally {
    page.off("download", recordDownload);
  }
}

async function checkBrowser(name, reports, tasks, packet) {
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
        for (const task of tasks) {
          await verifyTask(page, task);
        }
        await verifyPacket(page, packet);
        if (width === 1280 && name !== "webkit") {
          await verifyPrint(page, reports[0].url);
          console.log(`${name}: A4 printing expanded disclosures and restored the open section`);
        }
        assert.deepEqual(requests, [], `${name} ${width}px made a network request`);
        assert.deepEqual(pageErrors, [], `${name} ${width}px had a page error`);
        console.log(`${name} ${width}px: ${reports.length} offline reports, ${tasks.length} timed tasks and one short packet passed`);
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
    const study = join(out, "study");
    await preparePilot(study);
    const { studyId, assignments } = JSON.parse(await readFile(join(study, "study.json"), "utf8"));
    const tasks = assignments.filter(row => row.caseId === "account-clarification").map(row => {
      const folder = `${String(row.order).padStart(2, "0")}-${row.caseId}`;
      const url = pathToFileURL(join(study, "reader-packets", row.group, folder, "task.html")).href;
      return { ...row, studyId, url };
    });
    const short = join(out, "short");
    await preparePilot(short, { short: true });
    const shortStudy = JSON.parse(await readFile(join(short, "study.json"), "utf8"));
    const packetGroup = shortStudy.blocks.find(block => block.language === "zh-CN").groups[0];
    const packet = {
      url: pathToFileURL(join(short, "reader-packets", packetGroup, "index.html")).href,
      tasks: shortStudy.assignments.filter(row => row.group === packetGroup).map(row => ({ ...row, studyId: shortStudy.studyId })),
    };
    for (const name of engine ? [engine] : ["chromium", "webkit"]) await checkBrowser(name, reports, tasks, packet);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
