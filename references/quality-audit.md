# Information quality audit

Do not detect AI authorship. Detect missing or ambiguous information relevant to the reader's goal.

Ask only applicable questions:
- What is the actual claim, scope and status (idea, plan, decision, completed result)?
- What facts or evidence support it? Are dates, measures, denominators or sources missing?
- For a proposed action: who owns it, what is the deadline, what is success, what are the dependencies?
- Do two passages contradict each other? Show both references; do not silently resolve.
- Is a relationship explicit, inferred or absent?
- Would a reader make a different decision if a missing condition were known?

Keep source gaps in questions, including why they matter and evidence for the relevant context. Do not manufacture gaps in short informational texts just to fill a section. No numeric quality score is required. A document full of slogans may honestly have no actionable information.

For clarification documents, honor the author's explicit list and priority of open decisions. An assertion in an earlier chapter is not a confirmed rule if a later decision table marks it pending. Surface contradictions in scope, status, schedule or permissions before proposing additional gaps. Do not invent meeting duration, deadlines or alternative latency when the source already gives an acceptance requirement. Cite both conflicting passages. Keep lower-priority source decisions in the appendix, not omitted or replaced by speculative questions.


## Review outcomes

Review the final model as a reader would see it. Check overview against diagram captions, labels and rows, and decisions against actions, risks and questions. Remove low-value paraphrases even when their wording differs. Confirm the model preserves every essential source condition, labels every proposal or inference, preserves the difference between undergoing a review and passing it, and describes each edge, quantity and unit accurately. Check coverage for both inaccessible source and critical facts. Record failed or unresolved checks with a path, reason and fix in [the Reader Model](model-v2.md).

Read each plan independently. If an explicit prerequisite could change whether it happens, put the prerequisite and the planned action in the same claim with the relevant evidence. Keep a proposal's recorded approval status with the proposal. For example, use a plan for “If storage is approved, verify six data sets next month” and a separate proposal for “Thursday was suggested as the exercise day and is still awaiting approval.” Keep the number of data sets already verified in the factual claim.
