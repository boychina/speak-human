# Reader evaluation

[Fixtures](fixtures.json) defines 20 synthetic source documents across the five Reader types, with a reading task, gold answers and critical facts. Cases include repeated prose, a long document with a final exception, conflicting requirements, 12 pending decisions, a table, parallel steps, incomplete source, important constraints and cases where a figure adds no value.

## Prepare and reproduce

```sh
node evals/benchmark.mjs prepare /path/to/new-fixtures-dir
node evals/benchmark.mjs check-models /path/to/model-dir
node evals/benchmark.mjs score /path/to/observations.json
node evals/regression.mjs /path/to/new-regression-output
node evals/pilot.mjs /path/to/new-pilot-dir
```

The first command generates `original.md` and `questions.json` per case. Gold answers stay in the corpus. Run locally with synthetic or authorized inputs. For condition A, use the original. For B, give the same model the same source and task and ask for an ordinary concise summary without Reader instructions. For C, use the project Skill and share the rendered brief with its appendix. Store C models as `<caseId>.json` in the model directory. Keep the prompts, model/version and report formats consistent across runs. The structural check validates candidate models and reports each missing or failed case. The [requirements example](../examples/requirements/model.json) is a committed C regression fixture, authored alongside the reference.

The regression command renders all 20 hand-authored C fixtures, preserving the model, source, HTML, report Markdown and evidence Markdown. It is a reproducible rendering and validation check. The pilot command packages A original text, B ordinary summaries and C offline HTML into three counterbalanced groups of 20 tasks. It rotates order between groups. Give each reader one group from `reader-packets/`; keep `assignments.json` and `artifact-lengths.json` private. The latter records authored text lengths in each arm. The B summaries and C models were authored in the same development session and were exposed to the reference. Use these packets for an exploratory pilot. For a formal comparison, generate fresh outputs without gold access and keep graders independent.

Use the same questions across conditions. Randomize conditions across readers, counterbalance by document type, and give each reader a source only once. Hide condition labels from graders where possible. Record human observations and artifact grading in separate files. Report counts, case coverage and uncertainty before comparing scores.

## Observation format

Human run:

```json
{
  "mode": "human",
  "observations": [
    {"caseId":"rollback-window","condition":"A","participant":"p1","seconds":74,"correctAnswers":["threshold","content"]}
  ]
}
```

Use anonymous reader IDs and task completion time from first seeing the document through submitting the answers. Grade each complete answer against the gold response. The runner rejects repeat exposure to the same case for one reader.

Artifact grading:

```json
{
  "mode": "artifact",
  "observations": [
    {
      "caseId":"retention-conflict","condition":"C","retainedFacts":["dispute"],
      "hallucinations":0,"totalUnits":1,"duplicateUnits":0,"visibleLength":38,
      "visualsCorrect":0,"visualsTotal":0,"matchedPending":["log-retention"],"extraPending":0
    }
  ]
}
```

The entries above illustrate the schema. For artifact grading, count retained critical facts in the explanation and applicable details using gold IDs. Record whether a fact appears only in an evidence quote, so the reader burden is visible during review. Count unsupported critical facts individually. Count main semantic units across prose, tables and figures, and count each unnecessary repetition once. Count only default authored content for visible length, using English words and Chinese non-whitespace characters. For visual accuracy, grade independently verifiable relations, conditions, values and units. Use zero denominator if absent. Separately record whether a visual was useful for the stated reader task, especially for cases tagged `visual: none`. Match pending decisions with the supplied IDs, including appendix decisions, and count spurious decisions.

The runner reports task time and accuracy for human observations. It reports retained facts, unsupported facts, semantic repetition, visible length, visual accuracy and pending decision precision/recall for artifact observations. Both output per-condition counts, case coverage and per-type breakdowns. Rates without observations or denominators are null. Node tests cover corpus preparation, structural validation and scoring arithmetic. Semantic judgments still come from a reviewer or Agent.

## Targets to validate

Compare C with A for 50% lower median task time and with B for higher understanding accuracy. Aim for at least 95% critical-fact retention, zero invented critical facts and at least 95% visual semantic accuracy. Results below these targets should be described with the measured sample size and uncertainty. The initial sample, fixtures and scoring checks do not establish a human outcome.
