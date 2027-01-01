# KPI design reference

## Hierarchy

1. **Outcome metric** — the single measure of whether the goal is being met
   (e.g. weekly active teams, net revenue retention, time-to-first-value).
2. **Driver metrics** (2–4) — levers the team can move that explain the outcome
   (activation rate, onboarding completion, product engagement).
3. **Guardrails** — what must not get worse (quality/error rate, support load,
   latency, cost, churn, complaints).

Avoid: vanity metrics (page views without a decision), more than 4 drivers,
metrics without an owner or a decision tied to them.

## Metric brief (one per KPI)

| Field | Content |
| --- | --- |
| Name | Short, consistent name |
| Question | What decision does this metric inform? |
| Definition | Numerator, denominator, grain (user/team/order), filters |
| Window | Time window and comparison (e.g. 7-day rolling vs previous week) |
| Source | Table/event/survey and refresh cadence |
| Owner | Team responsible |
| Baseline | Current value with date |
| Target | Target and threshold that triggers action |
| Guardrails | Metrics that must not degrade |
| Validation | How to check data quality and metric correctness |

## Validation

- Recompute the metric from raw events for one segment.
- Confirm the denominator is not silently shrinking (e.g. only tracked users).
- Check for seasonality: compare week over week and year over year when
  possible.
- Watch for Goodhart effects: pair rate metrics with volume and quality
  guardrails.

## Reporting cadence

- Weekly/period update: actual vs target vs prior period; a short note on the
  drivers (verified/likely/unresolved) and what the team will do.
- Every metric card shows value, change, comparison period and status vs target.
- If a metric is unreliable this period, say so instead of showing a number.
