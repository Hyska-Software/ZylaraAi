---
name: data-analysis
description: Use when analyzing a dataset (CSV, JSON, spreadsheet) with Python: profile, clean, aggregate, check quality and produce tables, charts or a report with evidence and caveats.
---

# Data analysis

Answer a question from data with verifiable numbers. Works in Chat with
`run_code` and in Code with `run_command`. Read
`references/analysis-checklist.md` before reporting.

## 1. Inspect the data

- Profile first: run the bundled helper on a CSV (`--help` for flags):

```powershell
python "<baseDir>/scripts/profile_csv.py" data.csv --json
```

  It reports rows, columns, inferred types, missing values, unique counts,
  numeric min/max/mean and the most frequent values. For JSON/XLSX, write a
  short snippet in `run_code` that prints the same shape.
- Check availability before using optional libraries: `pandas` and `openpyxl`
  may be installed — test `import pandas` first. Use the standard library
  (`csv`, `json`, `sqlite3`, `statistics`, `decimal`) when they are not; never
  install packages without the user's agreement.
- State the dataset shape, key columns and the period before computing anything.

## 2. Clarify the question

Write the question and the metric definition in one sentence: numerator,
denominator, filters, time window and unit. If a key definition is ambiguous and
changes the answer, ask with `ask_user` (short options).

## 3. Clean

- Missing values: count them per column and choose drop/fill explicitly; report
  how many rows each decision removed.
- Duplicates and keys: check duplicate ids; verify joins on a sample and watch
  fan-out (row count after a join).
- Types: trim spaces; parse dates with an explicit format or ISO; money in
  `Decimal` or integer cents, not binary floats; percentages as fractions or
  points (say which).
- Keep the raw input untouched; write derived files separately.

## 4. Analyze

- Compute with straightforward Python (or SQL via `sqlite3`); keep the code in
  the transcript or a script so the result is reproducible.
- Aggregate to the grain the question needs; validate totals (parts sum to the
  whole; period comparisons use equal windows).
- Look for outliers and surprising groups; when a number looks wrong, check
  the data before trusting it.
- Recompute 2–3 headline numbers by an independent route (different filter,
  different aggregation) to catch bugs.

## 5. Present

- **Answer first**: one or two sentences with the headline number and its unit.
- **Evidence**: a compact table of the key rows and the method (filters, window,
  formula). Optionally a `ui` block (`stat`, `chart`, `table`) validated with
  `validate_ui`; follow `data-visualization`.
- **Deliverables**: Markdown/HTML report via `create_file` (Chat) or file
  (Code); CSV output via `create_file`/`write_file`; XLSX with the
  `office-xlsx` skill's helper; PDF/DOCX with their skills.
- **Caveats**: missing data, small samples, approximations, untested
  assumptions.

## 6. Rules

- Never invent numbers, rows or sources; if the data does not contain the
  answer, say what is missing.
- Report row counts before/after every cleaning step.
- Do not echo private data unnecessarily; aggregate when possible.
