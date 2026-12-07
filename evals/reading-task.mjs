export const taskTiming = "read-then-answer";

const strings = {
  en: {
    title: "Reader study", material: "Reading material", reader: "Participant code",
    progress: "Task progress",
    directions: "Use the anonymous code assigned to you. Read the material, then open the questions. You can refer back to the material while answering. Leave an answer blank if you are unsure.",
    start: "Start reading", begin: "Show questions", finish: "Finish and save answers", save: "Save answers again",
    completed: "Task finished. Return the downloaded JSON file to the organiser.",
    next: "Finish this task", savePartial: "Save completed tasks",
    packetCompleted: "All tasks are finished. Return the downloaded JSON file to the organiser.",
  },
  "zh-CN": {
    title: "阅读试测", material: "阅读材料", reader: "参与者编号",
    progress: "任务进度",
    directions: "使用组织者分配的匿名编号。先阅读材料，再打开题目。答题时可以回看材料，不确定时可以留空。",
    start: "开始阅读", begin: "打开题目", finish: "结束并保存答卷", save: "重新保存答卷",
    completed: "已完成本次阅读。请将下载的 JSON 答卷交给组织者。",
    next: "完成本项任务", savePartial: "保存已完成答卷",
    packetCompleted: "所有任务均已完成。请将下载的 JSON 答卷交给组织者。",
  },
};

function escapeHtml(text) {
  const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return text.replace(/[&<>"']/gu, character => entities[character]);
}

const embeddedJson = value => JSON.stringify(value).replace(/</gu, "\\u003c");

function renderSession(template, entries, { group, studyId, bundled }) {
  const { language } = entries[0].fixture;
  const tasks = entries.map(({ fixture, text, isReport }) => ({
    caseId: fixture.id,
    prompt: fixture.task,
    questions: fixture.gold.map(({ id, question }) => ({ id, question })),
    material: isReport ? text :
      `<!doctype html><html lang="${language}"><meta charset="utf-8"><style>:root{color-scheme:light dark}body{margin:1rem}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:16px/1.6 system-ui,sans-serif}</style><pre>${escapeHtml(text)}</pre></html>`,
  }));
  const localized = strings[language];
  const fields = {
    ...Object.fromEntries(Object.entries(localized).map(([key, value]) => [key, escapeHtml(value)])),
    lang: language,
    finish: escapeHtml(bundled ? localized.next : localized.finish),
    completed: escapeHtml(bundled ? localized.packetCompleted : localized.completed),
    taskData: embeddedJson({ studyId, group, bundled, tasks }),
  };
  return template.replace(/\{\{(\w+)\}\}/gu, (_, key) => fields[key]);
}

export function renderReadingTask(template, fixture, { group, studyId, text, isReport }) {
  return renderSession(template, [{ fixture, text, isReport }], { group, studyId, bundled: false });
}

export function renderReadingPacket(template, entries, { group, studyId }) {
  return renderSession(template, entries, { group, studyId, bundled: true });
}

export function readerGuide(assignments) {
  const tasks = assignments.map(({ order, caseId }) => {
    const folder = `${String(order).padStart(2, "0")}-${caseId}`;
    return `<li><a href="${escapeHtml(folder)}/task.html">${escapeHtml(caseId)}</a></li>`;
  });
  return `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>阅读试测 · Reader study</title>
<style>body{max-width:42rem;margin:2rem auto;padding:0 1rem;font:16px/1.55 system-ui,sans-serif;color-scheme:light dark}li{margin:.45rem 0}</style>
<h1>阅读试测 · Reader study</h1>
<p>按分配顺序打开任务。每次使用同一个匿名编号。完成后把下载的 JSON 答卷交给组织者。</p>
<p lang="en">Open the tasks in the assigned order. Use the same anonymous participant code for every task. Return the downloaded JSON files to the organiser.</p>
<ol>${tasks.join("\n")}</ol>
</html>\n`;
}
