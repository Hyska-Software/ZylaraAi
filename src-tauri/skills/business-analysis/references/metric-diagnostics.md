# Metric diagnostics reference

## Rule out data problems first

- Tracking/definition change in the window? Compare event counts and schema.
- Duplicates, missing periods, timezone shift, partial last day/week/month.
- Pipeline delay: is the latest data complete?
- Compare the same period lengths and the same filters as the baseline.

## Decompositions

### Contribution by segment

For metric M and segments s (channel, plan, region, cohort):

```
delta_total = sum_s (value_s_now - value_s_before)
share_s     = (value_s_now - value_s_before) / delta_total    (when delta_total ≠ 0)
```

Sort segments by absolute contribution; the top 2–3 usually explain most of
the movement. Check that shares sum to 100% (mind the sign when the total
decreased).

### Rate × volume

If M = rate × volume (e.g. orders = conversion × sessions):

```
delta_M ≈ delta_rate × volume_before + rate_before × delta_volume + delta_rate × delta_volume
```

Report which term dominates and confirm the split with actual numbers.

### Funnel steps

For each step: volume and conversion from the previous step; identify the step
with the largest drop change. Only compare funnels with the same definition.

### Cohorts / mix

Check whether the movement comes from a cohort entering/leaving (retention
curves) or from a mix shift (a growing segment has a different rate).

## Calibration language

| Label | Means | Example |
| --- | --- | --- |
| Verified | computed from the data and cross-checked | "Churn rose 0.4 pt; 0.3 pt came from the SMB cohort (verified in the table)" |
| Likely | consistent with data and context, not proven | "The checkout change likely contributed; traffic and conversion were stable before it" |
| Unresolved | insufficient data | "Whether price caused the drop cannot be tested with this volume" |

Avoid causal verbs ("caused", "drove") for likely/unresolved drivers.

## Checklist

- [ ] Metric definition, window and comparison window stated.
- [ ] Data quality issues checked and documented.
- [ ] Contribution table sums to the total delta.
- [ ] Top drivers labeled verified/likely/unresolved.
- [ ] Recommendation tied to verified drivers; unresolved items have next data
      needed.
