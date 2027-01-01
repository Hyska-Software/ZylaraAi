#!/usr/bin/env python3
"""Profile a CSV/TSV file: shapes, types, missing values and basic stats.

Stdlib-only helper for the `data-analysis` skill.

Usage:
  python profile_csv.py data.csv [--delimiter ,] [--max-rows 200000] [--json]

Exit codes: 0 on success, 1 on data/IO errors, 2 on usage errors.
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import os
import sys
from collections import Counter
from datetime import datetime


def detect_delimiter(sample: str) -> str:
    first_line = sample.splitlines()[0] if sample.splitlines() else ""
    candidates = [",", ";", "\t", "|"]
    counts = {delim: first_line.count(delim) for delim in candidates}
    best = max(counts, key=counts.get)
    return best if counts[best] > 0 else ","


def parse_number(value: str):
    text = value.strip()
    if not text:
        return None
    try:
        if "," in text and "." in text:
            text = text.replace(",", "")
        elif text.count(",") == 1 and text.count(".") == 0 and len(text.split(",")[1]) == 3:
            text = text.replace(",", "")
        return float(text)
    except ValueError:
        return None


def parse_date(value: str):
    text = value.strip()
    if len(text) < 8:
        return None
    for fmt in ("%Y-%m-%d", "%Y-%m-%d %H:%M:%S", "%d/%m/%Y", "%m/%d/%Y", "%Y/%m/%d"):
        try:
            datetime.strptime(text[:19] if "%H" in fmt else text[:10], fmt)
            return True
        except ValueError:
            continue
    return None


def profile_column(values: list) -> dict:
    total = len(values)
    missing = sum(1 for value in values if not value.strip())
    present = [value.strip() for value in values if value.strip()]
    numbers = [num for num in (parse_number(value) for value in present) if num is not None]
    numeric_ratio = len(numbers) / len(present) if present else 0.0
    date_count = sum(1 for value in present if parse_date(value))
    date_ratio = date_count / len(present) if present else 0.0
    if present and numeric_ratio >= 0.9:
        kind = "number"
    elif present and date_ratio >= 0.8:
        kind = "date"
    else:
        kind = "text"
    stats = {
        "column": "",
        "type": kind,
        "count": total,
        "missing": missing,
        "missing_pct": round(missing / total * 100, 1) if total else 0.0,
        "unique": len(set(present)),
    }
    if kind == "number" and numbers:
        ordered = sorted(numbers)
        stats.update(
            {
                "min": ordered[0],
                "max": ordered[-1],
                "mean": round(sum(ordered) / len(ordered), 4),
                "median": ordered[len(ordered) // 2],
            }
        )
    else:
        stats["top"] = Counter(present).most_common(5)
    return stats


def profile(path: str, delimiter: str | None, max_rows: int) -> dict:
    with open(path, "r", encoding="utf-8-sig", errors="replace", newline="") as handle:
        sample = handle.read(8192)
        handle.seek(0)
        delim = delimiter or detect_delimiter(sample)
        reader = csv.reader(handle, delimiter=delim)
        try:
            header = next(reader)
        except StopIteration:
            raise ValueError("empty file: no header row")
        header = [name.strip() or f"column_{index + 1}" for index, name in enumerate(header)]
        columns = [[] for _ in header]
        row_count = 0
        incomplete = 0
        for row in reader:
            if row_count >= max_rows:
                break
            row_count += 1
            if len(row) < len(header):
                incomplete += 1
            for index in range(len(header)):
                columns[index].append(row[index] if index < len(row) else "")
    profiles = []
    for name, values in zip(header, columns):
        stats = profile_column(values)
        stats["column"] = name
        profiles.append(stats)
    return {
        "file": os.path.basename(path),
        "rows": row_count,
        "columns": len(header),
        "delimiter": delim,
        "incomplete_rows": incomplete,
        "column_profiles": profiles,
    }


def print_human(result: dict) -> None:
    print(f"File: {result['file']}")
    print(f"Rows: {result['rows']} · Columns: {result['columns']} · Delimiter: {result['delimiter']!r}")
    if result["incomplete_rows"]:
        print(f"Incomplete rows: {result['incomplete_rows']}")
    print()
    for stats in result["column_profiles"]:
        extra = ""
        if stats["type"] == "number":
            extra = f"min={stats['min']} max={stats['max']} mean={stats['mean']} median={stats['median']}"
        else:
            top = ", ".join(f"{value!r}×{count}" for value, count in stats["top"][:3])
            extra = f"top=[{top}]"
        print(
            f"{stats['column']}: {stats['type']} · missing {stats['missing']} ({stats['missing_pct']}%) "
            f"· unique {stats['unique']} · {extra}"
        )


def main(argv: list) -> int:
    parser = argparse.ArgumentParser(
        prog="profile_csv.py",
        description="Profile a CSV/TSV file (types, missing values, stats).",
    )
    parser.add_argument("path", help="CSV/TSV file path")
    parser.add_argument("--delimiter", default=None, help="Force a delimiter (default: auto)")
    parser.add_argument("--max-rows", type=int, default=200000, help="Rows to scan (default: 200000)")
    parser.add_argument("--json", action="store_true", help="Print JSON instead of a table")
    args = parser.parse_args(argv)
    if not os.path.isfile(args.path):
        print(f"ERROR: file not found: {args.path}", file=sys.stderr)
        return 1
    try:
        result = profile(args.path, args.delimiter, max(1, args.max_rows))
    except ValueError as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 1
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print_human(result)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
