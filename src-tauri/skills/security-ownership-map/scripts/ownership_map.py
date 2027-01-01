#!/usr/bin/env python3
"""Build a security ownership map from a repository's git history.

Stdlib-only helper for the `security-ownership-map` skill.

Usage:
  python ownership_map.py --repo . --out ownership-map
      [--since "12 months ago"] [--until <date>]
      [--sensitive-config references/sensitive-patterns.csv]
      [--stale-days 365] [--owner-share 0.5]

Outputs (inside --out):
  people.csv   person,email,commits,files_touched,sensitive_touches
  files.csv    path,touches,authors,bus_factor,last_touch,sensitive_tags
  edges.csv    person_email,path,touches,last_touch
  summary.json totals, sensitive files, orphaned sensitive code, hotspots,
               hidden owners

Prints `OK <out> <commits> <authors> <files>` on success and exits 0.
Exits 1 with `ERROR: ...` on failure.
"""
from __future__ import annotations

import argparse
import csv
import fnmatch
import json
import os
import re
import subprocess
import sys
from collections import defaultdict
from datetime import datetime, timedelta, timezone

COMMIT_MARK = "__C__"
BOT_PATTERN = re.compile(r"(bot|dependabot|renovate|github-actions)", re.IGNORECASE)
DEFAULT_PATTERNS = [
    ("**/auth/**", "auth", "1.0"),
    ("**/crypto/**", "crypto", "1.0"),
    ("**/security/**", "security", "1.0"),
    ("**/oauth/**", "oauth", "1.0"),
    ("**/jwt/**", "auth", "1.0"),
    ("**/*.pem", "secrets", "1.0"),
    ("**/*.key", "secrets", "1.0"),
    ("**/*secret*", "secrets", "0.8"),
    ("**/*token*", "tokens", "0.8"),
    ("**/*password*", "auth", "0.8"),
]


def fail(message: str) -> "NoReturn":
    print(f"ERROR: {message}", file=sys.stderr)
    raise SystemExit(1)


def load_patterns(path: str) -> list:
    if not path:
        return DEFAULT_PATTERNS
    if not os.path.isfile(path):
        fail(f"sensitive config not found: {path}")
    patterns = []
    with open(path, "r", encoding="utf-8") as handle:
        for raw in handle:
            line = raw.strip()
            if not line or line.startswith("#"):
                continue
            parts = [part.strip() for part in line.split(",")]
            if len(parts) < 2 or parts[0].lower() == "pattern":
                continue
            weight = parts[2] if len(parts) > 2 else "1.0"
            patterns.append((parts[0], parts[1], weight))
    return patterns or DEFAULT_PATTERNS


def normalize_path(path: str) -> str:
    path = path.replace("\\", "/").strip()
    if " => " in path:
        # Renames: "old => new" or "{old => new}" (the target path wins).
        if "{" in path and "}" in path:
            before, rest = path.split("{", 1)
            inner, after = rest.split("}", 1)
            old, _, new = inner.partition(" => ")
            path = (before + (new or old) + after).strip()
        else:
            path = path.split(" => ", 1)[1].strip()
    return path.strip('"')


def path_matches(raw_pattern: str, path: str) -> bool:
    pattern = raw_pattern.strip().lower().replace("\\", "/")
    if not pattern:
        return False
    path = path.lower()
    base = path.rsplit("/", 1)[-1]
    if pattern.startswith("**/"):
        pattern = pattern[3:]
    if pattern.endswith("/**"):
        directory = pattern[:-3]
        return (
            path == directory
            or path.startswith(directory + "/")
            or ("/" + directory + "/") in ("/" + path)
        )
    if any(ch in pattern for ch in "*?["):
        return (
            fnmatch.fnmatch(path, pattern)
            or fnmatch.fnmatch(base, pattern)
            or fnmatch.fnmatch(path, "*/" + pattern)
        )
    return (
        base == pattern
        or path == pattern
        or path.startswith(pattern + "/")
        or ("/" + pattern + "/") in ("/" + path)
    )


def sensitive_tags(path: str, patterns: list) -> list:
    tags = []
    for pattern, tag, _weight in patterns:
        if path_matches(pattern, path) and tag not in tags:
            tags.append(tag)
    return tags


def parse_iso(value: str):
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def iso(value) -> str:
    if value is None:
        return ""
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat()


def git_log(repo: str, since: str, until: str) -> str:
    command = ["git", "-C", repo, "log", "--no-merges", "--numstat", "-M"]
    command.append(f"--pretty=format:{COMMIT_MARK}%H%x1f%an%x1f%ae%x1f%aI")
    if since:
        command.append(f"--since={since}")
    if until:
        command.append(f"--until={until}")
    try:
        result = subprocess.run(
            command,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=600,
        )
    except FileNotFoundError:
        fail("`git` not found on PATH")
    except subprocess.TimeoutExpired:
        fail("git log timed out; narrow the range with --since/--until")
    if result.returncode != 0:
        fail(f"git log failed: {result.stderr.strip() or result.stdout.strip()}")
    return result.stdout


def collect(repo: str, since: str, until: str) -> dict:
    """Collect people, file touches and commit counts from `git log --numstat`."""
    commits = 0
    commit_counts = defaultdict(int)
    people = {}
    file_authors = defaultdict(lambda: defaultdict(int))
    file_touches = defaultdict(int)
    file_last = {}
    seen_commits = set()
    current = None

    for line in git_log(repo, since, until).splitlines():
        if line.startswith(COMMIT_MARK):
            parts = line[len(COMMIT_MARK):].split("\x1f")
            if len(parts) < 4:
                current = None
                continue
            sha, name, email, date = parts[0], parts[1].strip(), parts[2].strip().lower(), parts[3].strip()
            if sha in seen_commits:
                current = None
                continue
            seen_commits.add(sha)
            commits += 1
            if BOT_PATTERN.search(name) or BOT_PATTERN.search(email):
                current = None
                continue
            current = {"sha": sha, "name": name, "email": email, "date": parse_iso(date)}
            commit_counts[email] += 1
            people.setdefault(email, name)
            continue
        if current is None or not line.strip():
            continue
        fields = line.split("\t")
        if len(fields) < 3:
            continue
        path = normalize_path(fields[-1])
        if not path:
            continue
        file_authors[path][current["email"]] += 1
        file_touches[path] += 1
        when = current["date"]
        if when is not None and (path not in file_last or when > file_last[path]):
            file_last[path] = when

    return {
        "commits": commits,
        "commit_counts": commit_counts,
        "people": people,
        "file_authors": file_authors,
        "file_touches": file_touches,
        "file_last": file_last,
    }


def bus_factor(authors: dict) -> int:
    if not authors:
        return 0
    counts = sorted(authors.values(), reverse=True)
    total = sum(counts)
    if total <= 0:
        return 0
    covered = 0
    for index, value in enumerate(counts, start=1):
        covered += value
        if covered * 2 >= total:
            return index
    return len(counts)


def build(data: dict, patterns: list, stale_days: int, owner_share: float) -> dict:
    file_authors = data["file_authors"]
    file_touches = data["file_touches"]
    file_last = data["file_last"]
    now = datetime.now(timezone.utc)
    stale_before = now - timedelta(days=stale_days)

    person_stats = {
        email: {
            "name": name,
            "commits": int(data["commit_counts"].get(email, 0)),
            "files": set(),
            "sensitive_touches": 0,
        }
        for email, name in data["people"].items()
    }
    tag_owners = defaultdict(lambda: defaultdict(int))
    tag_totals = defaultdict(int)
    files = []
    edges = []

    for path in sorted(file_authors):
        author_counts = file_authors[path]
        tags = sensitive_tags(path, patterns)
        last = file_last.get(path)
        owners = []
        for email, count in sorted(author_counts.items(), key=lambda item: (-item[1], item[0])):
            stats = person_stats.setdefault(
                email,
                {"name": email, "commits": 0, "files": set(), "sensitive_touches": 0},
            )
            stats["files"].add(path)
            if tags:
                stats["sensitive_touches"] += count
            owners.append({"email": email, "name": stats["name"], "touches": count})
            edges.append(
                {
                    "person_email": email,
                    "path": path,
                    "touches": count,
                    "last_touch": iso(last),
                }
            )
        if tags:
            for tag in tags:
                tag_totals[tag] += file_touches[path]
                for email, count in author_counts.items():
                    tag_owners[tag][email] += count
        files.append(
            {
                "path": path,
                "touches": file_touches[path],
                "authors": len(author_counts),
                "bus_factor": bus_factor(author_counts),
                "last_touch": iso(last),
                "sensitive_tags": tags,
                "owners": owners,
            }
        )

    people = []
    for email in sorted(person_stats):
        stats = person_stats[email]
        people.append(
            {
                "email": email,
                "name": stats["name"],
                "commits": stats["commits"],
                "files_touched": len(stats["files"]),
                "sensitive_touches": stats["sensitive_touches"],
            }
        )

    sensitive_files = [entry for entry in files if entry["sensitive_tags"]]
    stale = []
    hotspots = []
    for entry in sensitive_files:
        last = parse_iso(entry["last_touch"])
        if last is not None and last < stale_before:
            stale.append(entry)
        if entry["bus_factor"] <= 1:
            hotspots.append(entry)

    hidden_owners = []
    for tag in sorted(tag_totals):
        total = tag_totals[tag]
        if total <= 0:
            continue
        for email, count in sorted(tag_owners[tag].items(), key=lambda item: (-item[1], item[0])):
            share = count / total
            if share >= owner_share:
                hidden_owners.append(
                    {
                        "person": email,
                        "name": person_stats.get(email, {}).get("name", email),
                        "controls": tag,
                        "share": round(share, 3),
                        "touches": count,
                    }
                )

    def trim(entry: dict) -> dict:
        return {
            "path": entry["path"],
            "tags": entry["sensitive_tags"],
            "touches": entry["touches"],
            "bus_factor": entry["bus_factor"],
            "last_touch": entry["last_touch"],
        }

    summary = {
        "generated_at": iso(now),
        "stale_days": stale_days,
        "totals": {
            "commits": data["commits"],
            "authors": len(people),
            "files": len(files),
            "sensitive_files": len(sensitive_files),
        },
        "sensitive_files": [trim(entry) for entry in sensitive_files],
        "bus_factor_hotspots": [trim(entry) for entry in hotspots],
        "orphaned_sensitive_code": [trim(entry) for entry in stale],
        "hidden_owners": hidden_owners,
    }
    return {"people": people, "files": files, "edges": edges, "summary": summary}


def write_outputs(out_dir: str, model: dict) -> None:
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, "people.csv"), "w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["person", "email", "commits", "files_touched", "sensitive_touches"])
        for person in model["people"]:
            writer.writerow(
                [
                    person["name"],
                    person["email"],
                    person["commits"],
                    person["files_touched"],
                    person["sensitive_touches"],
                ]
            )
    with open(os.path.join(out_dir, "files.csv"), "w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["path", "touches", "authors", "bus_factor", "last_touch", "sensitive_tags"])
        for entry in model["files"]:
            writer.writerow(
                [
                    entry["path"],
                    entry["touches"],
                    entry["authors"],
                    entry["bus_factor"],
                    entry["last_touch"],
                    ";".join(entry["sensitive_tags"]),
                ]
            )
    with open(os.path.join(out_dir, "edges.csv"), "w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["person_email", "path", "touches", "last_touch"])
        for edge in model["edges"]:
            writer.writerow([edge["person_email"], edge["path"], edge["touches"], edge["last_touch"]])
    with open(os.path.join(out_dir, "summary.json"), "w", encoding="utf-8") as handle:
        json.dump(model["summary"], handle, ensure_ascii=False, indent=2)


def parse_args(argv: list) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="ownership_map.py",
        description="Build a security ownership map (people-to-file) from git history.",
    )
    parser.add_argument("--repo", default=".", help="Repository path (default: current directory).")
    parser.add_argument("--out", default="ownership-map", help="Output directory (default: ownership-map).")
    parser.add_argument("--since", default="", help='Git date lower bound, e.g. "12 months ago".')
    parser.add_argument("--until", default="", help="Git date upper bound.")
    parser.add_argument(
        "--sensitive-config",
        default="",
        help="CSV with pattern,tag,weight (one per line, # comments allowed).",
    )
    parser.add_argument(
        "--stale-days",
        type=int,
        default=365,
        help="A sensitive file untouched for this many days is orphaned (default: 365).",
    )
    parser.add_argument(
        "--owner-share",
        type=float,
        default=0.5,
        help="Share of a sensitive tag above which an owner is hidden (default: 0.5).",
    )
    return parser.parse_args(argv)


def main(argv: list) -> int:
    args = parse_args(argv)
    repo = os.path.abspath(args.repo)
    if not os.path.isdir(repo):
        fail(f"repo is not a directory: {args.repo}")
    probe = subprocess.run(
        ["git", "-C", repo, "rev-parse", "--is-inside-work-tree"],
        capture_output=True,
        text=True,
    )
    if probe.returncode != 0 or probe.stdout.strip() != "true":
        fail(f"not a git repository: {args.repo}")
    patterns = load_patterns(args.sensitive_config)
    data = collect(repo, args.since, args.until)
    model = build(data, patterns, max(1, args.stale_days), max(0.05, min(args.owner_share, 1.0)))
    write_outputs(args.out, model)
    totals = model["summary"]["totals"]
    print(
        f"OK {args.out} {totals['commits']} commits {totals['authors']} authors "
        f"{totals['files']} files {totals['sensitive_files']} sensitive"
    )
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main(sys.argv[1:]))
    except KeyboardInterrupt:
        print("ERROR: cancelled", file=sys.stderr)
        raise SystemExit(1)
