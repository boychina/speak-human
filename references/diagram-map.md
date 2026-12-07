# Visual grammar

Choose the simplest representation that reduces understanding cost.

| Meaning | Representation |
| --- | --- |
| Steps, conditions, branching | flow |
| Participants, dependencies, calls | relationship |
| Parts and layers | hierarchy |
| Milestones with known order | timeline (not proportional time) |
| Comparable alternatives / parameters | comparison table |
| Comparable nonnegative values | bars |
| A simple independent list or unclear relationship | no diagram |

One figure explains one idea; maximum two. Use 2–5 nodes, concise labels, readable spacing and a conclusion-style caption. Avoid decorative icons, unsupported arrows, inferred causality and invented numbers. Explicitly label direction and conditions in the text alternative. A comparison uses actual comparable dimensions; a missing value remains missing. Bars use a zero baseline and one shared scale. Keep unit and denominator consistent. HTML places the label, exact value, unit and evidence link in text next to each bar, so they remain readable when the row wraps.

Use the model contract to make each node, edge, item and row traceable. HTML renders safe inline SVG or tables, no CDN; Markdown renders Mermaid for graph types, tables for comparison and values. The accessible text alternative preserves relation labels and evidence even if the graphic cannot render. Graphs use grid positions; inspect crossing arrows, cramped labels and small-screen readability. If a graph is crowded, simplify, split or use a table. Never use untrusted raw SVG/HTML supplied by the document.

Before delivery, compare the graphic to the original source, not just the text summary. If the diagram does not improve comprehension, omit it.

Prefer one compact diagram. Do not repeat every arrow in visible prose; text alternatives are collapsed in HTML and moved to evidence.md for Markdown. Keep important branch conditions visible and check label readability. Crop empty leading grid rows/columns; use short labels. Decision lists are not decorative figures.

When HTML edge labels share a midpoint or a label would cover a node, the renderer can number the arrow and put the condition and its evidence links below the graphic. For horizontal arrows, the number sits above the arrow. Each condition still counts once toward the main reading budget.

## Renderer data

After Reader validation, [diagram-content.mjs](../scripts/diagram-content.mjs) provides directed relationships with edge labels and evidence IDs, and tables with ordered column headings, values and row evidence. Markdown uses the same table data in the main report and the appendix. HTML uses the relationship data in the text alternative and the table data for comparisons. The renderer owns escaping, numeric alignment, layout and navigation. For a new visual type, first define its semantic fields, evidence and text or table alternative. Existing Reader graphs keep `row` and `col` as layout hints.
