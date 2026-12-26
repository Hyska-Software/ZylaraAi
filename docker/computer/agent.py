#!/usr/bin/env python3
"""Zylara graphical desktop agent (stdio JSON-lines).

The host keeps one `docker exec -i ... zylara-agent --stdio` process per
conversation, so actions reuse a single channel instead of spawning a new
`docker exec` for every screenshot/click. All desktop work stays inside the
isolated container on DISPLAY=:99.
"""
import base64
import json
import os
import subprocess
import sys
import time
import uuid

ENV = dict(os.environ)
ENV["DISPLAY"] = ENV.get("DISPLAY") or ":99"


def run(argv, timeout=20, input_bytes=None, check=True):
    proc = subprocess.run(
        argv,
        input=input_bytes,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        timeout=timeout,
        env=ENV,
    )
    if check and proc.returncode != 0:
        message = proc.stderr.decode("utf-8", "replace").strip()
        raise RuntimeError(f"{argv[0]} failed ({proc.returncode}): {message}")
    return proc


def screenshot(_args=None):
    path = f"/tmp/zylara-shot-{uuid.uuid4().hex}.png"
    try:
        run(["scrot", "-o", path])
        with open(path, "rb") as handle:
            raw = handle.read()
        if len(raw) < 24 or raw[:8] != b"\x89PNG\r\n\x1a\n":
            raise RuntimeError("COMPUTER_SCREENSHOT_INVALID: scrot did not return a PNG")
        width = int.from_bytes(raw[16:20], "big")
        height = int.from_bytes(raw[20:24], "big")
        return {
            "data_base64": base64.b64encode(raw).decode("ascii"),
            "width": width,
            "height": height,
        }
    finally:
        try:
            os.unlink(path)
        except OSError:
            pass


def click(args):
    x = int(args["x"])
    y = int(args["y"])
    button = args.get("button") or "left"
    clicks = max(1, min(3, int(args.get("clicks") or 1)))
    number = {"right": "3", "middle": "2"}.get(button, "1")
    run(["xdotool", "mousemove", str(x), str(y), "click", "--repeat", str(clicks), number])
    return {"x": x, "y": y, "button": button, "clicks": clicks}


def type_text(args):
    text = args.get("text") or ""
    if not text:
        return {"typed": 0}
    # argv form never goes through a shell; empty chunks are skipped.
    run(["xdotool", "type", "--clearmodifiers", "--delay", "20", "--", text], timeout=30)
    return {"typed": len(text)}


def key(args):
    combo = (args.get("key") or "").strip()
    if not combo:
        raise RuntimeError("COMPUTER_KEY_INVALID: empty combination")
    run(["xdotool", "key", "--clearmodifiers", combo])
    return {"key": combo}


def _parse_windows():
    proc = run(["wmctrl", "-lx"], check=False)
    if proc.returncode != 0 or not proc.stdout.strip():
        proc = run(["wmctrl", "-l"], check=False)
    active_id = ""
    active_proc = run(["xdotool", "getactivewindow"], check=False)
    if active_proc.returncode == 0:
        active_id = active_proc.stdout.decode("utf-8", "replace").strip()
    items = []
    for raw_line in proc.stdout.decode("utf-8", "replace").splitlines():
        parts = raw_line.split(None, 4)
        if len(parts) >= 4:
            window_id = parts[0]
            if len(parts) == 5:
                app = parts[2]
                title = parts[4]
            else:
                app = parts[2] if len(parts) > 3 else ""
                title = " ".join(parts[3:])
            if title.strip():
                items.append({
                    "id": window_id,
                    "title": title.strip(),
                    "app": app,
                    "minimized": False,
                    "active": window_id == active_id,
                })
    return items


def windows(_args=None):
    return _parse_windows()


def active_window(_args=None):
    proc = run(["xdotool", "getactivewindow"], check=False)
    window_id = proc.stdout.decode("utf-8", "replace").strip() if proc.returncode == 0 else ""
    title = ""
    app = ""
    if window_id:
        name = run(["xdotool", "getwindowname", window_id], check=False)
        if name.returncode == 0:
            title = name.stdout.decode("utf-8", "replace").strip()
        cls = run(["xprop", "-id", window_id, "WM_CLASS"], check=False)
        raw = cls.stdout.decode("utf-8", "replace").strip()
        if "=" in raw:
            app = raw.split("=", 1)[1].replace('"', "").strip()
        if not title:
            item = next((entry for entry in _parse_windows() if entry["id"] == window_id), None)
            if item is not None:
                title = item["title"]
                app = app or item["app"]
    return {"title": title, "app": app}


def _window_payload(window_id, minimized=None):
    item = next((entry for entry in _parse_windows() if entry["id"] == window_id), None)
    if item is None:
        return {
            "id": window_id,
            "title": "",
            "app": "",
            "minimized": bool(minimized),
            "active": False,
        }
    if minimized is not None:
        item["minimized"] = bool(minimized)
    return item


def _required_window(args):
    window_id = str(args.get("windowId") or "").strip()
    if not window_id:
        raise RuntimeError("COMPUTER_WINDOW_INVALID: empty id")
    return window_id


def focus(args):
    window_id = _required_window(args)
    run(["wmctrl", "-ia", window_id])
    return _window_payload(window_id)


def minimize(args):
    window_id = _required_window(args)
    run(["xdotool", "windowminimize", window_id])
    return _window_payload(window_id, minimized=True)


def maximize(args):
    window_id = _required_window(args)
    run(["wmctrl", "-ir", window_id, "-b", "add,maximized_vert,maximized_horz"])
    run(["wmctrl", "-ia", window_id], check=False)
    return _window_payload(window_id)


def restore(args):
    window_id = _required_window(args)
    run(["wmctrl", "-ir", window_id, "-b", "remove,maximized_vert,maximized_horz"])
    run(["wmctrl", "-ia", window_id], check=False)
    return _window_payload(window_id, minimized=False)


def drag(args):
    from_x = int(args["fromX"])
    from_y = int(args["fromY"])
    to_x = int(args["toX"])
    to_y = int(args["toY"])
    button = "3" if args.get("button") == "right" else "1"
    run(["xdotool", "mousemove", str(from_x), str(from_y)])
    run(["xdotool", "mousedown", button])
    steps = 12
    for step in range(1, steps + 1):
        x = from_x + (to_x - from_x) * step // steps
        y = from_y + (to_y - from_y) * step // steps
        run(["xdotool", "mousemove", str(x), str(y)])
        time.sleep(0.01)
    run(["xdotool", "mouseup", button])
    return {"fromX": from_x, "fromY": from_y, "toX": to_x, "toY": to_y}


def scroll(args):
    x = int(args["x"])
    y = int(args["y"])
    delta = int(args.get("delta") or 0)
    if delta == 0:
        return {"scrolled": 0}
    button = "4" if delta > 0 else "5"
    clicks = max(1, min(20, abs(delta) // 120 or 1))
    run(["xdotool", "mousemove", str(x), str(y), "click", "--repeat", str(clicks), button])
    return {"x": x, "y": y, "delta": delta}


def move(args):
    x = int(args["x"])
    y = int(args["y"])
    run(["xdotool", "mousemove", str(x), str(y)])
    return {"x": x, "y": y}


def clipboard_read(_args):
    proc = run(["xclip", "-selection", "clipboard", "-o"], check=False)
    if proc.returncode != 0:
        return {"text": ""}
    return {"text": proc.stdout.decode("utf-8", "replace")}


def clipboard_write(args):
    text = args.get("text") or ""
    run(["xclip", "-selection", "clipboard"], input_bytes=text.encode("utf-8"))
    return {"written": len(text)}


def open_url(args):
    url = str(args.get("url") or "").strip()
    if not url.startswith(("http://", "https://")):
        raise RuntimeError("COMPUTER_URL_INVALID: only http/https are allowed")
    profile = f"/tmp/zylara-chrome-{uuid.uuid4().hex[:8]}"
    subprocess.Popen(
        [
            "chromium",
            "--no-sandbox",
            "--no-first-run",
            "--disable-dev-shm-usage",
            f"--user-data-dir={profile}",
            url,
        ],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        env=ENV,
        start_new_session=True,
    )
    return {"url": url}


OPS = {
    "screenshot": screenshot,
    "click": click,
    "type": type_text,
    "key": key,
    "focus": focus,
    "minimize": minimize,
    "maximize": maximize,
    "restore": restore,
    "active_window": active_window,
    "windows": windows,
    "ui_tree": windows,
    "drag": drag,
    "scroll": scroll,
    "move": move,
    "clipboard_read": clipboard_read,
    "clipboard_write": clipboard_write,
    "open_url": open_url,
}


def handle(request):
    request_id = request.get("id")
    op = request.get("op")
    args = request.get("args") or {}
    try:
        handler = OPS.get(op)
        if handler is None:
            raise RuntimeError(f"COMPUTER_OP_UNSUPPORTED: {op}")
        result = handler(args)
        return {"id": request_id, "ok": True, "result": result}
    except Exception as error:  # noqa: BLE001 - reported to host as a tool error
        return {"id": request_id, "ok": False, "error": str(error)}


def main():
    if "--stdio" not in sys.argv:
        print("usage: zylara-agent --stdio", file=sys.stderr)
        return 2
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            request = json.loads(line)
        except json.JSONDecodeError as error:
            response = {"id": None, "ok": False, "error": f"invalid json: {error}"}
        else:
            response = handle(request)
        sys.stdout.write(json.dumps(response, ensure_ascii=False) + "\n")
        sys.stdout.flush()
    return 0


if __name__ == "__main__":
    sys.exit(main())
