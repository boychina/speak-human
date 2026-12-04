# Evaluation plan (not a benchmark result)

Start with 20 anonymized or synthetic documents: technical proposals, requirements, project reports, informational explainers and meeting minutes. Include contradictory passages, unclear responsibility, estimates, exceptions, numerical comparisons, no-diagram documents and incomplete source. The committed account migration example is synthetic; never commit confidential work material.

Compare A original, B ordinary AI summary, C Speak Human. Use the same reader task and model where applicable, blind graders to condition, counterbalance assignment so a reader does not learn answers by rereading the same source. Define gold answers and critical facts before generating summaries.

Record time to complete questions, answer correctness, critical fact retention, unsupported claims, diagram semantic accuracy and action clarity where relevant. Report sample size, document type, per-condition scores and uncertainty; do not infer causation from uncontrolled runs.

Initial targets to validate: 50% lower median task time vs original, better accuracy than plain summary, at least 95% critical fact retention and diagram accuracy, zero invented critical facts. Never claim targets are achieved without measurements. See [starter cases](cases.md).
