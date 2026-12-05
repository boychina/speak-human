# Product decisions and roadmap

Mission: reduce human understanding cost. No AI authorship detection. Reader and Writer share a future semantic/evidence core; V0.1 implements Reader only.

## V0.1 — Skill first
- Keep root SKILL.md so existing folder-style installation is straightforward; rename the skill and branding to speak-human.
- Agent interprets available source → model v1 → fidelity review → local validation → self-contained HTML and Markdown.
- General reader by default; adapt to operational, decision or educational material. Do not force action lists.
- Three reading depths; preserve exact critical facts and explicit uncertainty. Diagrams optional, driven by source relations.
- Node standard library only. No network at rendering time. No backend, API key, database or account.
- Tests cover example reproducibility, validation, escaping, diagram cases and CLI overwrite protection.

## V0.2 — Quality engine
Add reliable PDF/Word extraction adapters, richer evidence coverage and diagram layout validation, more reader profiles and real-world evaluations. Improve semantic verification; do not claim deterministic source quote matching proves meaning.

## V1.0 — Reader application, then Writer
Only after evidence of reader benefit, consider an interactive Web reader, original/explanation side-by-side, share and follow-up. Writer uses the shared model to flag unclear objectives, unsupported claims, missing criteria and unnecessary text before publication. No Writer functionality in V0.1.

## Product principles
Human attention is more valuable than tokens. One sentence rather than a paragraph when enough. A useful diagram rather than unnecessary prose. Never invent what a source omitted. Measure reader comprehension, not word reduction.

## Acceptance
Use the evaluation plan. Targets are hypotheses, not measured outcomes. Keep a clear distinction between structural tests and human comprehension/fidelity.

## V0.1.1 — brevity regression
Default brief with mechanical reading budgets, semantic deduplication review, collapsed HTML evidence and separate Markdown appendix. Pending decisions are first-class, with explicit priority; preserve all nonblocking decisions in appendix. Detailed mode is an exception when requested or fidelity requires it. The purpose is to reduce visible reading load, not prove a compression ratio or semantic correctness.
