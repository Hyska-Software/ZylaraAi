---
title: Computer use
description: Give an agent a private desktop inside Docker, watch it in the Screen tab, and approve each action.
---

Computer use lets an agent operate a graphical environment: take screenshots, click, type,
scroll and read window contents. On Zylara the environment is a **private desktop** running
in a Docker container, shown live in the **Screen** tab.

## Requirements

- Docker Desktop or Docker Engine installed and running.
- The computer-use image downloaded once (it is large and is not pulled automatically).
- An agent with the **Computer use** capability and a **Computer environment** that is not
  **Off**.

Local control of your real desktop is supported on Windows only. On macOS and Linux the
private desktop container is the supported path; "Desktop in the cloud" is not available yet.

## Setup

Open **Settings → Agents → Private desktop (computer use)**:

| Control | Purpose |
| --- | --- |
| **Computer use image** | Image used for the container |
| **Download image** | Pulls it before the first session |
| **Start Docker** | Starts the daemon and waits up to 120 seconds for it |
| **Computer use container** | Shows the container state |
| **Actions per turn** | Default 120 (mutating actions) |
| **Actions per hour** | Default 600 (mutating actions) |
| **Clean up containers** | Removes stopped containers and leftovers |
| **Diagnostics** | Checks Docker, the image and the container |

The **Screen** tab shows a help card when something is missing, with **Install/open Docker
Desktop…**, **Download image**, **Configure Docker** and, for development, **Local build**.

Per agent, the **Works in** selector sets the environment: **Automatic**, **Private desktop
(Docker)**, **This computer**, **Browser** or **Off**.

## What the agent can do

| Action | Notes |
| --- | --- |
| Observe desktop or browser | `computer_observe` returns an annotated screenshot, element refs and an observation generation. On the desktop the elements are scoped to the active window (and its popup) by default, the visible windows and screen geometry are listed, pages use `offset`/`limit` beyond 60 elements, and a diff shows what changed since the previous observation (`ocr: true` appends recognized screen text) |
| Click, double-click, right-click, move, drag, scroll | Pointer control (`computer_act`) |
| Type text, press keys | Keyboard control (`computer_act`) |
| Manage windows | `focus`, `minimize`, `maximize`, `restore` a window by its id from the window list (`minimize`/`maximize`/`restore` default to the active window); the resulting state is verified |
| Wait | `wait` pauses for a fixed time; `wait_for` polls until an element, title, app or URL condition matches (or disappears) and returns a fresh generation to act on directly |
| Read text | `extract` reads the active window text with UI Automation (desktop) or the page text (browser); `find_text` runs Windows OCR on the local desktop |
| Clipboard read/write | Explicit actions |
| Browser (CDP) | An isolated browser, controlled through the controlled-browser capability |

Each grounded action must present the generation from the latest `computer_observe` (or successful
`wait_for`); after a mutating action the agent observes again or uses `wait_for` before the next
ref-based step. The read-only ops (`wait`, `wait_for`, `list_windows`, `extract`, `tabs`,
`find_text`) are allowed in **Observe** mode and do not consume the action budget. On Windows the
desktop backend is native (no PowerShell per action); the private desktop uses a persistent agent
inside the container. The legacy fine-grained tools stay callable for compatibility but are no
longer shown to models.

Each step is a tool call, so the thinking block shows exactly what the agent did and in which
order.

## Approvals and limits

- Outside **Autonomous**, an action raises an approval card (**Allow once** / **Deny**). You can
  also grant **Always for this session** or **Always for this agent**; the grant is scoped to one
  application or host, never workspace/global, and an explicit deny rule always wins.
- **Actions per turn** and **Actions per hour** cap the loop; the defaults are 120 and 600 and
  count only mutating actions. Observations, waits, extracts and snapshots do not consume the
  budget.
- Sensitive windows are denied by a built-in list, and **Settings → Agents** adds allow and
  deny lists for desktop apps and for browser hosts.
- An audit trail records actions; typed text is not stored.
- Network access follows the controlled-browser host policy.

## Taking over

The Screen tab is interactive when you need it:

| Control | Effect |
| --- | --- |
| **Take control** | Your keyboard and mouse drive the desktop |
| **Return to the agent** | Gives control back |
| `Ctrl+Alt+Shift+Q` | Releases the keyboard immediately |
| **Stop** (top bar) | Stops the current turn |
| **Stop everything** (Activity) | Stops every running turn |

## Limitations

- The private desktop is a container: it has its own filesystem and no access to your files
  unless you copy them in.
- Screenshots are images; text extraction depends on the accessibility tree, which many Linux
  apps expose only partially. The private desktop has no UI Automation text extraction, OCR or
  element-based `wait_for`; for web pages use the controlled browser target.
- `find_text` and `observe { ocr: true }` need the local Windows desktop and a Windows OCR
  language pack; without one they report `COMPUTER_OCR_UNAVAILABLE`.
- The controlled browser uses an isolated profile per conversation, so it does not inherit your
  logged-in browser profile; sign in inside the Browser panel when a site needs it.
- The image is large; the first download can take a while, and the container starts on demand.
- Computer use does not replace the Code tools: for file work, a workspace is faster and more
  reliable.
- The CDP-controlled browser is a separate headless process per conversation; Chromium opened by
  the agent inside the private desktop is operated through screenshots and pointer/keyboard
  events for now.

Next: [Plugins](/docs/plugins).
