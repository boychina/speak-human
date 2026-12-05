import {readFile, mkdir, writeFile, lstat} from "node:fs/promises";
import {resolve, join} from "node:path";
import {validate, readingBudget, renderHtml, renderMarkdown, renderEvidence} from "./core.mjs";

async function main(){
  const [modelPath,...args]=process.argv.slice(2);
  if(!modelPath||args.length!==4||new Set([args[0],args[2]]).size!==2||![args[0],args[2]].every(x=>["--source","--out"].includes(x)))throw Error("Usage: node scripts/render.mjs model.json --source source.txt --out new-output-dir");
  const opt=Object.fromEntries([[args[0],args[1]],[args[2],args[3]]]);
  const [raw,source,template]=await Promise.all([readFile(modelPath,"utf8"),readFile(opt["--source"],"utf8"),readFile(new URL("../templates/report.html",import.meta.url),"utf8")]);
  const model=JSON.parse(raw),errors=validate(model,source);
  if(errors.length)throw Error("Validation failed:\n"+errors.join("\n"));
  const output=resolve(opt["--out"]);
  const html=renderHtml(model,template),md=renderMarkdown(model),evidence=renderEvidence(model);
  await mkdir(output,{recursive:true});
  const paths=[join(output,"report.html"),join(output,"report.md"),join(output,"evidence.md")];
  for(const path of paths){try{await lstat(path);throw Error("Refusing to overwrite "+path)}catch(e){if(e.code!=="ENOENT")throw e}}
  await writeFile(paths[0],html,{encoding:"utf8",flag:"wx"});
  await writeFile(paths[1],md,{encoding:"utf8",flag:"wx"});
  await writeFile(paths[2],evidence,{encoding:"utf8",flag:"wx"});
  console.log(JSON.stringify({files:paths,structuralValidation:"passed",semanticReview:model.audit.status,readingBudget:readingBudget(model)}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
