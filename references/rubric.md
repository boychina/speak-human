# Fidelity and usability gates

Agent review, before rendering:
1. Source coverage known; unread sections or scans disclosed.
2. Every stated claim supported by its referenced text; inferences marked and supported; no invented facts or actions.
3. Critical dates, numbers, units, names, negations, conditions, exceptions, uncertainty and obligations retained in appropriate layers.
4. Gaps and contradictions explicit; no guesses presented as facts.
5. Diagram edges, directions, branch conditions, quantities and comparison bases correct.
6. Conclusion first; reader goal addressed; optional sections absent when unnecessary.
7. Language clear and concise; protected wording preserved.
8. HTML/Markdown useful, accessible, no broken evidence links; visually inspect if tools available.

Gates 1–5 are fidelity red lines. Repair any violation; if after two iterations source ambiguity or semantic uncertainty remains, set audit.status=needs-review and describe the limitation. Structurally invalid models never render. Do not label a report verified merely because scripts passed. The deterministic validator checks structure, quote existence and references, not whether a paraphrase is true. No self-assigned percentage is a substitute for source comparison.

Evaluation methodology and acceptance targets: [evals/README.md](../evals/README.md).

Brevity gate: pass reading-budget.md and the renderer; no visible semantic duplicates, no unnecessary headings, no visible quote dump. Critical scope, obligations and pending decisions must survive; appendix is not a license to bury a critical blocker. Report measured counts, never pretend they measure actual comprehension.
