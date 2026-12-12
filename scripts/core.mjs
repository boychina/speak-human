import { createHash } from "node:crypto";
import { brevityErrors, readingBudget } from "./reading-budget.mjs";
import { evidenceRefs, statusLabel, validateReaderV2, visibleWarning } from "./reader-model.mjs";
import { diagramRelations, diagramTable } from "./diagram-content.mjs";

const reportScript = `(() => {
  const backToReading = document.createElement("a");
  backToReading.className = "evidence-return";
  backToReading.textContent = document.documentElement.lang === "zh-CN" ? "回到刚才的位置" : "Back to reading";
  const opaqueBlob = location.protocol === "blob:" && self.origin === "null";

  function restoreReference(reference) {
    const disclosure = reference.closest("details");
    if (disclosure) disclosure.open = true;
    reference.scrollIntoView({ block: "center", inline: "nearest" });
    reference.focus({ preventScroll: true });
    backToReading.remove();
  }

  function focusEvidence(target) {
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView();
  }

  function reveal(hash) {
    if (!hash.startsWith("#src-")) return;
    const target = document.getElementById(hash.slice(1));
    if (!target?.matches("ol.evidence > li")) return;
    const disclosure = target.closest("details");
    if (!disclosure) return;
    disclosure.open = true;
    return target;
  }

  document.addEventListener("click", event => {
    if (event.defaultPrevented || event.button !== 0 ||
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.("a.ref, a.evidence-return");
    if (!link) return;
    if (link === backToReading) {
      if (opaqueBlob) {
        event.preventDefault();
        restoreReference(document.getElementById(link.hash.slice(1)));
      }
      return;
    }
    const target = reveal(link.hash);
    if (!target) return;
    backToReading.href = "#" + link.id;
    target.firstElementChild.after(backToReading);
    if (opaqueBlob) {
      // An opaque sandbox cannot navigate to a fragment of its blob URL.
      event.preventDefault();
      focusEvidence(target);
    } else if (link.hash === location.hash) {
      // Reopening the same fragment does not dispatch a hashchange.
      focusEvidence(target);
    }
  });

  function followHash() {
    const target = reveal(location.hash);
    if (target) requestAnimationFrame(() => focusEvidence(target));
    if (location.hash.startsWith("#ref-")) {
      const reference = document.getElementById(location.hash.slice(1));
      if (reference?.matches("a.ref")) requestAnimationFrame(() => restoreReference(reference));
    }
  }

  window.addEventListener("hashchange", followHash);
  followHash();

  let closedBeforePrint;
  window.addEventListener("beforeprint", () => {
    if (closedBeforePrint) return;
    closedBeforePrint = document.querySelectorAll("main details:not([open])");
    for (const section of closedBeforePrint) section.open = true;
  });
  window.addEventListener("afterprint", () => {
    if (!closedBeforePrint) return;
    for (const section of closedBeforePrint) section.open = false;
    closedBeforePrint = undefined;
  });
})();`;
const reportScriptHash = createHash("sha256").update(reportScript).digest("base64");

function normalize(s){return s.replace(/\r\n?/g,"\n").replace(/\s+/gu," ").trim()}

function inspectReader(m, sourceText) {
  const structure = [];
  const semantic = [];
  const bad = (path, message) => structure.push(`${path}: ${message}`);
  const semanticFailure = (path, message) => semantic.push(`${path}: ${message}`);
  const obj=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
  const str=(x,p)=>{if(typeof x!=="string"||!x.trim()){bad(p,"expected non-empty string");return false}return true};
  const arr=(x,p)=>{if(!Array.isArray(x)){bad(p,"expected array");return []}return x};
  const id=(x,p)=>{if(typeof x!=="string"||!/^[a-z][a-z0-9-]{0,39}$/.test(x)){bad(p,"invalid ID");return false}return true};
  if (!obj(m)) return { structure: ["model: expected object"], budget: [], semantic };
  if(![1,2].includes(m.version))bad("version","expected 1 or 2");
  str(m.title,"title");
  if(!["zh-CN","en"].includes(m.language))bad("language","expected zh-CN or en");
  if(!obj(m.source))bad("source","expected object");
  else {str(m.source.name,"source.name");if(!["complete","partial"].includes(m.source.coverage))bad("source.coverage","invalid coverage");if(m.source.coverage==="partial")str(m.source.note,"source.note")}
  if(!obj(m.reader))bad("reader","expected object");
  else {str(m.reader.role,"reader.role");str(m.reader.goal,"reader.goal")}
  if(!obj(m.audit))bad("audit","expected object");
  else {if(!["reviewed","needs-review"].includes(m.audit.status))bad("audit.status","invalid status");const notes=arr(m.audit.notes,"audit.notes");notes.forEach((x,i)=>str(x,`audit.notes[${i}]`));if(m.audit.status==="needs-review"&&!notes.length)bad("audit.notes","explain remaining risk");if(m.source?.coverage==="partial"&&m.audit.status!=="needs-review")bad("audit.status","partial source must be needs-review")}
  if(typeof sourceText!=="string"||!sourceText.trim())bad("sourceText","non-empty source text required for quote verification");
  const lines=typeof sourceText==="string"?sourceText.replace(/\r\n?/g,"\n").split("\n"):[];
  const anchors=new Set();
  const aa=arr(m.anchors,"anchors");
  aa.forEach((a,i)=>{const p=`anchors[${i}]`;if(!obj(a)){bad(p,"expected object");return}if(id(a.id,p+".id")){if(anchors.has(a.id))bad(p+".id","duplicate");anchors.add(a.id)}str(a.location,p+".location");
    if(!Number.isInteger(a.startLine)||!Number.isInteger(a.endLine)||a.startLine<1||a.endLine<a.startLine||a.endLine>lines.length)bad(p,"invalid 1-based source line range");
    else if(str(a.quote,p+".quote")&&!normalize(lines.slice(a.startLine-1,a.endLine).join("\n")).includes(normalize(a.quote)))bad(p+".quote","quote not found in declared source lines");
  });
  const refs=(x,p)=>{const a=arr(x,p);if(!a.length)bad(p,"source reference required");if(new Set(a).size!==a.length)bad(p,"duplicate reference");a.forEach(v=>{if(typeof v!=="string")bad(p,"anchor IDs must be strings");else if(!anchors.has(v))bad(p,`unknown anchor ${v}`)})};
  const claim=(c,p)=>{if(!obj(c)){bad(p,"expected object");return}str(c.text,p+".text");if(!["stated","inferred"].includes(c.kind))bad(p+".kind","expected stated or inferred");refs(c.refs,p+".refs")};
  claim(m.overview,"overview");
  for(const k of ["keyPoints","actions","details","risks"]){arr(m[k],k).forEach((c,i)=>claim(c,`${k}[${i}]`))}
  arr(m.questions,"questions").forEach((q,i)=>{const p=`questions[${i}]`;if(!obj(q)){bad(p,"expected object");return}str(q.text,p+".text");str(q.why,p+".why");refs(q.refs,p+".refs")});
  if(m.decisions!==undefined)arr(m.decisions,"decisions").forEach((d,i)=>{const p=`decisions[${i}]`;if(!obj(d)){bad(p,"expected object");return}str(d.text,p+".text");str(d.proposal,p+".proposal");str(d.owner,p+".owner");if(!["blocking","other"].includes(d.priority))bad(p+".priority","invalid priority");refs(d.refs,p+".refs")});
  const diagrams=arr(m.diagrams,"diagrams");if(diagrams.length>2)bad("diagrams","at most two diagrams");
  diagrams.forEach((d,i)=>{const p=`diagrams[${i}]`;if(!obj(d)){bad(p,"expected object");return}str(d.title,p+".title");refs(d.refs,p+".refs");
    if(!["flow","relationship","hierarchy","timeline","bars","comparison"].includes(d.type)){bad(p+".type","unsupported type");return}
    if(d.type==="comparison"){
      const cols=arr(d.columns,p+".columns");if(cols.length<2||cols.length>4)bad(p+".columns","expected 2–4 columns");cols.forEach((x,j)=>str(x,`${p}.columns[${j}]`));
      const rows=arr(d.rows,p+".rows");if(!rows.length||rows.length>8)bad(p+".rows","expected 1–8 rows");rows.forEach((r,j)=>{const q=`${p}.rows[${j}]`;if(!obj(r)){bad(q,"expected object");return}const cells=arr(r.cells,q+".cells");if(cells.length!==cols.length)bad(q+".cells","wrong column count");cells.forEach((x,k)=>str(x,`${q}.cells[${k}]`));refs(r.refs,q+".refs")});return
    }
    if(d.type==="bars"){
      str(d.unit,p+".unit");const items=arr(d.items,p+".items");if(items.length<2||items.length>5)bad(p+".items","expected 2–5 items");items.forEach((n,j)=>{const q=`${p}.items[${j}]`;if(!obj(n)){bad(q,"expected object");return}str(n.label,q+".label");if(typeof n.value!=="number"||!Number.isFinite(n.value)||n.value<0)bad(q+".value","expected finite nonnegative number");refs(n.refs,q+".refs")});return
    }
    const nodes=arr(d.nodes,p+".nodes"), edges=arr(d.edges,p+".edges"), ns=new Map(), cells=new Set();
    if(nodes.length<2||nodes.length>5)bad(p+".nodes","expected 2–5 nodes");
    if(edges.length>8||!edges.length)bad(p+".edges","expected 1–8 edges");
    nodes.forEach((n,j)=>{const q=`${p}.nodes[${j}]`;if(!obj(n)){bad(q,"expected object");return}if(id(n.id,q+".id")){if(ns.has(n.id))bad(q+".id","duplicate");ns.set(n.id,n)}str(n.label,q+".label");if(typeof n.label==="string"&&Array.from(n.label).length>24)bad(q+".label","use short label");if(!Number.isInteger(n.row)||n.row<0||n.row>4||!Number.isInteger(n.col)||n.col<0||n.col>2)bad(q,"row 0–4 and col 0–2 required");const cell=`${n.row}:${n.col}`;if(cells.has(cell))bad(q,"overlapping nodes");cells.add(cell);refs(n.refs,q+".refs")});
    const edgeIds=new Set();
    edges.forEach((e,j)=>{const q=`${p}.edges[${j}]`;if(!obj(e)){bad(q,"expected object");return}const a=ns.get(e.from),b=ns.get(e.to);if(!a||!b||e.from===e.to)bad(q,"invalid endpoints");else {const key=[e.from,e.to].sort().join(":");if(edgeIds.has(key))bad(q,"duplicate or reverse edge; split bidirectional relations");edgeIds.add(key);
      if(d.type==="timeline"&&b.row<=a.row)bad(q,"timeline edges must move forward");
      for(const n of nodes){if(!obj(n)||n===a||n===b)continue;const ax=a.col*230,ay=a.row*105,bx=b.col*230,by=b.row*105,nx=n.col*230,ny=n.row*105;const dx=bx-ax,dy=by-ay,t=Math.max(0,Math.min(1,((nx-ax)*dx+(ny-ay)*dy)/(dx*dx+dy*dy)));if(Math.abs(ax+t*dx-nx)<110&&Math.abs(ay+t*dy-ny)<34)bad(q,"edge passes through unrelated node; change layout")}
    }if(e.label!==undefined){str(e.label,q+".label");if(typeof e.label==="string"&&Array.from(e.label).length>12)bad(q+".label","use short label")}refs(e.refs,q+".refs")});
  });
  if (m.version === 2) validateReaderV2(m, aa, refs, bad, semanticFailure);
  return { structure, budget: brevityErrors(m), semantic };
}

function validate(model, sourceText) {
  const { structure, budget, semantic } = inspectReader(model, sourceText);
  return [...structure, ...budget, ...semantic];
}

function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}

function escapeMd(text) {
  return String(text).replace(/\r\n?|\n/g, " ").trim()
    .replace(/[&<>]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[char]))
    .replace(/[\\`*_{}\[\]()#+.!|~$]/g, "\\$&")
    .replace(/^-/u, "\\-");
}

function labels(language){return language==="en"?{brand:"Speak Human!",quick:"30 seconds",understand:"3 minutes",deep:"Details on demand",key:"Key points",actions:"What to do",details:"Details and constraints",risks:"Risks",questions:"What the source does not explain",evidence:"Source evidence",inferred:"Inference",source:"Source",reader:"Reader",review:"Needs review",audit:"Agent review notes",scope:"Source coverage is partial",diagram:"Diagram",line:"lines",generated:"Source fidelity matters; the original remains authoritative.",goal:"Goal"}:{brand:"说人话！ · Speak Human",quick:"30 秒速览",understand:"3 分钟看懂",deep:"按需深入",key:"关键结论",actions:"要做什么",details:"细节与约束",risks:"风险",questions:"原文未说清楚的事",evidence:"原文依据",inferred:"推断",source:"原文",reader:"读者",review:"待复核",audit:"Agent 自检记录",scope:"原文仅部分可读",diagram:"图解",line:"行",generated:"如有冲突，以原文为准。",goal:"阅读目标"}}

function edgeMarkerCandidates({ x1, y1, x2, y2 }, nodeCenters) {
  // Keep the arrowhead visible in the narrow space between horizontal neighbors.
  const offset = y1 === y2 ? 14 : 0;
  return [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8].map(fraction => ({
    x: x1 + (x2 - x1) * fraction,
    y: y1 + (y2 - y1) * fraction - offset,
  })).filter(point => nodeCenters.every(node => {
    const dx = Math.max(0, Math.abs(point.x - node.x) - 104);
    const dy = Math.max(0, Math.abs(point.y - node.y) - 27);
    return Math.hypot(dx, dy) >= 10;
  }));
}

function edgeLabelCoversNode({ edge, labelX, labelY }, nodeCenters) {
  // Reserve one em per character plus space for the label's outline.
  const halfWidth = Array.from(edge.label).length * 6 + 2;
  return nodeCenters.some(({ x, y }) =>
    Math.abs(labelX - x) < 104 + halfWidth && labelY - 12 < y + 27 && labelY + 4 > y - 27);
}

const readerText = value => `<span data-reader-text>${escapeHtml(value)}</span>`;

function svgDiagram(d,index){
  const h=escapeHtml;
  const minCol=Math.min(...d.nodes.map(n=>n.col)),minRow=Math.min(...d.nodes.map(n=>n.row)),cols=Math.max(...d.nodes.map(n=>n.col))-minCol+1,rows=Math.max(...d.nodes.map(n=>n.row))-minRow+1,w=cols*230+20,hh=rows*105+20;
  const marker=`arrow-${index}`, pos=n=>({x:125+(n.col-minCol)*230,y:62+(n.row-minRow)*105});
  const lookup=new Map(d.nodes.map(n=>[n.id,n]));
  const labelGroups = new Map();
  const segments = d.edges.map(edge => {
    const a = pos(lookup.get(edge.from));
    const b = pos(lookup.get(edge.to));
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const scale = Math.min(dx === 0 ? Infinity : 104 / Math.abs(dx), dy === 0 ? Infinity : 27 / Math.abs(dy));
    const segment = {
      edge, x1: a.x + dx * scale, y1: a.y + dy * scale, x2: b.x - dx * scale, y2: b.y - dy * scale,
      labelX: (a.x + b.x) / 2, labelY: (a.y + b.y) / 2 - 5,
    };
    if (edge.label) {
      // Grid centres are integers. Equal sums identify an identical midpoint.
      const key = `${a.x + b.x}:${a.y + b.y}`;
      if (!labelGroups.has(key)) labelGroups.set(key, []);
      labelGroups.get(key).push(segment);
    }
    return segment;
  });
  const numberedEdges = [];
  const markers = new Map();
  const nodeCenters = d.nodes.map(pos);
  const setMarker = (segment, spot) => {
    numberedEdges.push(segment.edge);
    markers.set(segment, { ...spot, number: numberedEdges.length });
  };
  for (const group of labelGroups.values()) {
    // Edges with the same midpoint cannot share an endpoint. With five nodes there are at most two.
    if (group.length < 2) continue;
    const [first, second] = group;
    const firstCandidates = edgeMarkerCandidates(first, nodeCenters);
    const secondCandidates = edgeMarkerCandidates(second, nodeCenters);
    let bestDistance = 0;
    let pair;
    for (const a of firstCandidates) {
      for (const b of secondCandidates) {
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        if (distance > bestDistance) {
          bestDistance = distance;
          pair = [[first, a], [second, b]];
        }
      }
    }
    for (const [segment, spot] of pair ?? []) {
      setMarker(segment, spot);
    }
  }
  for (const segment of segments) {
    if (!segment.edge.label || markers.has(segment) || !edgeLabelCoversNode(segment, nodeCenters)) continue;
    const spot = edgeMarkerCandidates(segment, nodeCenters).find(candidate => [...markers.values()].every(marker =>
      Math.hypot(candidate.x - marker.x, candidate.y - marker.y) >= 20));
    if (spot) setMarker(segment, spot);
  }
  const edges = segments.map(segment => {
    const { edge, x1, y1, x2, y2, labelX, labelY } = segment;
    const path = `<path d="M${x1} ${y1} L${x2} ${y2}" stroke="currentColor" opacity=".65" stroke-width="1.5" fill="none" marker-end="url(#${marker})"/>`;
    const callout = markers.get(segment);
    if (callout) {
      const { x, y, number } = callout;
      return `${path}<circle cx="${x}" cy="${y}" r="9" fill="var(--bg)" stroke="currentColor"/><text x="${x}" y="${y+4}" text-anchor="middle" font-size="11" fill="currentColor">${number}</text>`;
    }
    const label = edge.label ? `<text x="${labelX}" y="${labelY}" text-anchor="middle" font-size="12" fill="currentColor" stroke="var(--bg)" stroke-width="3" paint-order="stroke" data-reader-text>${h(edge.label)}</text>` : "";
    return path + label;
  }).join("");
  const nodes = d.nodes.map(node => {
    const { x, y } = pos(node);
    const box = `<rect x="${x - 104}" y="${y - 27}" width="208" height="54" rx="8" fill="var(--panel)" stroke="var(--border)"/>`;
    const label = h(node.label);
    const text = Array.from(node.label).length > 12 ?
      `<foreignObject x="${x - 94}" y="${y - 27}" width="188" height="54"><div class="diagram-node-label" data-reader-text>${label}</div></foreignObject>` :
      `<text x="${x}" y="${y + 5}" font-size="15" fill="currentColor" text-anchor="middle" data-reader-text>${label}</text>`;
    return box + text;
  }).join("");
  const svg = `<svg viewBox="0 0 ${w} ${hh}" style="--diagram-width:${w}px" role="img" aria-label="${h(d.title)}"><title>${h(d.title)}</title><defs><marker id="${marker}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L8 4 L0 8 Z" fill="#64748b"/></marker></defs>${edges}${nodes}</svg>`;
  return { svg, numberedEdges };
}

function renderBars(diagram, refs) {
  const max = Math.max(...diagram.items.map(item => item.value));
  const rows = diagram.items.map(item => {
    const width = max === 0 ? 0 : 100 * (item.value / max);
    const value = `${readerText(item.value)} ${readerText(diagram.unit)} ${refs(item.refs)}`;
    return `<li>${readerText(item.label)}<span class="bar-value">${value}</span><svg aria-hidden="true" focusable="false" viewBox="0 0 100 1" preserveAspectRatio="none"><rect width="${width}" height="1" fill="currentColor"/></svg></li>`;
  });
  return `<ul class="bar-chart" role="list">${rows.join("")}</ul>`;
}

function readerLabels(m){
 const l=labels(m.language),en=m.language==="en";
 return {...l,...(m.version===2||m.mode==="detailed"?{quick:en?"Overview":"速览",understand:en?"Main explanation":"核心解读"}:{}),decision:en?"Decisions to make":"待拍板",other:en?"Other decisions":"其他待定事项",proposal:en?"Source proposal (not decided)":"原文建议（未定）",owner:en?"Decision owner":"拍板人",fallback:en?"Diagram text and sources":"图解文字与依据",appendix:en?"Details, evidence and review notes":"细节、依据与自检",more:en?"Open appendix":"查看附录",detailed:en?"Detailed reading":"详细模式",sourceRef:en?"Sources":"依据"};
}

function sourceRefs(m,html){
 const ns=new Map(m.anchors.map((a,i)=>[a.id,i+1]));
 const sourceLabel = m.version === 2 && m.language === "zh-CN" ? "原文依据" : "Source";
 let reference = 0;
 return r=>r.map(id=>html?`<a class="ref" id="ref-${++reference}" aria-label="${sourceLabel} ${ns.get(id)}" href="#src-${id}">${ns.get(id)}</a>`:`[${ns.get(id)}](evidence.md#src-${id})`).join(html?" ":"·");
}

function decisionFirst(model) {
  return model.version === 2 && ["requirements", "meeting-notes"].includes(model.documentType);
}

function reportLayout(model) {
  const decisions = model.decisions ?? [];
  const blocking = decisions.filter(decision => decision.priority === "blocking");
  const other = decisions.filter(decision => decision.priority === "other");
  const hasMain = [model.actions, model.risks, model.questions, model.diagrams, blocking].some(items => items.length > 0);
  const compact = model.version === 2 && model.mode !== "detailed" && !hasMain &&
    !decisions.length && !model.details.length && !model.conflicts?.length &&
    model.source.coverage === "complete" && model.audit.status === "reviewed";
  return { blocking, other, hasMain, compact };
}

function renderHtml(m,template){
 const h=escapeHtml,l=readerLabels(m),ref=sourceRefs(m,true),refs=r=>`<sup class="refs">${ref(r)}</sup>`;
 const cite = evidenceRefs(m);
 const tag = item => {
   const label = statusLabel(m, item);
   if (!label) return "";
   const emphasis = m.version === 2 && ["plan", "proposal", "conflicting"].includes(item.status);
   const style = emphasis ? ` tag-${item.status}` : "";
   return `<span class="tag${style}">${h(label)}</span> `;
 };
 const claim = item => `${tag(item)}${readerText(item.text)} ${refs(cite(item))}`;
 const modeReason = m.version === 2 && m.mode === "detailed" ? `<p class="meta" data-reader-text>${h(m.modeReason)}</p>` : "";
 const claimItems = items => `<ul>${items.map(item => `<li>${claim(item)}</li>`).join("")}</ul>`;
 const list=(title,items)=>items.length?`<section><h3>${h(title)}</h3>${claimItems(items)}</section>`:"";
 const decisionSep = m.version === 2 && m.language === "en" ? ": " : "：";
 const decisionItem = d => {
   const title = `${tag(d)}<strong data-reader-text>${h(d.text)}</strong> ${refs(cite(d))}`;
   const metadata = m.version === 2 ?
     `<div class="decision-fields"><span><b>${h(l.proposal)}</b>${decisionSep}${readerText(d.proposal)}</span> <span><b>${h(l.owner)}</b>${decisionSep}${readerText(d.owner)}</span></div>` :
     `<br><span class="decision-meta">${h(l.proposal)}${decisionSep}${readerText(d.proposal)} · ${h(l.owner)}${decisionSep}${readerText(d.owner)}</span>`;
   return `<li>${title}${metadata}</li>`;
 };
 const decisions = (title, items) => items.length ?
   `<section><h3>${h(title)}</h3><ul class="decisions">${items.map(decisionItem).join("")}</ul></section>` : "";
 const diagram=(d,i)=>{let body,desc="",legend="";
   if(d.type==="comparison") {
     const { columns, rows } = diagramTable(d);
     body=`<div class="table-wrap"><table><thead><tr>${columns.map(c=>`<th scope="col" data-reader-text>${h(c)}</th>`).join("")}<th scope="col">${h(l.sourceRef)}</th></tr></thead><tbody>${rows.map(r=>`<tr>${r.cells.map(c=>`<td data-reader-text>${h(c)}</td>`).join("")}<td>${refs(r.refs)}</td></tr>`).join("")}</tbody></table></div>`;
   } else if(d.type==="bars")body=renderBars(d,refs);
   else {
     const { svg, numberedEdges } = svgDiagram(d, i);
     body = svg;
     if (numberedEdges.length) {
       legend = `<ol class="edge-labels">${numberedEdges.map(edge => `<li>${readerText(edge.label)} ${refs(edge.refs)}</li>`).join("")}</ol>`;
     }
     desc = `<ul>${diagramRelations(d).map(e=>`<li>${h(e.from)} → ${h(e.to)}${e.label?`（${h(e.label)}）`:""} ${refs(e.refs)}</li>`).join("")}${d.nodes.map(n=>`<li>${h(n.label)} ${refs(n.refs)}</li>`).join("")}</ul>`;
   }
   const captionId = `diagram-caption-${i}`;
   if (desc) body = `<div class="diagram-scroll" tabindex="0" role="region" aria-labelledby="${captionId}">${body}</div>${legend}`;
   return `<figure><figcaption id="${captionId}">${tag(d)}${readerText(d.title)} ${refs(cite(d))}</figcaption>${body}${desc?`<details class="diagram-text"><summary>${h(l.fallback)}</summary>${desc}</details>`:""}</figure>`;
 };
 const { blocking, other, hasMain, compact } = reportLayout(m);
 const heading = `<h1 data-reader-text>${h(m.title)}</h1><p class="meta">${h(l.source)}: ${readerText(m.source.name)}${m.mode==="detailed"?` · ${h(l.detailed)}`:""}</p>`;
 const overview = `<p class="lede">${claim(m.overview)}</p>`;
 const evidence = `<details><summary>${h(l.evidence)} (${m.anchors.length})</summary><ol class="evidence">${m.anchors.map((a,i)=>`<li id="src-${a.id}"><strong>[${i+1}] ${h(a.location)} · ${h(l.line)} ${a.startLine}–${a.endLine}</strong><blockquote>${h(a.quote)}</blockquote></li>`).join("")}</ol></details>`;
 const auditNotes = m.audit.notes.length ? `<details><summary>${h(l.audit)}</summary><ul>${m.audit.notes.map(n=>`<li>${h(n)}</li>`).join("")}</ul></details>` : "";
 const fillTemplate = body => {
   const vars = {
     LANG: m.language, TITLE: h(m.title), BODY: body,
     REPORT_SCRIPT: reportScript, REPORT_SCRIPT_HASH: reportScriptHash,
   };
   return template.replace(/\{\{(LANG|TITLE|BODY|REPORT_SCRIPT|REPORT_SCRIPT_HASH)\}\}/g, (_, key) => vars[key]);
 };
 if (compact) return fillTemplate(`<header>${heading}</header>
<div class="level" data-reader-quick>${overview}${m.keyPoints.length ? claimItems(m.keyPoints) : ""}</div>
<div class="level">${evidence}${auditNotes}</div>`);

 const graphics = m.diagrams.map(diagram).join("");
 const pending = decisions(l.decision, blocking);
 const primary = decisionFirst(m) ? pending + graphics : graphics + pending;
 const { sourceNote, auditNote } = visibleWarning(m);
 const partialWarning = m.version === 2 && sourceNote;
 const reviewNote = auditNote ? `<p>${partialWarning ? `<strong>${h(l.review)}</strong> ` : ""}${readerText(auditNote)}</p>` : "";
 const warning = m.audit.status === "needs-review" ?
   `<aside class="warning"><strong>${h(partialWarning ? l.scope : l.review)}</strong>${sourceNote ? `<p>${partialWarning ? "" : h(l.scope) + ": "}${readerText(sourceNote)}</p>` : ""}${reviewNote}</aside>` : "";
 const body=`<header><p class="brand">${h(l.brand)}</p>${heading}${modeReason}</header>${m.version === 2 ? "" : warning}
<section class="level" data-reader-quick><p class="eyebrow">${h(l.quick)}</p>${overview}${list(l.key,m.keyPoints)}</section>${m.version === 2 ? warning : ""}
${hasMain?`<section class="level"><h2>${h(l.understand)}</h2>${primary}${list(l.actions,m.actions)}${list(l.risks,m.risks)}${m.questions.length?`<section><h3>${h(l.questions)}</h3><ul>${m.questions.map(q=>`<li>${readerText(q.text)} — ${readerText(q.why)} ${refs(q.refs)}</li>`).join("")}</ul></section>`:""}</section>`:""}
<section class="level"><h2>${h(l.deep)}</h2>${m.details.length||other.length?`<details><summary>${h(l.details)} (${m.details.length+other.length})</summary>${list(l.details,m.details)}${decisions(l.other,other)}</details>`:""}${evidence}${auditNotes}</section><footer>${h(l.generated)}</footer>`;
 return fillTemplate(body);
}

function markdownStatus(model, item) {
  const label = statusLabel(model, item);
  return label ? `**${escapeMd(label)}**: ` : "";
}

function markdownDecision(model, labels, item, bold) {
  const text = escapeMd(item.text);
  const lead = bold ? `**${text}**` : text;
  const proposal = escapeMd(item.proposal);
  const owner = escapeMd(item.owner);
  const separator = model.language === "en" ? ": " : "：";
  const metadata = model.version === 2 ?
    ` — **${labels.proposal}**${separator}${proposal} · **${labels.owner}**${separator}${owner}` :
    `：${proposal}（${owner}；${labels.proposal}）`;
  return markdownStatus(model, item) + lead + metadata;
}

function markdownDiagramTable(diagram, labels, refs) {
  const table = diagramTable(diagram, labels.diagram);
  if (!table) return "";
  const headers = [...table.columns.map(escapeMd), labels.sourceRef];
  const alignment = headers.map((_, i) => diagram.type === "bars" && i === 1 ? "---:" : "---");
  const cellText = cell => typeof cell === "number" ? String(cell) : escapeMd(cell);
  const rows = table.rows.map(({ cells, refs: anchors }) => [...cells.map(cellText), refs(anchors)]);
  return [headers, alignment, ...rows].map(row => `| ${row.join(" | ")} |`).join("\n") + "\n\n";
}

function renderMarkdown(m){
 const e=escapeMd,l=readerLabels(m),refs=sourceRefs(m,false),cite=evidenceRefs(m);
 const claim = item => `${markdownStatus(m, item)}${e(item.text)} ${refs(cite(item))}`;
 const modeReason = m.version === 2 && m.mode === "detailed" ? `${e(m.modeReason)}\n\n` : "";
 const list=(t,a)=>a.length?`### ${t}\n\n${a.map(c=>`- ${claim(c)}`).join("\n")}\n\n`:"";
 const mermaidLabel=s=>Array.from(s).map(c=>/[^\p{L}\p{N} _-]/u.test(c)?`#${c.codePointAt(0)};`:c).join("");
 const diagrams=m.diagrams.map(d=>{let out=`### ${markdownStatus(m, d)}${e(d.title)} ${refs(cite(d))}\n\n`;
   const table = markdownDiagramTable(d, l, refs);
   if (table) return out + table;
   const ids=new Map(d.nodes.map((n,i)=>[n.id,`n${i}`]));out+="```mermaid\nflowchart TD\n"+d.nodes.map(n=>`  ${ids.get(n.id)}["${mermaidLabel(n.label)}"]`).join("\n")+"\n"+d.edges.map(x=>`  ${ids.get(x.from)} -->${x.label?`|"${mermaidLabel(x.label)}"|`:""} ${ids.get(x.to)}`).join("\n")+"\n```\n\n";
   return out}).join("");
 const { blocking, hasMain, compact } = reportLayout(m);
 if (compact) {
   const points = m.keyPoints.length ? m.keyPoints.map(item => `- ${claim(item)}`).join("\n") + "\n\n" : "";
   return `# ${e(m.title)}\n\n${l.source}: ${e(m.source.name)}\n\n${claim(m.overview)}\n\n${points}[${l.evidence}](evidence.md)\n`;
 }
 const { sourceNote, auditNote } = visibleWarning(m);
 const warning = m.audit.status !== "needs-review" ? "" : m.version === 2 ?
   `> **${sourceNote ? l.scope : l.review}** ${e(sourceNote ?? auditNote)}${sourceNote && auditNote ? `\n>\n> **${l.review}** ${e(auditNote)}` : ""}\n\n` :
   `> **${l.review}** ${sourceNote ? e(sourceNote) : ""} ${e(auditNote)}\n\n`;
 const decisions=blocking.length?`### ${l.decision}\n\n${blocking.map(d=>`- ${markdownDecision(m, l, d, true)} ${refs(cite(d))}`).join("\n")}\n\n`:"";
 const primary = decisionFirst(m) ? decisions + diagrams : diagrams + decisions;
 return `# ${e(m.title)}\n\n${l.source}: ${e(m.source.name)}${m.mode==="detailed"?` · ${l.detailed}`:""}\n\n${modeReason}${m.version === 2 ? "" : warning}## ${l.quick}\n\n${claim(m.overview)}\n\n${list(l.key,m.keyPoints)}${m.version === 2 ? warning : ""}${hasMain?`## ${l.understand}\n\n${primary}${list(l.actions,m.actions)}${list(l.risks,m.risks)}${m.questions.length?`### ${l.questions}\n\n${m.questions.map(q=>`- ${e(q.text)} — ${e(q.why)} ${refs(q.refs)}`).join("\n")}\n\n`:""}`:""}## ${l.deep}\n\n[${l.appendix}](evidence.md)\n\n${l.generated}\n`;
}

function renderEvidence(m){
 const cite = evidenceRefs(m);
 const e=escapeMd,l=readerLabels(m),ns=new Map(m.anchors.map((a,i)=>[a.id,i+1])),refs=r=>r.map(id=>`[${ns.get(id)}](#src-${id})`).join("·"),other=(m.decisions??[]).filter(d=>d.priority==="other");
 const diagrams = m.diagrams.map(d => {
   // Keep generated Markdown heading slugs outside the source fragment namespace.
   const heading = `### ${l.diagram} · ${markdownStatus(m, d)}${e(d.title)} ${refs(cite(d))}\n\n`;
   const table = markdownDiagramTable(d, l, refs);
   if (table) return heading + table;
   const relations = diagramRelations(d).map(edge =>
     `- ${e(edge.from)} → ${e(edge.to)}${edge.label ? `：${e(edge.label)}` : ""} ${refs(edge.refs)}`);
   const nodes = d.nodes.map(node => `- ${e(node.label)} ${refs(node.refs)}`);
   return heading + [...relations, ...nodes].join("\n") + "\n\n";
 }).join("");
 return `# ${l.appendix}\n\n${e(m.title)}\n\n${m.details.length?`## ${l.details}\n\n${m.details.map(c=>`- ${markdownStatus(m, c)}${e(c.text)} ${refs(cite(c))}`).join("\n")}\n\n`:""}${other.length?`## ${l.other}\n\n${other.map(d=>`- ${markdownDecision(m, l, d, false)} ${refs(cite(d))}`).join("\n")}\n\n`:""}${diagrams?`## ${l.fallback}\n\n${diagrams}`:""}## ${l.evidence}\n\n${m.anchors.map((a,i)=>`<a id="src-${a.id}"></a>\n- [${i+1}] ${e(a.location)} · ${l.line} ${a.startLine}–${a.endLine}: ${e(a.quote)}`).join("\n\n")}\n\n${m.audit.notes.length?`## ${l.audit}\n\n${m.audit.notes.map(n=>`- ${e(n)}`).join("\n")}\n\n`:""}${l.generated}\n`;
}

export { inspectReader, validate, readingBudget, renderHtml, renderMarkdown, renderEvidence };
