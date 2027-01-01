---
name: business-analysis
description: Use when answering a product or business question, diagnosing a metric movement, designing KPIs or sizing a market: decision-ready, evidence-backed analysis with calibrated conclusions.
---

# Business analysis

Answer a decision question with evidence: verified drivers, explicit
assumptions, confidence levels and a clear recommendation. Pair with
`data-analysis` for the actual computation. Reference files:
`references/metric-diagnostics.md`, `references/kpi-design.md`.

## Start with the decision

State in one sentence what decision the analysis informs and what would change
it. Define the metric precisely: numerator, denominator, grain, filters, time
window, unit, owner. If a definition is ambiguous, ask (`ask_user`) or state the
assumption and its impact.

## Workflow

1. **Check the data before interpreting it** (`data-analysis` checklist):
   freshness, duplicates, missing values, changing definitions or tracking,
   joins and row counts. A metric movement caused by broken data is not a
   business trend — rule this out first.
2. **Quantify the movement**: current vs comparison window, absolute and
   relative change, contribution by segment (mix), rate vs volume, funnel step.
3. **Decompose** (`references/metric-diagnostics.md`): contribution analysis
   (which segments/cohorts explain the delta), rate × volume, step conversion.
4. **Classify each driver**:
   - **Verified** — shown by the data (with the number);
   - **Likely** — consistent with data + context, not proven;
   - **Unresolved** — needs more data; say what.
5. **Recommend** next actions tied to the verified drivers, with expected
   effect and how to measure it.
6. **Calibrate the language** to the evidence: "verified/likely/unresolved",
   ranges instead of false precision, no causal claims without a comparison
   or experiment.

## KPI design

Use `references/kpi-design.md` to produce a metric brief: outcome metric,
2–4 driver metrics, guardrails (quality/cost/latency/risk), definition,
cadence, owner, target and baseline, validation plan. One primary metric per
goal; avoid vanity metrics.

## Market sizing

- Bottom-up (target customers × reachable share × price) or top-down
  (market data × share), showing every assumption as a table.
- Give a range (low/base/high) and sensitivity for the assumptions that move
  the result most.
- Label estimates as estimates; cite sources and dates for external data.

## Report shape

```
Answer — <the decision-relevant conclusion in one or two sentences>.
Evidence — <table: metric, period, value, change, share/contribution>.
Drivers — verified / likely / unresolved, each with the number.
Caveats — data limits, definitions, assumptions.
Recommendation — 1–3 actions, owner-agnostic, with how to track the result.
```

- Every number traces to a source (file, tool result or cited URL + date).
- If the question cannot be answered with the available data, say so and list
  the minimum data needed; never fabricate.
