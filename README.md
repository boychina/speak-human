# Speak Human! · 说人话！

Less noise. More meaning. AI should reduce the cost of understanding, not just writing.

Speak Human is an Agent Skill for reading dense documents: conclusions first, useful visuals, source evidence, and gaps instead of invented answers. It is not an AI detector or AI-writing disguise tool.

## Use the Skill

Clone this repository into a skill directory supported by your Agent, with the folder named speak-human. The root SKILL.md is the entry; keep references, templates and scripts alongside it. Enable/reload skills according to your host. Example prompts:

- “用 speak-human 帮我看懂这份方案，先告诉我结论，画出关键关系。”
- “Explain this document for an engineer; distinguish confirmed decisions from proposals.”

V0.1.1 defaults to a general reader, adapting to an explicit reader task. It accepts text and files the host can actually read. The Agent interprets; local scripts produce HTML and Markdown. No independent model API, server or database. Node.js 20+ is required only for file rendering and tests.

## Try the included example
```sh
git clone https://github.com/boychina/speak-human.git
cd speak-human
npm test
npm run example
```
Open .example-output/report.html offline, or read report.md together with evidence.md. The command refuses to replace existing reports; choose a new directory for subsequent runs. See [input](examples/before.md), [HTML example](examples/after.html), [Markdown example](examples/after.md) and [intermediate model](examples/model.json).

## V0.2 preview

New reports use [Reader Model v2](references/model-v2.md). The CLI continues to accept v1 input. Run a check without writing files:

```sh
node scripts/render.mjs examples/requirements/model.json --source examples/requirements/before.md --check
```

The [requirements example](examples/requirements/report.md) shows blocking decisions, appendix decisions and links to conflicting source passages. The [evaluation guide](evals/README.md) includes the synthetic corpus and scoring commands.

## Architecture and scope

Agent → source-grounded model → semantic review → deterministic structural validation → HTML / Markdown. Reader mode first; the model and rules are designed for later Writer mode. No automatic PDF/Word extraction, external API, user tracking, or published comprehension benchmark in this release. Host parsing and human/Agent fidelity review are still required; source quote matching is not a truth check.

See [roadmap](ROADMAP.md), [visual grammar](references/diagram-map.md) and [evaluation plan](evals/README.md). Do not include private documents in contributions. No license has been selected in this change; public visibility alone does not grant reuse rights.

## V0.1.1: brevity first
Default Chinese quick/main budgets 150/600 characters (English 65/260 words), short numeric source links, collapsed HTML evidence, separate Markdown appendix, decision-first mode and regression checks. Detailed mode only when requested or fidelity requires it. See [budget rules](references/reading-budget.md).
