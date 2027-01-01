# Routines reference

## Schedule fields (`routine_create` / `routine_update`)

| Field | Rule |
| --- | --- |
| `title` | ≤ 80 chars, names the routine |
| `prompt` | ≤ 8192 chars, self-contained instructions for the unattended run |
| `scheduleKind` | `interval` or `daily` (required on create) |
| `intervalMinutes` | 5–10080 (interval schedules) |
| `hour` / `minute` | local time 0–23 / 0–59 (daily schedules) |
| `daysOfWeek` | bitmask: Monday=1, Tuesday=2, Wednesday=4, Thursday=8, Friday=16, Saturday=32, Sunday=64; default 127 |
| `enabled` | pause/resume without deleting |
| `triggerKind` | `schedule` (default) or `event` |
| `eventKind` | `channel.message` or `task.status` (for event triggers) |
| `eventFilter` | optional filter string for the event |

Schedules use local time; `interval` starts from the routine's next run.

## Prompt template for unattended runs

```
Goal: <what should be true or known after this run>
Context: <data sources, files, channels, thresholds — exact names/ids>
Steps:
1. <collect/check …>
2. <compare with the last value/threshold …>
If something is missing or stale: <fallback — skip, report, or use last known with a note>
Output: <short format: status, numbers, changes since last run, what needs attention>
Stop: <when the run is complete; do not do extra work>
```

Rules:

- The run cannot ask the user questions — include explicit handling for
  missing data and for failure.
- Keep it idempotent: running twice in a row should not duplicate work or
  messages.
- Do not include secrets in the prompt; refer to the data source instead.
- Keep the output short; unexpected findings only, not everything checked.

## Examples

- **Daily summary** — daily at 08:30, weekdays (`daysOfWeek: 31`): "Summarize
  the open tasks and channels since yesterday; list the 3 most urgent items
  with owners and links."
- **Hourly check** — interval 60: "Check whether the deploy status page shows
  an incident; report only if status changed since the last run."
- **Event trigger** — event `channel.message` filtered to a keyword: "When a
  message asks about an incident, search the runbooks channel and answer with
  the linked runbook."

## Lifecycle

1. `routine_list` → see existing routines (id, title, schedule, enabled, next run).
2. `routine_create` → returns the routine id; tell the user the schedule and
   when it will run next.
3. `routine_update` → change schedule/prompt/enabled; omitted fields stay.
4. `routine_delete` → remove when no longer needed; confirm with the user first.
