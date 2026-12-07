import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import {readFile,mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {validate,readingBudget,renderHtml,renderMarkdown,renderEvidence} from "../scripts/core.mjs";
const read=p=>readFile(new URL(p,import.meta.url),"utf8");
const [raw,source,template]=await Promise.all([read("../examples/model.json"),read("../examples/before.md"),read("../templates/report.html")]);
const model=()=>JSON.parse(raw);
const invalid=fn=>{const m=model();fn(m);return validate(m,source)};
test("example validates and committed output is reproducible",async()=>{const m=model();assert.deepEqual(validate(m,source),[]);assert.equal(renderHtml(m,template),await read("../examples/after.html"));assert.equal(renderMarkdown(m),await read("../examples/after.md"));assert.equal(renderEvidence(m),await read("../examples/evidence.md"))});
test("fake quote, bad range, missing reference, duplicate ID and malformed model rejected",()=>{assert.ok(invalid(m=>m.anchors[0].quote="invented").length);assert.ok(invalid(m=>m.anchors[0].startLine=0).length);assert.ok(invalid(m=>m.overview.refs=["unknown"]).length);assert.ok(invalid(m=>m.anchors[1].id=m.anchors[0].id).length);assert.ok(validate(null,source).length)});
test("partial sources require a warning",()=>{assert.ok(invalid(m=>m.source.coverage="partial").length);const m=model();m.source.coverage="partial";m.source.note="Missing page";m.audit={status:"needs-review",notes:["Missing context"]};assert.deepEqual(validate(m,source),[]);assert.match(renderHtml(m,template),/Missing page/);assert.match(renderMarkdown(m),/Missing context/)});
test("invalid endpoints and duplicate positions rejected",()=>{assert.ok(invalid(m=>m.diagrams[0].edges[0].to="missing").length);assert.ok(invalid(m=>Object.assign(m.diagrams[0].nodes[1],{row:0,col:1})).length)});
test("diagrams optional, informational documents need no actions",()=>{const m=model();m.diagrams=[];m.actions=[];assert.deepEqual(validate(m,source),[]);assert.doesNotMatch(renderHtml(m,template),/<svg/);assert.doesNotMatch(renderMarkdown(m),/### 要做什么/)});
test("HTML escapes model content and authorizes only the local report script", () => {
  const m = model();
  m.title = "<script>alert(1)</script> [x](https://example.com)";
  const html = renderHtml(m, template);
  const md = renderMarkdown(m);
  const scripts = [...html.matchAll(/<script>([^]*?)<\/script>/gu)];
  assert.equal(scripts.length, 1);
  assert.doesNotMatch(scripts[0][1], /alert\(1\)/u);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/u);
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/u)[1];
  const expectedHash = createHash("sha256").update(scripts[0][1]).digest("base64");
  assert.equal(csp.split(";").map(value => value.trim()).find(value => value.startsWith("script-src ")),
    `script-src 'sha256-${expectedHash}'`);
  assert.match(csp, /default-src 'none'/u);
  assert.doesNotMatch(md, /<script>/u);
  assert.ok(md.includes("\\[x\\]"));
});
test("evidence navigation opens collapsed quotes on click and direct links", () => {
  const html = renderHtml(model(), template);
  const script = html.match(/<script>([^]*?)<\/script>/u)[1];
  const listeners = new Map();
  const disclosure = { open: false };
  let scrolled = false;
  let focused = false;
  let returnLink;
  const quote = {
    matches: selector => selector === "ol.evidence > li",
    closest: () => disclosure,
    firstElementChild: { after: link => { returnLink = link; } },
    focus: () => { focused = true; },
    scrollIntoView: () => { scrolled = true; },
  };
  const location = { hash: "#src-purpose" };
  runInNewContext(script, {
    document: {
      documentElement: { lang: "zh-CN" },
      createElement: () => ({}),
      getElementById: id => id === "src-purpose" ? quote : null,
      addEventListener: (type, handler) => listeners.set(type, handler),
    },
    window: { addEventListener: (type, handler) => listeners.set(type, handler) },
    location,
    requestAnimationFrame: callback => callback(),
  });
  assert.equal(disclosure.open, true);
  assert.equal(scrolled, true);
  assert.equal(focused, true);

  disclosure.open = false;
  const event = { button: 0, target: { closest: () => ({ id: "ref-1", hash: "#src-purpose" }) } };
  listeners.get("click")({ ...event, metaKey: true });
  assert.equal(disclosure.open, false);
  focused = false;
  listeners.get("click")(event);
  assert.equal(disclosure.open, true);
  assert.equal(focused, true);
  assert.equal(returnLink.href, "#ref-1");

  disclosure.open = false;
  location.hash = "#src-missing";
  listeners.get("hashchange")();
  assert.equal(disclosure.open, false);
});

test("printing reveals all disclosures and restores the reader's previous open sections", () => {
  const html = renderHtml(model(), template);
  const script = html.match(/<script>([^]*?)<\/script>/u)[1];
  const sections = [{ open: true }, { open: false }, { open: false }];
  const listeners = new Map();
  runInNewContext(script, {
    document: {
      documentElement: { lang: "zh-CN" },
      createElement: () => ({}),
      addEventListener() {},
      querySelectorAll(selector) {
        assert.equal(selector, "main details:not([open])");
        return sections.filter(section => !section.open);
      },
    },
    window: { addEventListener: (type, handler) => listeners.set(type, handler) },
    location: { hash: "" },
  });

  listeners.get("beforeprint")();
  listeners.get("beforeprint")();
  assert.deepEqual(sections.map(section => section.open), [true, true, true]);
  listeners.get("afterprint")();
  listeners.get("afterprint")();
  assert.deepEqual(sections.map(section => section.open), [true, false, false]);
});

test("bar and comparison render with source data and reject invalid values",()=>{const m=model(),refs=["scope"];m.diagrams=[{type:"bars",title:"示意数据",refs,unit:"个",items:[{label:"A",value:2,refs},{label:"B",value:3,refs}]},{type:"comparison",title:"示意对比",refs,columns:["对象","数量"],rows:[{cells:["A","2"],refs}]}];assert.deepEqual(validate(m,source),[]);assert.match(renderHtml(m,template),/<table>/);assert.match(renderMarkdown(m),/\| A \| 2 \|/);m.diagrams[0].items[0].value=-1;assert.ok(validate(m,source).length)});
test("CLI writes both files and refuses overwrite",async()=>{const out=await mkdtemp(join(tmpdir(),"speak-human-"));try{const root=fileURLToPath(new URL("../",import.meta.url)),args=["scripts/render.mjs","examples/model.json","--source","examples/before.md","--out",out];const first=spawnSync(process.execPath,args,{cwd:root,encoding:"utf8"});assert.equal(first.status,0,first.stderr);assert.equal(await readFile(join(out,"report.html"),"utf8"),await read("../examples/after.html"));assert.equal(await readFile(join(out,"report.md"),"utf8"),await read("../examples/after.md"));assert.equal(await readFile(join(out,"evidence.md"),"utf8"),await read("../examples/evidence.md"));const second=spawnSync(process.execPath,args,{cwd:root,encoding:"utf8"});assert.notEqual(second.status,0);assert.match(second.stderr,/Refusing to overwrite/)}finally{await rm(out,{recursive:true,force:true})}});

test("brief budgets reject long or duplicated claims; detailed is opt-in",()=>{const m=model();assert.ok(readingBudget(m).main<=600);assert.ok(invalid(x=>x.overview.text="字".repeat(151)).some(e=>e.startsWith("quick:")));assert.ok(invalid(x=>x.keyPoints.push(x.keyPoints[0])).some(e=>e.includes("repeats")));assert.ok(invalid(x=>x.questions.push(...Array(4).fill(x.questions[0]))).some(e=>e.includes("at most")));assert.ok(invalid(x=>x.mode="unknown").length)});
test("appendix closed and markdown evidence separate",()=>{const m=model(),h=renderHtml(m,template),md=renderMarkdown(m),ev=renderEvidence(m);assert.doesNotMatch(h,/<details open>/);assert.match(h,/<details class="diagram-text">/);assert.doesNotMatch(md,/## 原文依据/);assert.match(md,/evidence\.md#src-/);assert.match(ev,/id="src-scope"/)});
test("decision priority and refs",()=>{const m=model();m.decisions=[{text:"账号模型？",proposal:"待定",owner:"产品",priority:"blocking",refs:["personal"]},{text:"状态范围？",proposal:"待定",owner:"人资",priority:"other",refs:["service"]}];assert.deepEqual(validate(m,source),[]);assert.match(renderMarkdown(m),/账号模型/);assert.doesNotMatch(renderMarkdown(m),/状态范围/);assert.match(renderEvidence(m),/状态范围/);m.decisions[0].refs=["missing"];assert.ok(validate(m,source).length)});
test("crop unused leading columns and retain edge label",()=>{const m=model();m.diagrams=[{type:"flow",title:"单列",refs:["personal"],nodes:[{id:"a",label:"甲",row:0,col:1,refs:["personal"]},{id:"b",label:"乙",row:1,col:1,refs:["service"]}],edges:[{from:"a",to:"b",label:"条件",refs:["service"]}]}];assert.deepEqual(validate(m,source),[]);assert.match(renderHtml(m,template),/viewBox="0 0 250 230"/);assert.match(renderMarkdown(m),/条件/)});

test("main budget counts comparison cells; detailed mode changes labels",()=>{const m=model();m.diagrams=[{type:"comparison",title:"比较",refs:["scope"],columns:["甲","乙"],rows:[{cells:["字".repeat(600),"乙"],refs:["scope"]}]}];assert.ok(validate(m,source).some(e=>e.startsWith("main:")));m.mode="detailed";assert.deepEqual(validate(m,source),[]);assert.doesNotMatch(renderHtml(m,template),/30 秒速览/);assert.doesNotMatch(renderMarkdown(m),/3 分钟看懂/)});
test("English budgets count words",()=>{const m=model();m.language="en";m.overview.text=Array(66).fill("word").join(" ");assert.ok(validate(m,source).some(e=>e.startsWith("quick:")));});

test("wide diagrams have a keyboard-scrollable viewport and a collapsed alternative", () => {
  const html = renderHtml(model(), template);
  assert.match(html, /class="diagram-scroll" tabindex="0" role="region" aria-labelledby="diagram-caption-0"[^>]*><svg/);
  assert.match(html, /<figcaption id="diagram-caption-0">/);
  assert.match(html, /<svg[^>]*style="--diagram-width:710px"/);
  assert.match(html, /<details class="diagram-text">/);
});

test("every Markdown evidence link resolves to an anchor in the shareable appendix", () => {
  const m = model();
  const report = renderMarkdown(m);
  const appendix = renderEvidence(m);
  const targets = [...(report + appendix).matchAll(/\]\((?:evidence\.md)?#(src-[a-z0-9-]+)\)/g)];
  assert.ok(targets.length > m.anchors.length);
  for (const [, id] of targets) assert.equal(appendix.split(`id="${id}"`).length - 1, 1, id);
});

test("Markdown appendix diagram headings cannot take a source fragment", () => {
  const m = model();
  m.language = "en";
  m.anchors[0].id = "collision-1";
  m.diagrams[0].title = "Src Collision";
  m.diagrams[0].refs = ["collision-1"];
  const appendix = renderEvidence(m);
  assert.match(appendix, /^### Diagram · Src Collision \[1\]\(#src-collision-1\)$/mu);
  assert.match(appendix, /<a id="src-collision-1"><\/a>/u);
});
