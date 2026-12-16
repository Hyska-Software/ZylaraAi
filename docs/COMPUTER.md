# Computer use — contract

> Status: local Windows backend + graphical Docker. Per-action approval with
> screenshot, durable audit, rate limit, control banner and screenshot
> sent to vision models. No mouse/keyboard automation without consent.

## Capabilities

`AgentCapabilities`:

- `computerUse` — screenshot + click/keyboard;
- `screenCapture` — read-only (screenshot/window list/UI tree);
- `browserUse` — Chromium/Edge browser isolated per conversation, controlled by CDP;
- `dockerExecution` — required for per-agent Docker image override.

All start as `false` and only remove access. The tools only enter the turn
catalog when the corresponding capability is on.

## Tools (Code profile)

| Tool | Approval | Effect |
| --- | --- | --- |
| `computer_screenshot` | no (read) | PNG in `<app-data>/computer/<conversation>/`, dimensions and image for vision models |
| `computer_windows` | no (read) | lists id/title/app of the windows |
| `computer_ui_tree` | no (read) | accessibility tree (name/type/bounds/id) |
| `computer_click` | outside Autonomous | move + left/right/middle click |
| `computer_type` | outside Autonomous | types into focus; approval shows only the length |
| `computer_key` | outside Autonomous | key combination |
| `computer_focus` | outside Autonomous | focuses a window by id |
| `browser_open` | outside Autonomous | opens http(s) in the default browser (local) or Chromium (Docker); the page is operated by the tools above |

`RiskClass::Computer` produces `Ask` outside Autonomous mode; in Autonomous the
action runs directly. The card uses
`ApprovalDetail::ComputerAction` with action, target, coordinates/URL, text
length (never the text) and target screenshot via
`computer_screenshot_preview`. The options are **Allow once** and **Deny**;
there is no persistent grant. Without an approval channel the tool fails closed
(`APPROVAL_UNAVAILABLE`).

## Audit and limits

- `computer_sessions` and `computer_actions` record backend, conversation, agent,
  turn, tool, target (coordinates/URL/length), decision, result and error.
- They never record typed text, screenshot bytes or secrets; the preview reads the
  file in `<app-data>/computer` and the renderer only receives a validated data URL.
- `computer_max_actions_per_turn` (default 20) and
  `computer_max_actions_per_hour` (default 120) fail before approval with
  `COMPUTER_RATE_LIMIT`.
- The first action opens the session; the end of the turn (`done`/error/cancellation)
  closes the session. Commands: `list_computer_actions`,
  `list_computer_sessions`, `list_active_computer_sessions`,
  `stop_computer_session`, `stop_all_computer_sessions`.
- While there is an active session, the agent thread header shows the compact
  notice and **Stop** for that conversation. Outside it (other layouts or
  sessions in other threads), `ComputerControlBanner` remains as a fail-safe,
  showing agent/thread/backend and **Stop all** (closes the sessions and the
  turns).

## Backends

### Local (Windows)

- Screenshot via `System.Drawing`/`System.Windows.Forms` (virtual screen).
- Input via `user32` `SetCursorPos`/`mouse_event` and `SendKeys`.
- Windows via `Get-Process`; focus via `WScript.Shell.AppActivate`.
- UI tree via UI Automation (`UIAutomationClient`).
- Requires a trusted workspace at runtime (a folder chosen by the user or an
  internal folder created by the application per conversation).

### Docker

- Default image published at `ghcr.io/hyska-software/zylara-computer:latest`
  (workflow `computer-image.yml`); a local image from
  `docker/computer/` also works (Xvfb + openbox + Chromium + xdotool + scrot + RFB).
  The app offers **Download image** in Settings → Agents → Private desktop and
  in the Screen panel error; it does not pull automatically.
- A stopped engine is not an image error: before downloading/validating the image and before
  the desktop's `docker run`, the backend checks the engine and, if Docker Desktop
  is installed, opens the app and waits up to 120 s for the daemon (`workspace::docker`).
  The UI also exposes **Start Docker** with the code `DOCKER_DAEMON_UNAVAILABLE`.
- Container `<computerDockerContainer>-<conversationId>` started on the first
  screenshot, with `--cap-drop ALL`, `no-new-privileges`, limits and
  `--network none`.
- Viewing and control use RFB integrated into the panel. Two servers listen
  only on the container loopback: one is read-only and the other accepts input.
  A WebSocket bridge on loopback, with a random single-use token, forwards
  the bytes via `docker exec`/`socat`. No graphical port of the container is
  published on the host and the flow also works with the Docker network disabled.
- The agent runs `scrot`/`xdotool`/`wmctrl` via `docker exec`.

## Images for the model

- `computer_screenshot` returns up to 2 images per turn in `ToolOutcome.images`.
- The harness resizes to 1280 px and saves JPEG in
  `<app-data>/tool-images/<uuid>.jpg`; the DB stores **only path/metadata**.
- Vision models receive the image in the tool result (Anthropic:
  `tool_result` with `image` blocks; Responses: `function_call_output` with
  `input_image`; Google: `inlineData`; Chat Completions: a `user` message
  labeled after the result). Non-vision models receive only the text/UI tree.
- The image enters the context budget and is not frozen in the prompt.

### CDP browser

`browser_open` opens a **local** Chromium/Edge session in **headless** mode
(profile isolated per conversation, random CDP port on loopback). The browser does not
open any system window: the page is drawn by the CDP screencast inside
the agent panel **Browser** tab, which also provides tabs, address bar
and human control. The page tools are:

| Tool | Approval | Effect |
| --- | --- | --- |
| `browser_open` / `browser_navigate` | outside Autonomous | navigates in the controlled browser |
| `browser_snapshot` | no | URL/title, accessibility tree with `e1…` refs and screenshot |
| `browser_click` / `browser_type` / `browser_press` | outside Autonomous | interacts by ref/key; the `type` card shows only the length |
| `browser_extract` | no | visible page text (fixed script, 30k chars limit) |
| `browser_tabs` | no | lists tabs |
| `browser_wait` | no | waits 50–5000 ms |
| `browser_download` | outside Autonomous | clicks the ref and waits for the file in the downloads folder |

Browser security:

- only `http`/`https`; blocks `file://`, `chrome://`, `devtools://` and
  `javascript:`;
- profile and downloads outside the user's personal profile;
- no model-controlled `Runtime.evaluate` (fixed scripts only);
- the page never shares an origin with the app WebView;
- graphical Docker continues to be operated by screenshot/xdotool in this phase.
- The desktop/browser tools belong to the **Code profile**: the agent needs to have a
  workspace at runtime to receive the catalog and the approval channel. When
  there is no linked folder, the application creates an internal folder per conversation;
  this does not waive capabilities, policies or approval for actions.

- The panel and `browser_open` resolve the same conversation downloads folder:
  `<workspace>/downloads`, including when the workspace is internal. Changing the
  folder updates the existing session before confirming the change. If the destination
  cannot be confirmed, the session is closed and the change is not saved, since
  a lost response may have applied the change even after an error.

## Agent panel (right sidebar)

The Agents layout gained a dockable/overlay panel with **Screen**,
**Routines**, **Browser** and **Data** tabs (`AgentPanel`). The workspace tools panel
(`CodePanel`) remains separate: the two surfaces alternate in the same
dock.

- **Screen** uses the RFB stream on the private desktop and continuous local capture on Windows;
  `computer_preview` remains available for initial capture and fallback.
  The interface controls allow taking over, handing back and expanding the view.
  On Windows the user interacts directly with the physical computer, not with the
  mirrored image.
- **Routines** lists/creates/runs and shows `agent_routine_runs`.
- **Browser** uses the CDP screencast and forwards mouse and keyboard events through the
  panel when the user takes over; the backend validates control before every input.
  Potentially pressed keys and buttons are kept in memory per tab,
  including when the CDP response is lost. When handing back control, the backend
  waits for the release events under the conversation lock; if they fail,
  control remains with the user. Closing a tab from the panel also requires the
  prior cleanup. The record is not persisted nor does it store the CDP text field.
  Each control takeover has a generation emitted by the backend; keyboard,
  mouse, text insertion, navigation, tab management and hand-back requests use the
  generation they had when they entered the queue. After handing back and taking over
  again, old events are refused, including if they arrive late over IPC. If the browser
  process is reopened during the same possession, the generation also changes.
- **Data** shows identity/model/capabilities, usage, memory, tasks, queue and
  audit.

Environment per agent (`agents.computer_environment`):

```text
auto | private_desktop | this_computer | browser | off
```

`auto` follows `executionEnvironment`; `private_desktop` forces Docker;
`this_computer` forces local Windows; `browser` removes the desktop tools;
`off` removes computer and browser. “Cloud desktop” appears disabled as
**Coming soon** (local-first).

## Audit before the action (gateway)

Every computer/browser tool goes through `tools::code::computer::run`, which:

1. applies capability, environment, pause and rate limit;
2. writes a `pending` row in `computer_actions` **before** executing;
3. executes the action;
4. closes the row with `result`, decision, error, duration and `ended_at`.

If the process dies midway, boot marks `pending` as `interrupted`. The row
also stores `policy_rule` (`computer.risk`) and `initiator` (`human`/`goal_round`).
It never records typed text, clipboard or screenshot bytes.

## Graphical desktop isolation

The Docker container is **per conversation**:

```text
<computerDockerContainer>-<conversationId>
```

Two agents/threads never share the same Xvfb, clipboard or Chromium. Each
container has the label `zylara.owner=zylara`, does not publish graphical ports on the host and is
removed on session Stop, boot cleanup and `docker_cleanup`.

## Desktop actions

Besides screenshot/click/type/key/focus/windows/UI tree:

- `computer_drag` — drag between coordinates;
- `computer_scroll` — mouse wheel at a coordinate;
- `computer_move` — move the pointer without clicking;
- `computer_wait` — waits 50–5000 ms;
- `computer_clipboard` — read/write with approval; write shows only the length.

`computer_clipboard` and `computer_drag`/`scroll`/`move` also go through the title
denylist and the app policy.

## App and host policy

Settings:

- `computerAllowedApps` / `computerBlockedApps` — allow/deny by process or
  title; the denylist wins and is applied before any input.
- `browserAllowedDomains` / `browserBlockedDomains` — hosts/suffixes; the denylist
  wins. An empty allowlist frees public hosts.
- `browserAllowPrivateHosts` — localhost/RFC1918; default on for local dev.
- cloud metadata (`169.254.169.254`, `metadata.google.internal`) is always
  blocked.
- `computerAllowUnattendedBrowser` — allows the browser in routines/tasks without an approval
  card; the desktop remains fail-closed.

## Interactive takeover in the panel

The Browser panel, when “Take over control” is active:

- pointer, wheel and keys are forwarded to CDP after letterbox conversion;
- the agent is paused in the backend and only returns with “Hand back to agent”;
- events use `Input.dispatchMouseEvent` and `Input.dispatchKeyEvent`, not
  `element.click()`/`value=`. IME interaction and the fidelity of some shortcuts
  depend on the WebView and still need specific validation.

The control switch is serialized per conversation and identifies the target (desktop or
browser), preventing a takeover of one surface from authorizing input on the other.
Physical desktop possession also blocks local and browser automation from
other conversations, since they all share the same Windows.

To ask for help with login, CAPTCHA or another blocker, the agent can use
`ask_user` with the `header` field equal to `computer_desktop` or `computer_browser`
and offer a completion option. In the Agents layout, the card opens the corresponding
tab; this **does not** grant control nor answer the question. The user
must take over and hand back control in the panel and then answer the card. In these
requests, the free text field is disabled to avoid accidental sending of
credentials through the structured answer.
The request blocks new
actions and cancels a pending approval; the transfer is only confirmed after
the action in progress finishes. Release invalidates the interactive channel. With the connection
lost or after restarting, the agent does not resume automatically: the user must
take over and hand back control explicitly. After handing back, the agent's first action
must observe the environment with `computer_screenshot` or `browser_snapshot`.
Transfers are audited without
recording keys, text, clipboard or frames.

## Security limits

- 4,000 characters per `computer_type`; 80 per key combination.
- Per-action approval; there is no persistent automatic grant in this version.
- Conservative title denylist (password managers, banks, UAC,
  “password”, “credential”): input/focus fails closed
  (`COMPUTER_SENSITIVE_WINDOW`). The list is heuristic and does not replace
  human review of the approval.
- The CDP browser is a local process with a profile isolated per conversation; the host
  policy must not be mistaken for a complete network firewall.
- Local macOS/Linux not yet implemented.

## Tests

- `computer::tests` (backend by settings, SendKeys escaping).
- `policy::tests::computer_control_asks_outside_autonomous_and_is_allowed_inside_it`.
- `db::tests::computer_audit_records_actions_without_text_and_counts_limits`.
- `harness::tests::tool_screenshots_are_persisted_as_paths_and_replayed_only_for_vision_models`.
- `providers::*::tests` (image blocks per protocol).
- `computer::browser::tests` (http/https URL, sanitized profile, CDP refs,
  host/private/metadata allow/deny and transfer with a simulated CDP server,
  including lost responses and concurrency).
- `computer::tests::graphical_container_is_isolated_per_conversation` and
  `screenshot_retention_removes_old_files_and_empty_dirs`.
- `db::tests::computer_audit_pending_action_is_finished_or_interrupted`.
- Real CDP integration (ignored by default):
  `cargo test --lib local_cdp_browser_navigates_snapshots_and_types -- --ignored`.
- Real integration (ignored by default):
  `cargo test --lib docker_graphical_backend_screenshot_and_click -- --ignored`
  after `docker build -t zylara/computer:test docker/computer`. The test starts the
  container, captures 1440×900, clicks and removes the container.
- RFB bridge and real backend transfer (ignored by default):
  `cargo test --lib rfb_input_is_cleared_on_disconnect_and_control_revocation -- --ignored --nocapture`.
  With the same local image and the container network disabled, the test sends a key
  and a button over RFB, temporarily withholds the cleanup in the disposable container and
  verifies that the agent tool fails closed until the hand-back completes.
  It also verifies the mandatory observation and the invalidation of the old connection;
  it does not cover the Tauri/noVNC interface end to end.
