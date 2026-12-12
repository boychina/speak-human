import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const variants = [
  { condition: "A", name: "原文", template: "01-原文版" },
  { condition: "B", name: "普通摘要", template: "02-普通摘要版" },
  { condition: "C", name: "Reader 文字版", template: "03-Reader版" },
];
const read = filename => readFile(new URL(filename, import.meta.url), "utf8");
const digest = value => createHash("sha256").update(value).digest("hex");
const optionalQuestion = /^(10\. [^\r\n]*?)(?=\[填空题\]$)/mu;

async function readingCards() {
  const scratch = await mkdtemp(join(tmpdir(), "speak-human-wjx-"));
  try {
    const { prepareCards } = await import("./cards.mjs");
    const cards = join(scratch, "cards");
    await prepareCards(cards);
    return await Promise.all(variants.map(({ template }) => Promise.all(
      [1, 2].map(index => readFile(join(cards, `${template}-材料${index}.png`))),
    )));
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

function organiserGuide(study, notes) {
  const image = study.format === "image";
  const groups = study.forms.map(({ code, condition }) =>
    `${code}　${variants.find(variant => variant.condition === condition).name}`).join("\n");
  const instructions = image ?
    "在编辑页的材料一、材料二段落，分别插入本目录的材料一.png、材料二.png。三份问卷都用图片。" :
    "阅读材料已包含在导入文本里。三份问卷都用纯文本。";
  return `工作文档阅读小测试｜发放与回收

同一批次的三个目录各对应一份独立问卷。目录编号和材料版本的对应关系由组织者保留。

${groups}

1. 在问卷星选择从文本创建，把对应目录的导入文本.txt 全文粘贴进去，使用相同的问卷标题「工作文档阅读小测试」。
2. ${instructions}
3. 预览确认有九道单选和一道填空，第 5 题是单选。将第 10 题设为选填，保留题干末尾的问卷编号。
4. 每人只发一份链接，三组尽量均衡。保存每个发放链接与目录编号的对应关系。
5. 分别导出三份问卷的完整题干和选项文本。导出后核对第 10 题列名的问卷编号，可用编号作为导出文件名前缀。若导出缺少该列，从发放记录核对来源后再归组。

${notes.slice(notes.indexOf("可转发的邀请"))}`;
}

export async function prepareStudy(directory, { format = "image" } = {}) {
  if (!["image", "text"].includes(format)) throw Error("Choose image or text format");
  const [imports, images, notes] = await Promise.all([
    Promise.all(variants.map(({ template }) => read(`./${format === "image" ? "00-图片版导入" : template}.txt`))),
    format === "image" ? readingCards() : variants.map(() => []),
    read("./组织者说明.txt"),
  ]);
  if (imports.some(text => !optionalQuestion.test(text))) throw Error("Question 10 is missing its fill-in tag");
  const studyId = randomUUID();
  const codes = new Set();
  while (codes.size < variants.length) codes.add("SH-" + randomBytes(6).toString("hex").toUpperCase());
  const codesByForm = [...codes];
  await mkdir(directory);
  const forms = [];
  for (const [index, { condition }] of variants.entries()) {
    const code = codesByForm[index];
    const text = imports[index].replace(optionalQuestion, `$1（问卷编号 ${code}）`);
    const importFile = `${code}/导入文本.txt`;
    const cards = images[index].map((bytes, i) => ({
      file: `${code}/材料${["一", "二"][i]}.png`, digest: digest(bytes),
    }));
    await mkdir(join(directory, code));
    await Promise.all([
      writeFile(join(directory, importFile), text, { flag: "wx" }),
      ...cards.map(({ file }, i) => writeFile(join(directory, file), images[index][i], { flag: "wx" })),
    ]);
    forms.push({ code, condition, importFile, importDigest: digest(text), cards });
  }
  const materialsDigest = digest(JSON.stringify([format, imports.map(digest), forms.map(form => form.cards.map(card => card.digest))]));
  const study = { studyId, format, materialsDigest, forms };
  await Promise.all([
    writeFile(join(directory, "study.json"), JSON.stringify(study, null, 2) + "\n", { flag: "wx" }),
    writeFile(join(directory, "组织者说明.txt"), organiserGuide(study, notes), { flag: "wx" }),
  ]);
  return study;
}

export function identifyForm(study, header) {
  if (!Array.isArray(study?.forms)) throw Error("Provide the study.json generated for this Wenjuanxing batch");
  const codes = new Set(header.match(/\bSH-[0-9A-F]{12}\b/gu));
  if (codes.size !== 1) throw Error("Supply a question header or export name with exactly one questionnaire code");
  const [code] = codes;
  const form = study.forms.find(row => row.code === code);
  if (!form) throw Error("This questionnaire code does not belong to the supplied study");
  return form;
}

async function main() {
  const { positionals: [command, path, header, ...extra], values } = parseArgs({
    allowPositionals: true,
    options: { format: { type: "string" } },
  });
  if (command === "prepare" && path && header === undefined) {
    const { studyId, format, forms } = await prepareStudy(path, values);
    console.log(JSON.stringify({ directory: path, studyId, format, forms: forms.length }));
  } else if (command === "identify" && path && header && !extra.length && values.format === undefined) {
    const study = JSON.parse(await readFile(path, "utf8"));
    const { code, condition } = identifyForm(study, header);
    console.log(JSON.stringify({ studyId: study.studyId, format: study.format, code, condition }));
  } else {
    throw Error("Usage: node evals/wjx/study.mjs prepare new-output-dir [--format image|text]\n" +
      "       node evals/wjx/study.mjs identify study.json 'question header or export filename'");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
