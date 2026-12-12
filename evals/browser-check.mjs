import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { chromium, webkit } from "playwright";
import { preparePilot } from "./pilot.mjs";
import { countReadingUnits, readingBudget, readingEntries } from "../scripts/reading-budget.mjs";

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
    if (location.hash !== expected || !target?.closest("details")?.open || document.activeElement !== target) return false;
    const box = target.getBoundingClientRect();
    return box.bottom > 0 && box.top < innerHeight;
  }, hash);
}

const normalizedField = text => text.replace(/\s+/gu, " ").trim();

async function verifyReadingText(page, model, description) {
  const fields = await page.locator("main [data-reader-text]:visible").evaluateAll(elements => elements
    .filter(element => !element.closest("details:not([open])"))
    .map(element => ({
      text: element.textContent,
      quick: Boolean(element.closest("[data-reader-quick]")),
    })));
  const sortedFields = entries => entries.flatMap(({ text, quick }) =>
    typeof text === "string" && text.trim() ? [JSON.stringify([Boolean(quick), normalizedField(text)])] : []).sort();
  // Match each field, including its multiplicity, before comparing the totals.
  assert.deepEqual(sortedFields(fields), sortedFields(readingEntries(model)), description + ": default authored text differs");
  const units = fields.map(({ text, quick }) => ({ quick, count: countReadingUnits(text, model.language) }));
  const budget = readingBudget(model);
  assert.equal(units.reduce((sum, field) => sum + (field.quick ? field.count : 0), 0), budget.quick, description);
  assert.equal(units.reduce((sum, field) => sum + field.count, 0), budget.main, description);

  const clipped = await page.locator(".diagram-node-label").evaluateAll(labels => labels.filter(label => {
    const box = label.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(label);
    return [...range.getClientRects()].some(rect => rect.left < box.left - 1 || rect.right > box.right + 1 ||
      rect.top < box.top - 1 || rect.bottom > box.bottom + 1);
  }).map(label => label.textContent));
  assert.deepEqual(clipped, [], description + ": long node text must fit its diagram box");
}

async function verifyReport(page, { url, model }, description, touch) {
  await page.goto(url);
  await verifyReadingText(page, model, description);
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
  if (touch) {
    const small = await page.locator("main a.ref:visible").evaluateAll(links => links.flatMap(element => {
      const { width, height } = element.getBoundingClientRect();
      return width < 24 || height < 24 ? [{ href: element.hash, width, height }] : [];
    }));
    assert.deepEqual(small, [], description + ": reference touch targets must be at least 24 CSS pixels per side");
    await link.tap();
  } else {
    await link.click();
  }
  await waitForEvidence(page, hash);
  const back = page.locator(hash + " .evidence-return");
  if (touch) await back.tap();
  else await back.click();
  await page.waitForFunction(() => document.activeElement?.matches("main .lede a.ref"));
  assert.equal(await link.evaluate(element => element === document.activeElement), true, description);
  assert.ok(await link.evaluate(element => {
    const box = element.getBoundingClientRect();
    return box.bottom > 0 && box.top < innerHeight;
  }), description + ": the original reference must be in view after returning");

  await page.goto("about:blank");
  const direct = initial.references.at(-1).hash;
  await page.goto(url + direct);
  await waitForEvidence(page, direct);
  assert.equal(await page.locator(".evidence-return").count(), 0, description + ": direct links have no reading position to return to");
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

async function verifyDiagramReturn(page, url) {
  await page.goto("about:blank");
  await page.setContent('<iframe sandbox="allow-scripts" width="280" height="500"></iframe>');
  await page.evaluate(html => {
    document.querySelector("iframe").src = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  }, await readFile(fileURLToPath(url), "utf8"));
  const frame = page.frameLocator("iframe");
  const diagram = frame.locator("details.diagram-text").first();
  const summary = diagram.locator("summary");
  await summary.click();
  const reference = diagram.locator("a.ref").last();
  const hash = await reference.getAttribute("href");
  await reference.click();
  await frame.locator(hash + ":focus").waitFor();
  await summary.click();
  await frame.locator(hash + " .evidence-return").click();
  assert.ok(await reference.evaluate(link => document.activeElement === link));
  assert.ok(await reference.isVisible());
}

async function verifyKeyboardNavigation(page, url) {
  await page.goto(url);
  const reference = page.locator("main .lede .ref").last();
  await reference.focus();
  await page.keyboard.press("Enter");
  const hash = await reference.getAttribute("href");
  await waitForEvidence(page, hash);
  await page.keyboard.press("Tab");
  assert.ok(await page.locator(hash + " .evidence-return").evaluate(link => link.matches(":focus")));
  await page.keyboard.press("Enter");
  const id = await reference.getAttribute("id");
  await page.waitForFunction(expected => document.activeElement.id === expected, id);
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
    await target.locator(".evidence-return").click();
    assert.ok(await link.evaluate(element => element === document.activeElement));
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
      const touch = width === 320;
      const context = await browser.newContext({ viewport: { width, height: 850 }, hasTouch: touch, isMobile: touch });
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
        for (const report of reports) {
          const description = `${name} ${width}px ${report.id}`;
          try {
            await verifyReport(page, report, description, touch);
          } catch (error) {
            throw Error(description + ": browser verification failed", { cause: error });
          }
        }
        for (const task of tasks) {
          await verifyTask(page, task);
        }
        await verifyPacket(page, packet);
        await verifyDiagramReturn(page, reports[0].url);
        if (width === 1280) await verifyKeyboardNavigation(page, reports[0].url);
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

async function prepareLayoutSample(fixtures, out) {
  const fixture = join(fixtures, "account-clarification");
  const model = JSON.parse(await readFile(join(fixture, "model.json"), "utf8"));
  model.language = "en";
  model.mode = "detailed";
  model.modeReason = "Exercise long diagram labels and consecutive repeating units.";
  model.diagrams[0].nodes[0].label = "Retention threshold";
  model.diagrams[0].nodes[1].label = "W".repeat(23);
  const refs = [model.anchors[0].id];
  model.diagrams.push({
    id: "request-volumes", priority: "P1", status: "fact", type: "bars", title: "Synthetic volumes",
    refs, unit: "requests per day", items: [
      { label: "Scheduled", value: 8, refs },
      { label: "Manual", value: 3, refs },
    ],
  });
  const modelPath = join(out, "layout-model.json");
  const directory = join(out, "layout");
  await writeFile(modelPath, JSON.stringify(model));
  await run(process.execPath, [
    "scripts/render.mjs", modelPath, "--source", join(fixture, "original.md"), "--out", directory,
  ], { cwd: root });
  return { id: "layout", url: pathToFileURL(join(directory, "report.html")).href, model };
}

function trialDirectory(study, { group, order, caseId }) {
  return join(study, "reader-packets", group, `${String(order).padStart(2, "0")}-${caseId}`);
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
    const makeReport = async (id, dir, modelPath = join(dir, "model.json")) => ({
      id, url: pathToFileURL(join(dir, "report.html")).href,
      model: JSON.parse(await readFile(modelPath, "utf8")),
    });
    const reports = await Promise.all([
      makeReport("legacy", legacy, new URL("../examples/model.json", import.meta.url)),
      ...(await readdir(fixtures)).sort().map(id => makeReport(id, join(fixtures, id))),
      prepareLayoutSample(fixtures, out),
    ]);
    const study = join(out, "study");
    const materials = new URL("./independent-materials.json", import.meta.url);
    await preparePilot(study, { materials });
    const { studyId, assignments } = JSON.parse(await readFile(join(study, "study.json"), "utf8"));
    const { cases: independentCases } = JSON.parse(await readFile(materials, "utf8"));
    for (const row of assignments.filter(assignment => assignment.condition === "C")) {
      reports.push({
        id: `study/${row.caseId}`,
        url: pathToFileURL(join(trialDirectory(study, row), "read.html")).href,
        model: independentCases[row.caseId].model,
      });
    }
    const tasks = assignments.filter(row => row.caseId === "account-clarification").map(row => {
      const url = pathToFileURL(join(trialDirectory(study, row), "task.html")).href;
      return { ...row, studyId, url };
    });
    const short = join(out, "short");
    await preparePilot(short, { materials, short: true });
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
