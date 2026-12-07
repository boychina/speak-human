# Reader model v1

Use [v2](model-v2.md) for newly authored reports. The fields below describe the legacy format and the shared base of v2.

The Agent creates JSON; scripts validate and render, never call a model. This shared contract is the future writer/reader boundary; writer mode is not implemented.

Required top-level fields:
- version: 1; language: zh-CN or en; title. Optional mode: brief (default) or detailed; see reading-budget.md.
- source: {name, coverage: complete|partial, note?}; note required for partial. Use a display name, not private absolute paths.
- reader: {role, goal}.
- overview: Claim; keyPoints, actions, details, risks: Claim arrays (empty allowed).
- Optional decisions: [{text, proposal, owner, priority: blocking|other, refs}]. Each is an unresolved source decision; proposal must be the source's proposal or explicitly 'not specified'; owner from source or 'not specified'. Cite the actual decision row. Blocking in main, other in appendix. Do not silently downgrade priority.
- questions: [{text, why, refs}]; a question is not a fact. Cite the nearby source discussion that motivates the gap; absence is established by full-document review, not by one quote.
- anchors: [{id, location, startLine, endLine, quote}]; IDs lowercase letters/digits/hyphens, starting with a letter, max 40. Lines are 1-based inclusive in the exact UTF-8 source text passed to the renderer. Count blank lines. For PDF/Word, use reliable host extraction with page/heading labels and preserve native location in location. Quote must occur within those lines after whitespace normalization. Never fabricate page numbers.
- diagrams: array of Diagram (0–2).
- audit: {status: reviewed|needs-review, notes: string[]}. Reviewed means the Agent performed a source comparison; not independently certified. Partial sources and unresolved semantic issues require needs-review plus a note.

Claim = {text, kind: stated|inferred, refs: [anchor IDs]}. All claims and diagram elements need evidence. Inference must explicitly say what is inferred and why; never upgrade proposal, estimate or possibility to fact. For operational claims include actor, action, deadline and completion criteria only if present. Keep omitted or uncertain criteria in questions. Important exact clauses can go in details as verbatim quoted text with a reference.

Diagram:
- All types: {type, title, refs}. title expresses a single conclusion.
- flow / relationship / hierarchy / timeline: nodes [{id,label,row,col,refs}], edges [{from,to,label?,refs}]. 2–5 nodes, 1–8 edges. row 0–4, col 0–2; unique cells. Use vertical layouts where possible. Edges are directed; use separate supported explanation for bidirectional or crowded relations. Timeline rows advance in time, spacing is not proportional.
- bars: items [{label,value,refs}], unit. 2–5 finite nonnegative values with comparable units and baseline zero. Other data should use comparison/table.
- comparison: columns [string] (2–4), rows [{cells:[string],refs}] (1–8). Missing values explicitly say not specified.

See [example model](../examples/model.json). Keep the model and temporary source local; do not commit real user documents. Use the same model for HTML and Markdown. report.md is a brief; evidence.md contains details, other decisions, source evidence and review notes. Keep both Markdown files together. Markdown Mermaid requires compatible viewers; text alternatives remain available. HTML SVG is offline.

Before render, inventory all decision-critical facts/conditions/exceptions across the source. Reconcile them against the final model, including details; do not rely on quote matching to verify completeness or implication. Keep original legal, medical, financial and safety wording in details alongside explanation, without changing its force.

Use [reading-budget.md](reading-budget.md) for machine-enforced limits and semantic deduplication. The default first screen is a brief, not an exhaustive inventory.
