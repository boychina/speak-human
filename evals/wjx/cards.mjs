import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { loadCorpus } from "../benchmark.mjs";

const variants = ["01-原文版", "02-普通摘要版", "03-Reader版"];
const titles = ["项目权限配置评审", "恢复演练进展"];
const escape = value => value.replace(/[&<>]/g, letter => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[letter]);
const paragraphs = lines => lines.map(line => `<p>${escape(line)}</p>`).join("");

const style = `
*{box-sizing:border-box}
html,body{margin:0;background:#fff;color:#223146;font-family:"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif}
main{width:390px;padding:20px 16px 18px;border-top:5px solid #356879}
.number{margin:0 0 5px;color:#285765;font-size:15px;font-weight:700;letter-spacing:.06em}
h1{font-size:25px;line-height:1.3;margin:0 0 14px;color:#17283d}
h2{font-size:17px;line-height:1.45;margin:16px 0 8px;color:#223b51}
p{margin:0 0 10px;font-size:17px;line-height:1.56;overflow-wrap:anywhere}
p:last-child{margin-bottom:0}
table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:14px;line-height:1.4}
th,td{text-align:left;padding:6px 5px;vertical-align:top;overflow-wrap:anywhere;border-bottom:1px solid #dce4ea}
th{background:#edf4f7;font-weight:700;color:#223b51}
th:nth-child(1){width:27%}th:nth-child(2){width:32%}th:nth-child(3){width:25%}th:nth-child(4){width:16%}
`;

function document(body, index) {
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>${style}</style><main>
<p class="number">材料${["一", "二"][index]}</p><h1>${titles[index]}</h1>${body}</main></html>`;
}

function originalCards(corpus) {
  const [{ lines: account }, { lines: snapshot }] = ["account-clarification", "snapshot-plans"]
    .map(id => corpus.find(fixture => fixture.id === id));
  const prose = account.slice(1, 4);
  const cells = row => row.split("|").slice(1, -1).map(cell => cell.trim());
  const headings = cells(account[4]).map(cell => `<th scope="col">${escape(cell)}</th>`).join("");
  const rows = account.slice(6).map(row => `<tr>${cells(row).map(cell => `<td>${escape(cell)}</td>`).join("")}</tr>`).join("");
  return [paragraphs(prose) + `<h2>待定事项</h2><table><thead><tr>${headings}</tr></thead><tbody>${rows}</tbody></table>`, paragraphs(snapshot)];
}

async function textCards(variant) {
  const raw = await readFile(new URL(`./${variant}.txt`, import.meta.url), "utf8");
  const blocks = raw.trim().split("\n\n").filter(block => block.endsWith("[段落说明]"))
    .map(block => block.replace(/\[段落说明\]$/u, ""));
  const first = blocks.indexOf(`材料一｜${titles[0]}`);
  const second = blocks.indexOf(`材料二｜${titles[1]}`);
  return [blocks.slice(first + 1, second), blocks.slice(second + 1)].map(lines => lines.map(line =>
    line.startsWith("开发前待拍板事项") ? `<h2>${escape(line)}</h2>` : `<p>${escape(line)}</p>`).join(""));
}

export async function prepareCards(output) {
  if (!output) throw Error("Usage: node evals/wjx/cards.mjs new-output-directory");
  const bodies = [originalCards(await loadCorpus()), ...await Promise.all(variants.slice(1).map(textCards))];
  await mkdir(output);
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    for (const [group, variant] of variants.entries()) {
      for (const [index, body] of bodies[group].entries()) {
        await page.setContent(document(body, index));
        const card = page.locator("main");
        if (await card.evaluate(element => element.scrollWidth > element.clientWidth)) throw Error(`${variant} has horizontal overflow`);
        await card.screenshot({ path: join(output, `${variant}-材料${index + 1}.png`) });
      }
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  prepareCards(process.argv[2]).catch(error => { console.error(error.message); process.exitCode = 1; });
}
