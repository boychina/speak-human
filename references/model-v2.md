# Reader Model v2

Use `version: 2` for new reports. Start with the [v1 structure](model.md), including the existing claim `kind`, visual model, evidence anchors and audit. The CLI also reads v1 models. The v2 fields below require an actual source review. Setting the version alone is insufficient.

Always include the required arrays `keyPoints`, `actions`, `risks`, `questions`, `diagrams`, `details`, `anchors` and `conflicts`. Use `[]` for an empty section. The renderer omits empty sections. `decisions` is optional. Every reference must name an anchor.

| Field | Contract |
| --- | --- |
| `documentType` | `requirements`, `technical-design`, `project-report`, `meeting-notes`, `knowledge` or `general`. See [reading strategies](document-types.md). |
| `modeReason` | Required in detailed mode. State the explicit reader request or the essential conditions or decisions that require more space. Shown in both reports. |
| Item `id` | Unique within overview, key points, actions, risks, questions, diagrams, decisions and details. Stable when moving an item. Lowercase letters, digits and hyphens, first character a letter, max 40. |
| Item `priority` | Required on the overview and other items. `P0` is essential to correctness, decisions, safety or execution. `P1` is needed for understanding. Use `P2` only in the appendix. Omit `P3` filler and duplicates. Decisions use `importance` for these tiers and retain `priority: blocking|other` for placement. |
| Item `status` | Claims and figures use `fact`, `proposal`, `plan`, `inferred`, `pending` or `conflicting`. Use `kind: inferred` with `status: inferred` and `kind: stated` otherwise. Questions use `gap`. Decisions use `pending` or `conflicting`. |
| Claim `decisionStatus` | Optional `confirmed` on a factual claim when the source records an actual decision. Cite that decision. Pending choices belong in `decisions`. |
| Item `topic` | Optional `goal`, `process`, `in-scope`, `out-of-scope`, `rule` or `acceptance`. Use for relevant requirements and related diagrams. |
| `conflicts` | Array of `{items: [item IDs], refs: [anchor IDs]}`. Use an empty array if none. Every conflicting item belongs to a conflict. Cite distinct excerpts for both positions, and cite at least one of those excerpts on each item. The renderer links both positions. |

For partial input, use `source.note` for a short coverage warning naming the missing material and what cannot be verified. It appears after the overview. When another semantic check is unresolved, the first distinct reason from those findings appears beside the coverage warning. Put the most consequential issue first and write its reason for the reader. Keep review details in the appendix.

Placement follows the existing fields. Overview and key points are quick. Diagrams, blocking decisions, actions, risks and questions are main. Other decisions and details appear in the appendix. A reviewed brief with full source coverage and only overview and key points uses the shorter layout with a direct evidence entry. Preserve P0 material at the depth needed for accurate use. Never move a blocker to the appendix just to pass the limit.

## Semantic review

`audit.semantic` has `checks` and `findings`. The required check names are `fidelity`, `redundancy`, `coverage`, `visuals` and `decisions`. Record `pass`, `fail`, or `unresolved`. Use `not-applicable` for visuals and decisions only if absent.

Each failed or unresolved check needs a finding such as:

```json
{
  "check": "redundancy",
  "path": "diagrams[0].title",
  "reason": "Caption repeats the overview without adding a relationship.",
  "repair": "Name the relationship shown and remove the duplicate prose."
}
```

Paths name existing model fields or `main`, `quick` or `sourceText`. Failures block output. Use unresolved only where checking depends on unavailable information or where the original is ambiguous. Set audit status to `needs-review` with a brief reader-facing warning. Use unresolved coverage for partial sources. Known gaps and faithfully described conflicts can still pass semantic review.

The CLI accepts regular UTF-8 files, up to 4 MiB for the model and 32 MiB for the source. Invalid encoding, special files and inputs above the limit get input diagnostics. Run `node scripts/render.mjs model.json --source source.txt --check` for a JSON result. A failed check exits 1 and returns diagnostic stages, paths and messages. Distinguish a malformed model (`structure`), a deterministic content limit or duplicate (`budget`) and a failure reported by the Agent review (`semantic`). Use `--out new-directory` in place of `--check` to render.
