function normalize(s){return s.replace(/\r\n?/g,"\n").replace(/\s+/gu," ").trim()}

function readingBudget(m){
  const count=s=>typeof s!=="string"?0:m.language==="en"?s.trim().split(/\s+/u).filter(Boolean).length:Array.from(s.replace(/\s/gu,"")).length;
  const items=x=>Array.isArray(x)?x:[];
  const sum=x=>x.reduce((n,s)=>n+count(s),0);
  const claims=k=>items(m[k]).map(c=>c?.text);
  const decisions=items(m.decisions).filter(d=>d?.priority==="blocking");
  const dtext=d=>[d?.title,...items(d?.columns),...items(d?.rows).flatMap(r=>items(r?.cells)),...items(d?.nodes).map(n=>n?.label),...items(d?.edges).map(e=>e?.label),d?.unit,...items(d?.items).flatMap(x=>[x?.label,String(x?.value??"")])];
  const quick=sum([m.overview?.text,...claims("keyPoints")]);
  const main=quick+sum([...claims("actions"),...claims("risks"),...items(m.questions).flatMap(q=>[q?.text,q?.why]),...decisions.flatMap(d=>[d.text,d.proposal,d.owner]),...items(m.diagrams).flatMap(dtext)]);
  const detailed=m.mode==="detailed", en=m.language==="en";
  return {quick,main,quickLimit:en?(detailed?120:65):(detailed?240:150),mainLimit:en?(detailed?650:260):(detailed?1500:600),itemLimit:en?(detailed?65:35):(detailed?120:65),unit:en?"words":"non-whitespace characters"};
}

function brevityErrors(m){
  const errs=[],b=readingBudget(m),a=x=>Array.isArray(x)?x:[];
  const detailed=m.mode==="detailed";
  const count=s=>typeof s!=="string"?0:m.language==="en"?s.trim().split(/\s+/u).filter(Boolean).length:Array.from(s.replace(/\s/gu,"")).length;
  if(m.mode!==undefined&&!["brief","detailed"].includes(m.mode))errs.push("mode: expected brief or detailed");
  if(b.quick>b.quickLimit)errs.push(`quick: ${b.quick}/${b.quickLimit} ${b.unit}; shorten overview and key points`);
  if(b.main>b.mainLimit)errs.push(`main: ${b.main}/${b.mainLimit} ${b.unit}; remove semantic repeats, move supporting detail to appendix`);
  const limits={keyPoints:detailed?5:3,actions:detailed?5:3,risks:detailed?5:3,questions:detailed?6:3};
  const seen=new Set();
  const check=(s,p)=>{if(typeof s!=="string")return;if(count(s)>b.itemLimit)errs.push(`${p}: exceeds ${b.itemLimit} ${b.unit}`);const normalized=s.toLowerCase().replace(/[\p{P}\p{S}\s]/gu,"");if(normalized){if(seen.has(normalized))errs.push(`${p}: repeats an earlier main claim`);seen.add(normalized)}};
  check(m.overview?.text,"overview.text");
  for(const k of Object.keys(limits)){
    const xs=a(m[k]);if(xs.length>limits[k])errs.push(`${k}: at most ${limits[k]} main items`);
    xs.forEach((x,i)=>{check(x?.text,`${k}[${i}].text`);if(k==="questions"&&count(x?.why)>b.itemLimit)errs.push(`${k}[${i}].why: shorten impact`)});
  }
  const ds=a(m.decisions).filter(x=>x?.priority==="blocking");
  if(ds.length>(detailed?12:6))errs.push("decisions: too many blocking decisions for this mode; use detailed only when needed and disclose why");
  ds.forEach((d,i)=>{check(d.text,`blocking decision ${i+1}`);if(count(d.proposal)>b.itemLimit||count(d.owner)>b.itemLimit)errs.push(`blocking decision ${i+1}: shorten proposal/owner`)});
  return errs;
}

function validate(m,sourceText){
  const errors=[], bad=(p,msg)=>errors.push(`${p}: ${msg}`);
  const obj=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
  const str=(x,p)=>{if(typeof x!=="string"||!x.trim()){bad(p,"expected non-empty string");return false}return true};
  const arr=(x,p)=>{if(!Array.isArray(x)){bad(p,"expected array");return []}return x};
  const id=(x,p)=>{if(typeof x!=="string"||!/^[a-z][a-z0-9-]{0,39}$/.test(x)){bad(p,"invalid ID");return false}return true};
  if(!obj(m))return ["model: expected object"];
  if(m.version!==1)bad("version","expected 1");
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
  const refs=(x,p)=>{const a=arr(x,p);if(!a.length)bad(p,"source reference required");if(new Set(a).size!==a.length)bad(p,"duplicate reference");a.forEach(v=>{if(typeof v!=="string"||!anchors.has(v))bad(p,`unknown anchor ${String(v)}`)})};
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
  return errors.concat(brevityErrors(m));
}

function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}

function escapeMd(s){return String(s).replace(/\r?\n/g," ").replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c])).replace(/[\\`*_{}\[\]()#+.!|~$]/g,"\\$&")}

function labels(language){return language==="en"?{brand:"Speak Human!",quick:"30 seconds",understand:"3 minutes",deep:"Details on demand",key:"Key points",actions:"What to do",details:"Details and constraints",risks:"Risks",questions:"What the source does not explain",evidence:"Source evidence",inferred:"Inference",source:"Source",reader:"Reader",review:"Needs review",audit:"Agent review notes",scope:"Source coverage is partial",diagram:"Diagram",line:"lines",generated:"Source fidelity matters; the original remains authoritative.",goal:"Goal"}:{brand:"说人话！ · Speak Human",quick:"30 秒速览",understand:"3 分钟看懂",deep:"按需深入",key:"关键结论",actions:"要做什么",details:"细节与约束",risks:"风险",questions:"原文未说清楚的事",evidence:"原文依据",inferred:"推断",source:"原文",reader:"读者",review:"待复核",audit:"Agent 自检记录",scope:"原文仅部分可读",diagram:"图解",line:"行",generated:"如有冲突，以原文为准。",goal:"阅读目标"}}

function svgDiagram(d,index){
  const h=escapeHtml;
  if(d.type==="bars"){
    const max=Math.max(1,...d.items.map(x=>x.value)),height=45+d.items.length*55;
    return `<svg viewBox="0 0 720 ${height}" style="--diagram-width:720px" role="img" aria-label="${h(d.title)}"><title>${h(d.title)}</title>${d.items.map((x,i)=>{const y=20+i*55,w=370*x.value/max;return `<text x="10" y="${y+19}" font-size="14" fill="currentColor">${h(x.label)}</text><rect x="220" y="${y}" width="${w}" height="28" rx="3" fill="#477ba5"/><text x="${230+w}" y="${y+19}" font-size="14" fill="currentColor">${h(x.value)} ${h(d.unit)}</text>`}).join("")}</svg>`
  }
  const minCol=Math.min(...d.nodes.map(n=>n.col)),minRow=Math.min(...d.nodes.map(n=>n.row)),cols=Math.max(...d.nodes.map(n=>n.col))-minCol+1,rows=Math.max(...d.nodes.map(n=>n.row))-minRow+1,w=cols*230+20,hh=rows*105+20;
  const marker=`arrow-${index}`, pos=n=>({x:125+(n.col-minCol)*230,y:62+(n.row-minRow)*105});
  const lookup=new Map(d.nodes.map(n=>[n.id,n]));
  const edges=d.edges.map(e=>{const a=pos(lookup.get(e.from)),b=pos(lookup.get(e.to)),dx=b.x-a.x,dy=b.y-a.y,scale=Math.min(dx===0?Infinity:104/Math.abs(dx),dy===0?Infinity:27/Math.abs(dy)),x1=a.x+dx*scale,y1=a.y+dy*scale,x2=b.x-dx*scale,y2=b.y-dy*scale;return `<path d="M${x1} ${y1} L${x2} ${y2}" stroke="currentColor" opacity=".65" stroke-width="1.5" fill="none" marker-end="url(#${marker})"/>${e.label?`<text x="${(x1+x2)/2}" y="${(y1+y2)/2-5}" text-anchor="middle" font-size="12" fill="currentColor" stroke="var(--bg)" stroke-width="3" paint-order="stroke">${h(e.label)}</text>`:""}`}).join("");
  const nodes=d.nodes.map(n=>{const p=pos(n),chars=Array.from(n.label),chunks=[];while(chars.length)chunks.push(chars.splice(0,12).join(""));return `<rect x="${p.x-104}" y="${p.y-27}" width="208" height="54" rx="8" fill="var(--panel)" stroke="var(--border)"/>${chunks.map((s,i)=>`<text x="${p.x}" y="${p.y+5+(i-(chunks.length-1)/2)*17}" font-size="15" fill="currentColor" text-anchor="middle">${h(s)}</text>`).join("")}`}).join("");
  return `<svg viewBox="0 0 ${w} ${hh}" style="--diagram-width:${w}px" role="img" aria-label="${h(d.title)}"><title>${h(d.title)}</title><defs><marker id="${marker}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L8 4 L0 8 Z" fill="#64748b"/></marker></defs>${edges}${nodes}</svg>`;
}

function readerLabels(m){
 const l=labels(m.language),en=m.language==="en";
 return {...l,...(m.mode==="detailed"?{quick:en?"Overview":"速览",understand:en?"Main explanation":"核心解读"}:{}),decision:en?"Decisions to make":"待拍板",other:en?"Other decisions":"其他待定事项",proposal:en?"Source proposal (not decided)":"原文建议（未定）",owner:en?"Decision owner":"拍板人",fallback:en?"Diagram text and sources":"图解文字与依据",appendix:en?"Details, evidence and review notes":"细节、依据与自检",more:en?"Open appendix":"查看附录",detailed:en?"Detailed reading":"详细模式",sourceRef:en?"Sources":"依据"};
}

function sourceRefs(m,html){
 const ns=new Map(m.anchors.map((a,i)=>[a.id,i+1]));
 return r=>r.map(id=>html?`<a class="ref" aria-label="Source ${ns.get(id)}" href="#src-${id}">${ns.get(id)}</a>`:`[${ns.get(id)}](evidence.md#src-${id})`).join(html?" ":"·");
}

function renderHtml(m,template){
 const h=escapeHtml,l=readerLabels(m),ref=sourceRefs(m,true),refs=r=>`<sup class="refs">${ref(r)}</sup>`,claim=c=>`${c.kind==="inferred"?`<span class="tag">${h(l.inferred)}</span> `:""}${h(c.text)} ${refs(c.refs)}`;
 const list=(title,items)=>items.length?`<section><h3>${h(title)}</h3><ul>${items.map(c=>`<li>${claim(c)}</li>`).join("")}</ul></section>`:"";
 const decisions=(title,items)=>items.length?`<section><h3>${h(title)}</h3><ul class="decisions">${items.map(d=>`<li><strong>${h(d.text)}</strong> ${refs(d.refs)}<br><span class="decision-meta">${h(l.proposal)}：${h(d.proposal)} · ${h(l.owner)}：${h(d.owner)}</span></li>`).join("")}</ul></section>`:"";
 const diagram=(d,i)=>{let body,desc="";
   if(d.type==="comparison")body=`<div class="table-wrap"><table><thead><tr>${d.columns.map(c=>`<th scope="col">${h(c)}</th>`).join("")}<th scope="col">${h(l.sourceRef)}</th></tr></thead><tbody>${d.rows.map(r=>`<tr>${r.cells.map(c=>`<td>${h(c)}</td>`).join("")}<td>${refs(r.refs)}</td></tr>`).join("")}</tbody></table></div>`;
   else if(d.type==="bars"){body=svgDiagram(d,i);desc=`<ul>${d.items.map(n=>`<li>${h(n.label)}: ${h(n.value)} ${h(d.unit)} ${refs(n.refs)}</li>`).join("")}</ul>`}
   else {const ns=new Map(d.nodes.map(n=>[n.id,n]));body=svgDiagram(d,i);desc=`<ul>${d.edges.map(e=>`<li>${h(ns.get(e.from).label)} → ${h(ns.get(e.to).label)}${e.label?`（${h(e.label)}）`:""} ${refs(e.refs)}</li>`).join("")}${d.nodes.map(n=>`<li>${h(n.label)} ${refs(n.refs)}</li>`).join("")}</ul>`}
   const captionId = `diagram-caption-${i}`;
   if (desc) body = `<div class="diagram-scroll" tabindex="0" role="region" aria-labelledby="${captionId}">${body}</div>`;
   return `<figure><figcaption id="${captionId}">${h(d.title)} ${refs(d.refs)}</figcaption>${body}${desc?`<details class="diagram-text"><summary>${h(l.fallback)}</summary>${desc}</details>`:""}</figure>`;
 };
 const ds=m.decisions??[],blocking=ds.filter(d=>d.priority==="blocking"),other=ds.filter(d=>d.priority==="other");
 const warning=m.audit.status==="needs-review"?`<aside class="warning"><strong>${h(l.review)}</strong>${m.source.coverage==="partial"?`<p>${h(l.scope)}: ${h(m.source.note)}</p>`:""}<p>${h(m.audit.notes[0])}</p></aside>`:"";
 const body=`<header><p class="brand">${h(l.brand)}</p><h1>${h(m.title)}</h1><p class="meta">${h(l.source)}: ${h(m.source.name)}${m.mode==="detailed"?` · ${h(l.detailed)}`:""}</p></header>${warning}
<section class="level"><p class="eyebrow">${h(l.quick)}</p><p class="lede">${claim(m.overview)}</p>${list(l.key,m.keyPoints)}</section>
${m.actions.length||m.risks.length||m.questions.length||m.diagrams.length||blocking.length?`<section class="level"><h2>${h(l.understand)}</h2>${m.diagrams.map(diagram).join("")}${decisions(l.decision,blocking)}${list(l.actions,m.actions)}${list(l.risks,m.risks)}${m.questions.length?`<section><h3>${h(l.questions)}</h3><ul>${m.questions.map(q=>`<li>${h(q.text)} — ${h(q.why)} ${refs(q.refs)}</li>`).join("")}</ul></section>`:""}</section>`:""}
<section class="level"><h2>${h(l.deep)}</h2>${m.details.length||other.length?`<details><summary>${h(l.details)} (${m.details.length+other.length})</summary>${list(l.details,m.details)}${decisions(l.other,other)}</details>`:""}<details><summary>${h(l.evidence)} (${m.anchors.length})</summary><ol class="evidence">${m.anchors.map((a,i)=>`<li id="src-${a.id}"><strong>[${i+1}] ${h(a.location)} · ${h(l.line)} ${a.startLine}–${a.endLine}</strong><blockquote>${h(a.quote)}</blockquote></li>`).join("")}</ol></details>${m.audit.notes.length?`<details><summary>${h(l.audit)}</summary><ul>${m.audit.notes.map(n=>`<li>${h(n)}</li>`).join("")}</ul></details>`:""}</section><footer>${h(l.generated)}</footer>`;
 const vars={LANG:m.language,TITLE:h(m.title),BODY:body};return template.replace(/\{\{(LANG|TITLE|BODY)\}\}/g,(_,k)=>vars[k]);
}

function renderMarkdown(m){
 const e=escapeMd,l=readerLabels(m),refs=sourceRefs(m,false),claim=c=>`${c.kind==="inferred"?`**${l.inferred}**: `:""}${e(c.text)} ${refs(c.refs)}`;
 const list=(t,a)=>a.length?`### ${t}\n\n${a.map(c=>`- ${claim(c)}`).join("\n")}\n\n`:"";
 const mermaidLabel=s=>Array.from(s).map(c=>/[^\p{L}\p{N} _-]/u.test(c)?`#${c.codePointAt(0)};`:c).join("");
 const diagrams=m.diagrams.map(d=>{let out=`### ${e(d.title)} ${refs(d.refs)}\n\n`;
   if(d.type==="comparison")out+=`| ${d.columns.map(e).join(" | ")} | ${l.sourceRef} |\n| ${d.columns.map(()=>"---").join(" | ")} | --- |\n${d.rows.map(r=>`| ${r.cells.map(e).join(" | ")} | ${refs(r.refs)} |`).join("\n")}\n\n`;
   else if(d.type==="bars")out+=`| ${l.diagram} | ${e(d.unit)} | ${l.sourceRef} |\n| --- | ---: | --- |\n${d.items.map(n=>`| ${e(n.label)} | ${n.value} | ${refs(n.refs)} |`).join("\n")}\n\n`;
   else {const ids=new Map(d.nodes.map((n,i)=>[n.id,`n${i}`]));out+="```mermaid\nflowchart TD\n"+d.nodes.map(n=>`  ${ids.get(n.id)}["${mermaidLabel(n.label)}"]`).join("\n")+"\n"+d.edges.map(x=>`  ${ids.get(x.from)} -->${x.label?`|"${mermaidLabel(x.label)}"|`:""} ${ids.get(x.to)}`).join("\n")+"\n```\n\n"}
   return out}).join("");
 const blocking=(m.decisions??[]).filter(d=>d.priority==="blocking");
 const decisions=blocking.length?`### ${l.decision}\n\n${blocking.map(d=>`- **${e(d.text)}**：${e(d.proposal)}（${e(d.owner)}；${l.proposal}） ${refs(d.refs)}`).join("\n")}\n\n`:"";
 return `# ${e(m.title)}\n\n${l.source}: ${e(m.source.name)}${m.mode==="detailed"?` · ${l.detailed}`:""}\n\n${m.audit.status==="needs-review"?`> **${l.review}** ${m.source.coverage==="partial"?e(m.source.note):""} ${e(m.audit.notes[0])}\n\n`:""}## ${l.quick}\n\n${claim(m.overview)}\n\n${list(l.key,m.keyPoints)}${m.actions.length||m.risks.length||m.questions.length||m.diagrams.length||blocking.length?`## ${l.understand}\n\n${diagrams}${decisions}${list(l.actions,m.actions)}${list(l.risks,m.risks)}${m.questions.length?`### ${l.questions}\n\n${m.questions.map(q=>`- ${e(q.text)} — ${e(q.why)} ${refs(q.refs)}`).join("\n")}\n\n`:""}`:""}## ${l.deep}\n\n[${l.appendix}](evidence.md)\n\n${l.generated}\n`;
}

function renderEvidence(m){
 const e=escapeMd,l=readerLabels(m),ns=new Map(m.anchors.map((a,i)=>[a.id,i+1])),refs=r=>r.map(id=>`[${ns.get(id)}](#src-${id})`).join("·"),other=(m.decisions??[]).filter(d=>d.priority==="other");
 const diagrams=m.diagrams.map(d=>{const nodes=new Map((d.nodes??[]).map(n=>[n.id,n]));return `### ${e(d.title)} ${refs(d.refs)}\n\n${(d.edges??[]).map(x=>`- ${e(nodes.get(x.from).label)} → ${e(nodes.get(x.to).label)}${x.label?`：${e(x.label)}`:""} ${refs(x.refs)}`).concat((d.nodes??[]).map(n=>`- ${e(n.label)} ${refs(n.refs)}`),(d.items??[]).map(n=>`- ${e(n.label)}: ${n.value} ${e(d.unit)} ${refs(n.refs)}`),(d.rows??[]).map(r=>`- ${r.cells.map(e).join(" / ")} ${refs(r.refs)}`)).join("\n")}\n\n`}).join("");
 return `# ${l.appendix}\n\n${e(m.title)}\n\n${m.details.length?`## ${l.details}\n\n${m.details.map(c=>`- ${c.kind==="inferred"?`**${l.inferred}**: `:""}${e(c.text)} ${refs(c.refs)}`).join("\n")}\n\n`:""}${other.length?`## ${l.other}\n\n${other.map(d=>`- ${e(d.text)}：${e(d.proposal)}（${e(d.owner)}；${l.proposal}） ${refs(d.refs)}`).join("\n")}\n\n`:""}${diagrams?`## ${l.fallback}\n\n${diagrams}`:""}## ${l.evidence}\n\n${m.anchors.map((a,i)=>`<a id="src-${a.id}"></a>\n- [${i+1}] ${e(a.location)} · ${l.line} ${a.startLine}–${a.endLine}: ${e(a.quote)}`).join("\n\n")}\n\n${m.audit.notes.length?`## ${l.audit}\n\n${m.audit.notes.map(n=>`- ${e(n)}`).join("\n")}\n\n`:""}${l.generated}\n`;
}

export { validate, readingBudget, renderHtml, renderMarkdown, renderEvidence };
