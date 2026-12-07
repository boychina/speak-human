# Reading strategies

Choose the nearest type based on the reader's task and the source's purpose. Use the same model and select only useful elements.

| Type | Lead and prioritize |
| --- | --- |
| Requirements | Lead with business goal or meeting decision. Explain the core process once. Show scope, exclusions, confirmed rules and acceptance requirements where they affect work. Surface blockers before optional clarification. |
| Technical design | Lead with the problem and design choice. Show system boundaries, dependencies or tradeoffs where a visual helps. Preserve failure conditions, rollback and technical constraints. |
| Project report | Lead with current state against the goal. Keep delivered work, planned work and proposed fixes distinct. Show material risks, commitments and owners. |
| Meeting notes | Lead with what was actually decided. Separate unresolved decisions and actions. Preserve owners and dates only when recorded. |
| Knowledge | Lead with the idea or mechanism. Pick an example or useful diagram, then cover applicable exceptions. Omit risk, action or decision sections when they add no value. |
| General | Lead with the most useful answer for the reader's stated task. |

Classify the document’s main purpose separately from the reader’s current question. An approval question can come from a technical design, and a rule can appear in a knowledge explainer.

- Use requirements for intended product behavior, scope, business rules or acceptance. A table can carry the requirements.
- Use technical design for how a system runs, including rollout, retention, rollback, monitoring and operational thresholds.
- Use knowledge for explaining an existing concept or rule. Reserve general for material whose main purpose does not fit the named types.

## Requirements clarification

Read the agenda, body, tables and appendices before ranking decisions. Inventory all explicit pending rows, with their priority, proposed answer, owner and evidence. Use `decisions` for the whole inventory. Keep remaining rows in the appendix when the source and reader task classify them as nonblocking. If more than six are truly blocking, use justified detailed mode or split by reader task. Use explicit unknown values in the source language for missing owners or proposals. Review inferred gaps after explicit decisions.

When the body presents a rule as settled but a pending decision row disputes it, show one conflicting decision with both excerpts. Treat automatic and manual scope, rollout stages and acceptance exceptions separately where each changes the decision. Preserve the source's exact obligation, timing, conditions and exclusions.

Write the included scope and any critical exclusions in the same standalone point. For a disputed rule, state what the body says and why it still needs a decision in the same entry.
