#!/usr/bin/env python3
"""Inspect failing GitHub PR checks and extract a bounded failure snippet.

Stdlib-only helper for the `fix-ci` skill. It uses the GitHub CLI (`gh`).

Usage:
  python inspect_pr_checks.py [--repo .] [--pr <number|URL>] [--json]
                              [--max-lines 200] [--context 20]

Exit codes:
  0  no failing checks
  1  failing checks found
  2  environment or usage error (gh missing, not authenticated, PR not found)
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys

ERROR_PATTERN = re.compile(
    r"(?i)(\berror\b|\berr!|failed|failure|exception|traceback|panic|"
    r"assert(ion)?|expected|received|fatal|##\[error\]|exit code|"
    r"\bfail\b|segfault|timed out|timeout)"
)
RUN_LINK = re.compile(
    r"https?://[^/\s]+/([^/\s]+)/([^/\s]+)/actions/runs/(\d+)(?:/job/(\d+))?"
)
FAIL_STATES = {
    "FAILURE",
    "ERROR",
    "CANCELLED",
    "TIMED_OUT",
    "ACTION_REQUIRED",
    "STARTUP_FAILURE",
    "STALE",
}
PASS_STATES = {"SUCCESS", "SKIPPED", "NEUTRAL", "PASS", "SKIPPING"}


def gh_env() -> dict:
    env = os.environ.copy()
    env["GH_PROMPT_DISABLED"] = "1"
    env["GIT_TERMINAL_PROMPT"] = "0"
    env.setdefault("PYTHONIOENCODING", "utf-8")
    return env


def run_gh(args: list, cwd: str, timeout: int = 120) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["gh", *args],
        cwd=cwd,
        env=gh_env(),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
    )


def fail(message: str) -> "NoReturn":
    print(f"ERROR: {message}", file=sys.stderr)
    raise SystemExit(2)


def ensure_gh(cwd: str) -> None:
    try:
        version = run_gh(["--version"], cwd, timeout=30)
    except FileNotFoundError:
        fail(
            "GitHub CLI (`gh`) not found on PATH. Install it from "
            "https://cli.github.com and run `gh auth login`."
        )
    if version.returncode != 0:
        fail(f"`gh --version` failed: {version.stderr.strip() or version.stdout.strip()}")
    auth = run_gh(["auth", "status"], cwd, timeout=30)
    if auth.returncode != 0:
        detail = (auth.stderr or auth.stdout).strip()
        fail(
            "`gh` is not authenticated. Run `gh auth login` (repo + workflow "
            f"scopes) and retry.\n{detail}"
        )


def resolve_pr(repo: str, pr: str | None) -> dict:
    args = ["pr", "view"]
    if pr:
        args.append(pr)
    args += ["--json", "number,url,title,headRefName,baseRefName"]
    result = run_gh(args, repo)
    if result.returncode != 0 or not result.stdout.strip():
        fail(
            "Could not resolve the pull request"
            + (f" `{pr}`" if pr else " for the current branch")
            + f": {result.stderr.strip() or result.stdout.strip()}"
        )
    try:
        return json.loads(result.stdout)
    except json.JSONDecodeError as error:
        fail(f"Unexpected `gh pr view` output: {error}")


def list_checks(repo: str, number: int) -> list:
    field_sets = [
        "name,state,bucket,link,description,workflow",
        "name,state,bucket,link,workflow",
        "name,state,bucket,link",
        "name,state,link",
    ]
    last_error = ""
    for fields in field_sets:
        result = run_gh(
            ["pr", "checks", str(number), "--json", fields], repo, timeout=120
        )
        stdout = result.stdout.strip()
        if stdout.startswith("["):
            try:
                return json.loads(stdout)
            except json.JSONDecodeError:
                pass
        last_error = result.stderr.strip() or stdout
    fail(f"Could not list PR checks: {last_error}")


def classify(check: dict) -> str:
    bucket = str(check.get("bucket") or "").lower()
    if bucket in ("pass", "skipping"):
        return "pass"
    if bucket == "fail":
        return "fail"
    if bucket == "pending":
        return "pending"
    state = str(check.get("state") or "").upper()
    if state in PASS_STATES:
        return "pass"
    if state in FAIL_STATES:
        return "fail"
    if state in ("PENDING", "QUEUED", "IN_PROGRESS", "WAITING", "REQUESTED"):
        return "pending"
    return "fail"


def actions_target(link: str):
    match = RUN_LINK.search(link or "")
    if not match:
        return None
    owner, repo, run_id, job_id = match.groups()
    return {
        "owner": owner,
        "repo": repo,
        "run_id": run_id,
        "job_id": job_id,
    }


def fetch_log(target: dict, repo: str) -> tuple:
    """Return (log_text, source) — source describes where it came from."""
    slug = f"{target['owner']}/{target['repo']}"
    failed = run_gh(
        ["run", "view", target["run_id"], "--repo", slug, "--log-failed"],
        repo,
        timeout=180,
    )
    text = (failed.stdout or "").strip()
    if failed.returncode == 0 and text:
        return text, "run --log-failed"
    if target.get("job_id"):
        job_log = run_gh(
            ["api", f"repos/{slug}/actions/jobs/{target['job_id']}/logs"], repo
        )
        job_text = (job_log.stdout or "").strip()
        if job_log.returncode == 0 and job_text:
            return job_text, f"job {target['job_id']}"
    full = run_gh(
        ["run", "view", target["run_id"], "--repo", slug, "--log"], repo, timeout=180
    )
    full_text = (full.stdout or "").strip()
    if full.returncode == 0 and full_text:
        return full_text, "run --log"
    return "", ""


def extract_snippet(log: str, max_lines: int, context: int) -> str:
    lines = log.splitlines()
    if not lines:
        return ""
    hits = [index for index, line in enumerate(lines) if ERROR_PATTERN.search(line)]
    if not hits:
        tail = lines[-max_lines:]
        return "\n".join(tail)
    spans = []
    for hit in hits:
        start = max(0, hit - context)
        end = min(len(lines), hit + context + 1)
        if spans and start <= spans[-1][1]:
            spans[-1] = (spans[-1][0], max(spans[-1][1], end))
        else:
            spans.append((start, end))
    out = []
    budget = max_lines
    for index, (start, end) in enumerate(spans):
        if budget <= 0:
            break
        if index > 0 and start > spans[index - 1][1]:
            out.append("…")
            budget -= 1
        chunk = lines[start:end]
        if len(chunk) > budget:
            chunk = chunk[:budget]
            out.extend(chunk)
            budget -= len(chunk)
            break
        out.extend(chunk)
        budget -= len(chunk)
    return "\n".join(out)


def inspect_check(check: dict, repo: str, max_lines: int, context: int) -> dict:
    link = str(check.get("link") or "")
    target = actions_target(link)
    item = {
        "name": check.get("name") or "(unnamed)",
        "state": check.get("state") or "",
        "bucket": check.get("bucket") or "",
        "workflow": check.get("workflow") or "",
        "link": link,
        "external": target is None,
        "runId": target["run_id"] if target else None,
        "logSource": "",
        "snippet": "",
        "logError": "",
    }
    if target is None:
        return item
    log, source = fetch_log(target, repo)
    if not log:
        item["logError"] = "logs not available yet or not readable with gh"
        return item
    item["logSource"] = source
    item["snippet"] = extract_snippet(log, max_lines, context)
    return item


def print_human(payload: dict) -> None:
    pr = payload["pr"]
    checks = payload["checks"]
    failing = payload["failing"]
    print(f"PR #{pr.get('number')} — {pr.get('title', '')}")
    print(f"{pr.get('url', '')} ({pr.get('headRefName', '')} → {pr.get('baseRefName', '')})")
    print(f"Failing checks: {len(failing)} of {len(checks)}")
    for check in failing:
        marker = " (external; not GitHub Actions)" if check["external"] else ""
        print(f"\n=== {check['name']} [{check['state']}] {check['workflow']}{marker}")
        if check["link"]:
            print(check["link"])
        if check["external"]:
            continue
        if check["logError"]:
            print(f"[{check['logError']}]")
            continue
        if check["snippet"]:
            print(f"----- log snippet ({check['logSource']}) -----")
            print(check["snippet"])
        else:
            print("[no error lines found in the log]")


def parse_args(argv: list) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="inspect_pr_checks.py",
        description="Fetch failing GitHub PR checks and print a bounded failure snippet.",
    )
    parser.add_argument(
        "--repo",
        default=".",
        help="Path inside the repository (default: current directory).",
    )
    parser.add_argument(
        "--pr",
        default=None,
        help="PR number or URL (default: the current branch's PR).",
    )
    parser.add_argument("--json", action="store_true", help="Machine-readable output.")
    parser.add_argument(
        "--max-lines",
        type=int,
        default=200,
        help="Maximum log lines in the snippet (default: 200).",
    )
    parser.add_argument(
        "--context",
        type=int,
        default=20,
        help="Context lines around each error line (default: 20).",
    )
    return parser.parse_args(argv)


def main(argv: list) -> int:
    args = parse_args(argv)
    repo = os.path.abspath(args.repo)
    if not os.path.isdir(repo):
        fail(f"--repo is not a directory: {args.repo}")
    max_lines = max(10, min(args.max_lines, 2000))
    context = max(0, min(args.context, 200))

    ensure_gh(repo)
    pr = resolve_pr(repo, args.pr)
    number = int(pr["number"])
    checks = list_checks(repo, number)
    normalized = [
        {
            "name": check.get("name") or "(unnamed)",
            "state": check.get("state") or "",
            "bucket": check.get("bucket") or "",
            "workflow": check.get("workflow") or "",
            "link": check.get("link") or "",
            "description": check.get("description") or "",
        }
        for check in checks
    ]
    failing_raw = [check for check in checks if classify(check) == "fail"]
    failing = [
        inspect_check(check, repo, max_lines, context) for check in failing_raw
    ]
    payload = {
        "pr": pr,
        "checks": normalized,
        "failing": failing,
        "summary": {
            "total": len(normalized),
            "failing": len(failing),
            "pending": sum(1 for check in checks if classify(check) == "pending"),
            "passed": sum(1 for check in checks if classify(check) == "pass"),
        },
    }
    if args.json:
        print(json.dumps(payload, ensure_ascii=False, indent=2))
    else:
        print_human(payload)
    return 1 if failing else 0


if __name__ == "__main__":
    try:
        raise SystemExit(main(sys.argv[1:]))
    except subprocess.TimeoutExpired as error:
        print(f"ERROR: gh command timed out: {error}", file=sys.stderr)
        raise SystemExit(2)
