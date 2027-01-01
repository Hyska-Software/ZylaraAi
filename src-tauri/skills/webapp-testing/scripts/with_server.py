#!/usr/bin/env python3
"""Start one or more servers, wait for their ports, run a command, then stop them.

Stdlib-only helper for the `webapp-testing` skill.

Usage:
  python with_server.py --server "npm run dev" --port 5173 -- python test_app.py
  python with_server.py --server "python server.py" --port 3000 \
                        --server "npm run dev" --port 5173 -- python test_app.py

Options:
  --server <cmd>   Command to start (repeatable).
  --port <port>    TCP port that must accept connections (one per --server).
  --timeout <secs> Seconds to wait for all ports (default: 60).
  --cwd <dir>      Working directory for servers and the command (default: .).
  --keep-on-failure  Leave servers running if the command fails (print pids).

Exit codes: the command's exit code, or 1 if a server fails to become ready,
or 2 for usage/environment errors.
"""
from __future__ import annotations

import argparse
import os
import socket
import subprocess
import sys
import tempfile
import time


def wait_for_port(port: int, timeout: float) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.settimeout(0.5)
            if sock.connect_ex(("127.0.0.1", port)) == 0:
                return True
        time.sleep(0.15)
    return False


def start_server(command: str, cwd: str):
    """Start a server logging to a temporary file (no pipe deadlock)."""
    log = tempfile.TemporaryFile(mode="w+", encoding="utf-8", errors="replace")
    creation = 0
    if os.name == "nt":
        creation = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    proc = subprocess.Popen(
        command,
        cwd=cwd,
        shell=True,
        stdout=log,
        stderr=subprocess.STDOUT,
        stdin=subprocess.DEVNULL,
        creationflags=creation,
    )
    return proc, log


def stop_process(proc: subprocess.Popen) -> None:
    if proc.poll() is not None:
        return
    try:
        if os.name == "nt":
            subprocess.run(
                ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                capture_output=True,
                text=True,
            )
        else:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
    except Exception:  # noqa: BLE001 - cleanup must never fail the run
        pass


def tail(log, lines: int = 20) -> str:
    try:
        log.flush()
        log.seek(0)
        output = log.read() or ""
    except Exception:  # noqa: BLE001
        return ""
    return "\n".join(output.splitlines()[-lines:])


def parse_args(argv: list) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="with_server.py",
        description="Manage dev servers around a browser test command.",
    )
    parser.add_argument("--server", action="append", default=[], help="Command to start (repeatable).")
    parser.add_argument("--port", action="append", type=int, default=[], help="Port for each --server.")
    parser.add_argument("--timeout", type=float, default=60.0, help="Seconds to wait for ports (default 60).")
    parser.add_argument("--cwd", default=".", help="Working directory (default .)")
    parser.add_argument(
        "--keep-on-failure",
        action="store_true",
        help="Keep servers running when the command fails (prints pids).",
    )
    parser.add_argument("command", nargs=argparse.REMAINDER, help="Command after `--`")
    return parser.parse_args(argv)


def main(argv: list) -> int:
    args = parse_args(argv)
    command = list(args.command)
    if command and command[0] == "--":
        command = command[1:]
    if not args.server:
        print("ERROR: at least one --server is required (use --help)", file=sys.stderr)
        return 2
    if len(args.port) != len(args.server):
        print("ERROR: provide one --port for each --server", file=sys.stderr)
        return 2
    if not command:
        print("ERROR: missing the command to run after `--`", file=sys.stderr)
        return 2
    cwd = os.path.abspath(args.cwd)
    if not os.path.isdir(cwd):
        print(f"ERROR: --cwd is not a directory: {args.cwd}", file=sys.stderr)
        return 2

    started = []
    try:
        for spec, port in zip(args.server, args.port):
            print(f"[with_server] starting: {spec} (port {port})", flush=True)
            proc, log = start_server(spec, cwd)
            started.append((spec, port, proc, log))
        for spec, port, proc, log in started:
            if proc.poll() is not None:
                print(
                    f"ERROR: server exited before becoming ready: {spec}\n{tail(log)}",
                    file=sys.stderr,
                )
                return 1
            if not wait_for_port(port, args.timeout):
                print(
                    f"ERROR: port {port} did not open within {args.timeout:.0f}s for `{spec}`\n{tail(log)}",
                    file=sys.stderr,
                )
                return 1
        print("[with_server] all servers ready", flush=True)
        result = subprocess.run(command, cwd=cwd)
        if result.returncode != 0 and args.keep_on_failure:
            print(
                "[with_server] command failed; servers kept: "
                + ", ".join(f"{spec} (pid {proc.pid})" for spec, _port, proc, _log in started),
                file=sys.stderr,
            )
            started.clear()
        return result.returncode
    except FileNotFoundError as error:
        print(f"ERROR: command not found: {error}", file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        print("[with_server] interrupted", file=sys.stderr)
        return 130
    finally:
        for _spec, _port, proc, log in started:
            stop_process(proc)
            try:
                log.close()
            except Exception:  # noqa: BLE001
                pass


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
