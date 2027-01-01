# Analysis checklist reference

## Before computing

- [ ] Question and metric definition written (numerator, denominator, filters,
      time window, unit).
- [ ] Dataset shape known (rows, columns, period, source file/table).
- [ ] Columns profiled: type, missing %, unique count, min/max; suspicious
      columns inspected (ids, dates, currencies, free text).

## Cleaning record

| Step | Rows before | Rows after | Why |
| --- | --- | --- | --- |
| drop missing in `amount` | 12,480 | 12,401 | 79 rows without amount |
| dedupe by `order_id` | 12,401 | 12,397 | 4 duplicated ids |

Rules:

- Do not silently drop or change rows; count every step.
- Missing values: prefer explicit filtering and explain; if filling, say with
  what (0, mean, median, previous value).
- Percentages must sum to 100; shares use the same denominator.
- **Money**: use `decimal.Decimal` or integers in cents; round at the end; state
  currency. Do not average percentages — average the numerator and denominator.
- Dates: parse explicitly or ISO; use equal-length periods when comparing.
- Joins: assert row count after the join; check duplicate keys in the right side
  (fan-out).

## Common pitfalls

- Survivorship bias: only complete rows present.
- Mixing periods (partial current month vs full previous month).
- Averages of averages; weighted vs unweighted.
- Comparing currency or units without converting.
- Outliers caused by data entry errors; look at min/max before averaging.
- Time zone shifts in timestamps.

## Sanity checks

- Totals: sum of parts equals the whole; percentages sum to 100%.
- Recompute two headline numbers with a second method (different filter or
  SQL/Pandas).
- Inspect 3–5 raw rows behind a surprising aggregate.
- Check the count of filtered-out rows is plausible.

## Report template

```markdown
**Answer** — <one sentence with the headline number and unit>.

| Metric | Value | Notes |
| --- | --- | --- |
| … | … | … |

**Method** — source file/table, window, filters, formula.
**Caveats** — missing data, sample size, assumptions.
```

- Answer first; methodology second; caveats last.
- Headline numbers in the text must match the table and the computed output.
- If the data cannot answer the question, say what is missing instead of
  estimating silently.
