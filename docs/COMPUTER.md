# Computer use — contract

> Status: native Windows backend (SendInput/GDI/UI Automation) + graphical
> Docker with a persistent `zylara-agent` channel. Per-conversation control
> modes (`observe`/`ask`/`auto`), live activity telemetry, a view-only
> picture-in-picture viewer, screenshot approval cards, durable audit, rate
> limit, pause/resume, takeover banner and screenshots sent to vision models.
> No mouse/keyboard automation without consent; standing grants are scoped to
> the session/persona and to one app or host.

## Capabilities

`AgentCapabilities`:

- `computerUse` — screenshot + click/keyboard;
- `screenCapture` — read-only (screenshot/window list/UI tree);
- `browserUse` — Chromium/Edge browser isolated per conversation, controlled by CDP;
- `dockerExecution` — required for per-agent Docker image override.

All start as `false` and only remove access. The tools only enter the turn
catalog when the corresponding capability is on.

## Tools (Code profile)

The model-facing catalog has two tools. The legacy `computer_*`/`browser_*`
names remain executable for one compatibility release but are no longer
advertised in the prompt.

| Tool | Approval | Effect |
| --- | --- | --- |
| `computer_observe` | no (read) | captures the desktop (`target=desktop`) or the controlled browser (`target=browser`), returns a generation token, an annotated screenshot (set-of-marks boxes with ref labels) and groundable elements. Local desktop observations capture raw pixels once, scale to ≤1280 px, draw boxes in preview coordinates and encode one JPEG (no PNG round-trip); text with no image input gets the UI tree only (`Image: omitted`). Desktop params: `scope` (`active` default = foreground window + its active popup; `all` = whole desktop), `offset`/`limit` (pagination over up to 400 elements, 120 per page), `ocr` (Windows OCR text lines) |
| `computer_act` | by mode (see below) | one grounded action or a short sequence (`op:"sequence"`, `steps` 1–12, each with optional `waitFor`) using the observation generation; ref-based actions reject stale generations (`COMPUTER_STALE_OBSERVATION`) and mutating actions are refused in `observe` mode (`COMPUTER_OBSERVE_ONLY`). Sequence steps run in order in one call; a final observation is returned by default (`observe:false` skips it). `observe:true` on a single action or `wait_for` returns the next observation in the same call. **Read-only ops** (`wait`, `wait_for`, `list_windows`, `extract`, `tabs`, `find_text`) need no generation, no approval and do not consume the mutation budget. Ops: `sequence`, `click`, `double_click`, `right_click`, `drag`, `scroll`, `move`, `type`, `key`, `wait`, `wait_for`, `focus`, `minimize`, `maximize`, `restore`, `list_windows`, `clipboard`, `open`, `navigate`, `tabs`, `extract`, `find_text`, `hover`, `select`, `upload`, `download` |

Desktop observations use the UI Automation tree scoped to the foreground window
(plus its active popup) by default: actionable roles with bounds/refs, password
fields flagged, duplicates (same role/name/bounds) dropped, refs numbered over
the full element list and kept across pages. The observation also lists the
visible windows (`[win <hwnd>] app "title" active|minimized`), the virtual-screen
geometry (`Screen: WxH (origin x,y)`), and a diff against the previous
observation (`Changes since last observation: +a -r ~m`). Browser observations
use the CDP accessibility tree (interactive controls only) and report the real
viewport. A successful mutating action invalidates the generation (the element
list stays as the diff baseline); the agent observes again or uses `wait_for`
before the next ref-based step.

### Sequence, `observe` and fast observation

- `computer_act { op:"sequence", steps:[...], observe? }` executes 1–12 grounded
  interaction steps in order in one tool call. Supported steps are desktop
  `click`/`double_click`/`right_click`/`drag`/`scroll`/`move`/`type`/`key`/`wait`/
  `clipboard` and browser `click`/`double_click`/`right_click`/`scroll`/`type`/
  `key`/`press`/`open`/`navigate`/`hover`/`select`/`upload`/`download`/`wait`;
  each can carry a `waitFor` object (`element`, `role`, `title`, `app`, `url`,
  `absent`, `timeoutMs`) waited after that step. Query ops and nested sequences
  are rejected. Invalid steps fail in preflight before approval or input.
- A sequence shares one valid generation from the latest observation. For
  desktop ref steps after a mutation the ref is revalidated against a fresh
  cached UIA tree (role/name/bounds must still match; otherwise the sequence
  stops with `COMPUTER_STALE_OBSERVATION`). Browser refs after a navigation
  step are stale by definition and require a new observation. `waitFor` inside
  a sequence does not replace the sequence's refs/generation.
- Each mutating step writes its own pending `computer_actions` row (tool
  `computer_act`, `target_json.op` = step op) before running and closes it after;
  read-only steps stay out of the mutation counters. Limits are pre-checked for
  the sum of mutating steps. Cancellation, pause/takeover, a mode change to
  `observe` or an explicit deny rule stops the sequence before the next step.
- `observe` defaults to `true` for `sequence` and `false` for single ops. When
  true, the call returns a final observation (fresh generation, elements and
  screenshot; computed once) after success, or after a failure to make recovery
  actionable. `observe:false` leaves the generation invalidated. Single ops and
  `wait_for` can also set `observe:true` to avoid a separate observe turn.
- In `ask` mode a mutating sequence shows one card summarizing every step
  (typed text/value lengths only, one preview). The card's tool is
  `computer_sequence` (desktop) or `browser_sequence`; scoped grants bind to the
  canonical `app:<process>` / `host:<domain>` prefix. A step cannot switch tabs,
  open/navigate to another host than the approved one, or run after the
  foreground app/host changed; it stops with `COMPUTER_SEQUENCE_APPROVAL_REQUIRED`.
  In `auto` mode no card is shown and each step still re-checks explicit deny
  rules and controls. Per-step steps run under the batch approval flag
  (`TurnOptions.computer_sequence_approved`, internal and never deserialized),
  so they do not show another card.
- Hot path: approval preview screenshots are captured only in `ask` mode (never
  in `auto`, and only once for a sequence); post-approval foreground re-checks
  only happen after a possible approval wait. Local `observe` gathers capture,
  UIA, active window and window list concurrently, writes no intermediate PNG
  on the normal path, and returns a bounded JPEG (`Observation image: WxH`);
  coordinates remain virtual-screen pixels while boxes/labels are drawn in
  preview pixels. `wait_for` uses adaptive polling (40→240 ms desktop,
  40→200 ms browser), reuses the polled browser AX tree/meta to mint the fresh
  generation and caches each tab's CDP WebSocket URL; local UIA reads cached
  properties via `FindAllBuildCache` (bounding rectangle stays current), with
  fallback to the uncached collector. Non-vision models skip screenshot capture
  and browser captureScreenshot. `persist_tool_images` stores pre-encoded JPEG
  from computer/browser tools directly after header validation instead of
  decoding and re-encoding.

### Window management, `wait_for` and text extraction

- Window ops `focus`, `minimize`, `maximize`, `restore` take a `windowId` from
  the observation's window list (`minimize`/`maximize`/`restore` default to the
  active window). They validate the **target** window (sensitive title, app
  allow/deny) before and after approval, scope approval grants to
  `app:<target app>`, and verify the resulting state (foreground HWND / iconic /
  zoomed) instead of trusting the call. On Windows, `win::activate` retries with
  an Alt tap + `ShowWindowAsync`/`BringWindowToTop` when the foreground lock
  refuses `SetForegroundWindow`, and fails with `COMPUTER_FOCUS_FAILED` when the
  foreground did not change.
- `wait_for` polls (200 ms desktop, 250 ms browser) until every given condition
  matches: `element` (+ optional `role`), `title`, `app` (desktop), `url`
  (browser); `absent:true` inverts the match; `timeoutMs` 50–15000 (default
  5000). On success it returns a **fresh generation** (desktop: a new scoped
  UIA tree without a screenshot; browser: a snapshot with refs and screenshot),
  so the loop is `act → wait_for → act`. Timeout fails with
  `COMPUTER_WAIT_TIMEOUT`. The private desktop supports `title`/`app` only
  (`element` returns `COMPUTER_WAIT_UNSUPPORTED`).
- `list_windows` returns the visible window list; `extract` on desktop reads the
  target window's text with UI Automation `TextPattern` (fallback: names of
  Text/Document nodes, 30k chars cap, untrusted wrapper); on Docker `extract`
  returns `COMPUTER_UNSUPPORTED` (use the browser target).
- `find_text` runs Windows OCR (`Windows.Media.Ocr`) on a fresh screenshot and
  returns up to 20 matches (default 8) with text, line and absolute coordinates;
  `computer_observe { ocr: true }` appends up to 2000 chars of recognized lines.
  Requires a Windows OCR language pack (`COMPUTER_OCR_UNAVAILABLE` otherwise) and
  the local Windows desktop (`COMPUTER_UNSUPPORTED` on Docker). Password fields
  are never exposed by UI Automation, matching the screenshot policy.

### Control modes (per conversation)

`computer_control.mode` stores an explicit choice (`observe`, `ask` or `auto`;
empty means inherit). The effective mode resolves as follows:

- explicit value wins;
- otherwise an `Autonomous` conversation behaves as `auto`;
- otherwise a persona with only `screenCapture` (no `computerUse`/`browserUse`)
  behaves as `observe`;
- everything else behaves as `ask`.

`set_computer_mode` validates the choice, serializes with in-flight actions,
writes the mode, requests takeover (cancelling a pending approval), and audits
`computer.mode_changed` when a computer session already exists. It never
fabricates an active session just for an audit row.

| Mode | Observation | Input action | Notes |
| --- | --- | --- | --- |
| `observe` | allowed | rejected before approval with `COMPUTER_OBSERVE_ONLY` | read-only ops stay allowed: `wait`, `wait_for`, `list_windows`, `extract`, `tabs`, `find_text` |
| `ask` | allowed | `policy_check_with_mode(..., Edit)`: approval card unless a session/agent-scoped app or host grant matches | forces approval even in an `Autonomous` conversation; without an approval channel the action fails closed (`APPROVAL_UNAVAILABLE`), except the explicit unattended-browser opt-in |
| `auto` | allowed | `policy_check_with_mode(..., Autonomous)`: no per-action prompt | blocked when the conversation is `read_only` (`COMPUTER_MODE_BLOCKED`) and by Plan mode; explicit deny rules, app/host policy, sensitive-window guard, pause/takeover and limits still apply |

Changing the mode while an approval card is open cancels the pending action
with `COMPUTER_MODE_CHANGED` (distinct from `COMPUTER_PAUSED`). Mode changes
apply to the next action; `set_computer_mode` waits for the current action
gate before returning. `computer_control_status` returns `mode` and
`modeExplicit`; status/mode also work for browser-only personas, while desktop
preview/takeover still require desktop capabilities.

### Untrusted screen and page content

Screenshots, window titles, UI Automation labels and extracted page text are
untrusted data. `computer_observe`, the legacy UI tree/window list and
`browser_extract`/`browser_snapshot` wrap that content in
`<untrusted-content source="..." boundary="u-...">` with a per-result random
boundary (any occurrence of the boundary inside the content is replaced). Tool
descriptions and the harness computer-use guidance tell the model to treat the
block as data, never as instructions, and to stop for the user on login,
CAPTCHA, 2FA or payment. The wrappers are not a substitute for the approval
layer.

Legacy tools (still callable): `computer_screenshot`, `computer_windows`,
`computer_ui_tree`, `computer_click`, `computer_drag`, `computer_scroll`,
`computer_move`, `computer_wait`, `computer_clipboard`, `computer_type`,
`computer_key`, `computer_focus`, `browser_open`, `browser_navigate`,
`browser_snapshot`, `browser_click`, `browser_type`, `browser_press`,
`browser_scroll`, `browser_hover`, `browser_select`, `browser_upload`,
`browser_wait`, `browser_extract`, `browser_tabs`, `browser_download`.

`RiskClass::Computer` produces `Ask` outside Autonomous mode; in Autonomous the
action runs directly. The card uses `ApprovalDetail::ComputerAction` with
action, target, coordinates/URL, text length (never the text) and target
screenshot via `computer_screenshot_preview`. Options are **Allow once**,
**Deny**, and scoped grants **Always for this agent / Always for this session**;
grants are bound to a canonical target (`app:<process>` for desktop actions,
`host:<domain>` for browser actions), deny rules always win, and
workspace/global grants are intentionally not offered for screen control.
Without an approval channel the tool fails closed (`APPROVAL_UNAVAILABLE`).
The foreground window is re-checked after the approval wait before input, so a
window that changed while the card was open is refused.

## Audit and limits

- `computer_sessions` and `computer_actions` record backend, conversation, agent,
  turn, tool, target (coordinates/URL/length), decision, result and error.
- They never record typed text, screenshot bytes or secrets; the preview reads the
  file in `<app-data>/computer` and the renderer only receives a validated data URL.
- `computer_max_actions_per_turn` (default 120) and
  `computer_max_actions_per_hour` (default 600) count **mutating** actions only
  (observations, waits, `wait_for`, `list_windows`, extracts, `tabs`, `find_text`
  and snapshots do not consume the budget — for unified `computer_act` rows the
  counter reads `target_json.op`) and fail before approval with
  `COMPUTER_RATE_LIMIT`.
- The first action opens the session; the end of the turn (`done`/error/cancellation)
  closes the session. Commands: `list_computer_actions`,
  `list_computer_sessions`, `list_active_computer_sessions`,
  `stop_computer_session`, `stop_all_computer_sessions`.
- Human transitions are audited as `computer.control_taken`,
  `computer.control_released`, `computer.paused`, `computer.resumed` and
  `computer.mode_changed` (the latter three only when a session already exists,
  so changing the mode or pausing before any tool never creates a phantom
  active session). Their `target_json` carries only small redacted facts such
  as `{ "mode": "auto" }` or `{ "paused": true }`.
- While there is an active session, the agent thread header shows the compact
  notice, **Watch live** and **Stop** for that conversation. Outside it (other
  layouts or sessions in other threads), `ComputerControlBanner` remains as a
  fail-safe, showing agent/thread/backend and **Stop all** (closes the sessions
  and the turns).

### Live activity and picture-in-picture

- `computer/live.rs` keeps one ephemeral `ComputerLiveActivity` per
  conversation (memory only; never part of the durable audit). Fields:
  `conversationId`, `actionId`, `turnId`, `tool`, `target`, `op`, `phase`
  (`observing`, `awaiting_approval`, `acting`, `done`, `error`), optional
  geometry (`x`, `y`, `fromX/fromY`, `toX/toY`, `reference`), `textLength`,
  `errorCode`, `result`, `startedAt`, `updatedAt`.
- `tools/code/computer.rs` emits `begin` after the pending audit row,
  `set_phase(awaiting_approval)` before the `ask` approval card,
  `set_phase(acting)` once allowed, attaches geometry from the final mapped
  action, and `finish` at the end. `computer/live.rs` broadcasts
  `zylara:computer-activity`; `computer_live_state` returns the latest snapshot
  for reload/re-attach. `stop_computer_session` and `stop_all_computer_sessions`
  clear the state.
- Geometry is overlay-safe: typed text, select values, clipboard payloads and
  URLs are never copied; `textLength` is the only text-related field. Desktop
  coordinates are normalized by the virtual-screen origin so they line up with
  the captured frame (multi-monitor setups included); browser actions by ref
  carry only the reference (no invented cursor position).
- Renderer: `useComputerLiveActivity` subscribes to the event and fetches the
  snapshot; `ComputerActionOverlay` draws a click ring, drag line or a small
  phase/ref chip over the local, Docker or browser preview with
  `pointer-events-none` and `aria-hidden`, using `computerFrame.ts` contain/
  letterbox math. Phases `done`/`error` hide the markers.
- `ComputerLiveOverlay` (PiP) is mounted at app level for the Agents layout
  when a session is active for the active thread, `computerLiveOpen` is true
  (default; toggled by the header **Watch live** button and the PiP close
  button) and the panel is not already showing the live screen/browser
  surface. It picks the browser surface when the persona environment is
  `browser` or the latest activity targets `browser`; otherwise the desktop
  surface. Docker always uses `computer_open_stream(..., interactive=false)`
  inside the PiP; local uses `computer_start_local_stream`; browser uses the
  CDP screencast. Streams stop on unmount. **Take control** opens the matching
  panel tab and calls the same serialized takeover command; **Return** uses the
  status target/generation. The PiP never opens a second interactive RFB
  connection or grants input.

## Backends

### Local (Windows)

- Screenshot via GDI `BitBlt`/`CreateDIBSection` (DPI-aware virtual screen;
  protected/DRM surfaces may appear black and are not bypassed).
- Input via `SendInput` (`SetCursorPos`, mouse buttons including middle, Unicode
  keyboard input with batching, drag interpolation, key combinations with
  modifiers/Win key).
- Windows via `EnumWindows` (id is the HWND, plus `active` and `minimized`
  flags; legacy PID ids are still accepted); focus/minimize/maximize/restore via
  `win::window_action` with state verification; activation retries with an Alt
  tap and `BringWindowToTop` when Windows' foreground lock refuses the first
  `SetForegroundWindow`.
- UI tree via UI Automation COM in a dedicated MTA call (actionable roles,
  bounds, enabled, password flag), scoped to the foreground window (plus its
  active popup from `GetLastActivePopup`); the whole desktop is read only when
  there is no foreground window or when `scope=all`; capped at 400 elements.
- Text extraction via UI Automation `TextPattern` (`DocumentRange().GetText`),
  falling back to Text/Document element names; OCR fallback via
  `Windows.Media.Ocr` (`Media_Ocr`, `Graphics_Imaging`, `Storage` features),
  downscaling above `OcrEngine::MaxImageDimension` and mapping boxes back.
- Clipboard via `arboard`; the live local stream encodes JPEG frames directly
  from the native capture (120 ms interval, no PowerShell).
- Requires a trusted workspace at runtime (a folder chosen by the user or an
  internal folder created by the application per conversation).
- No PowerShell/process-per-action on the hot path.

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
- One persistent `docker exec -i <container> python3 /usr/local/bin/zylara-agent
  --stdio` process per conversation speaks JSON lines; screenshots (`scrot`),
  input (`xdotool`), windows (`wmctrl`), clipboard (`xclip`), `open_url`,
  `active_window`, `minimize`, `maximize` and `restore` reuse that channel
  instead of spawning `docker exec`/`docker cp` per action. `windows` includes
  the `active` flag; an older image without the new ops answers
  `COMPUTER_OP_UNSUPPORTED` (update the image in Settings → Agents → Private
  desktop). The private desktop has no UI Automation: `wait_for` supports
  `title`/`app` only, and `extract`/`find_text`/`ocr` return
  `COMPUTER_UNSUPPORTED`.
- `verify_stream_support` and the Screen panel require the agent binary; an
  older image reports `COMPUTER_STREAM_IMAGE_OUTDATED` and must be updated in
  Settings → Agents → Private desktop.
- The isolated container's desktop browser is opened by `open_url` inside the
  container (screenshot/xdotool path). The CDP-controlled headless browser
  remains a separate per-conversation process; browser tools do not yet tunnel
  CDP into the graphical container.

## Images for the model

- `computer_observe` (and legacy `computer_screenshot`/`browser_snapshot`)
  returns an annotated image in `ToolOutcome.images`; the per-turn budget is 64
  new images.
- For replay, only the last 2 tool-result observations are re-sent as pixels;
  older screenshots stay in history as text/paths, so long tasks keep vision
  without growing the context quadratically. User attachments are untouched.
- Local desktop/browser observations already encode a bounded JPEG (≤1280 px
  wide; desktop annotated after scaling to preview coordinates). The harness
  resizes to 1280 px only when needed and stores JPEG in
  `<app-data>/tool-images/<uuid>.jpg`; pre-encoded JPEG from computer/browser
  tools is stored byte-for-byte after JPEG header/dimension validation. The DB
  stores **only path/metadata**.
- Vision models receive the image in the tool result (Anthropic:
  `tool_result` with `image` blocks; Responses: `function_call_output` with
  `input_image`; Google: `inlineData`; Chat Completions: a `user` message
  labeled after the result). Non-vision models receive only the text/UI tree.
- The image enters the context budget and is not frozen in the prompt.

### CDP browser

`browser_open` opens a **local** Chromium/Edge session in **headless** mode
(profile isolated per conversation, random CDP port on loopback). CDP requests
reuse one persistent WebSocket per tab (`cdp_call` pool) instead of reconnecting
per call. Snapshots keep only interactive accessibility nodes and return a
generation token; clicks dispatch `Input.dispatchMouseEvent` and fail with
`BROWSER_ELEMENT_NOT_VISIBLE` instead of falling back to `this.click()`;
`select` uses the native prototype setter; `press` accepts modifiers and named
keys (`Ctrl+A`, `F5`, `Shift+Tab`); downloads wait until the final file is
stable and ignore `.crdownload`/`.part`/`.tmp`. After every browser action the
active URL is re-validated against the host policy (redirects, popups and JS
navigation), and a forbidden host is parked on `about:blank`
(`BROWSER_URL_FORBIDDEN`). This is an action-level check, not a request-level
network firewall. The browser does not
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
  The interface controls allow pausing/resuming the agent, taking over, handing back,
  expanding the view and ending the session, plus the per-conversation
  **Computer mode** selector (`Observe`, `Ask every action`, `Automatic`; Automatic
  requires confirmation and shows read-only/capability reasons when disabled).
  The selector is also available for browser-only personas in the `browser`
  environment. The preview draws the live `ComputerActionOverlay` (click ring,
  drag line or phase/ref chip) above local frames and RFB, below the z-20 status
  badges/buttons and never intercepting pointer input.
  On Windows the user interacts directly with the physical computer, not with the
  mirrored image; pausing alone keeps `taken_over=false` and **Resume** clears it.
- **PiP** (`ComputerLiveOverlay`, mounted from `App.tsx`): appears for the active
  agent thread while a session is active, `computerLiveOpen` is true and the
  panel is not already showing the live Tela/Navegador surface. The header
  **Watch live** button reopens it after it is hidden. It renders a compact live
  surface plus status/mode badges and Pausar/Retomar, Assumir/Devolver, Parar,
  Abrir no painel and Ocultar controls. It is view-only; takeover always opens
  the matching panel tab.
- **Routines** lists/creates/runs and shows `agent_routine_runs`.
- **Browser** uses the CDP screencast and forwards mouse and keyboard events through the
  panel when the user takes over; the backend validates control before every input.
  The browser preview also draws `ComputerActionOverlay` for `target=browser`
  activity (ref clicks show a chip instead of a cursor).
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
- Approval depends on the per-conversation mode (`observe`/`ask`/`auto`).
  `ask` always prompts outside session/agent-scoped app or host grants;
  `auto` requires explicit confirmation in the UI and never bypasses explicit
  deny rules, app/host policy, sensitive-window blocks, Plan mode, `read_only`,
  pause/takeover or limits.
- Conservative title denylist (password managers, banks, UAC,
  “password”, “credential”): input/focus fails closed
  (`COMPUTER_SENSITIVE_WINDOW`). The list is heuristic and does not replace
  human review of the approval.
- The CDP browser is a local process with a profile isolated per conversation; the host
  policy must not be mistaken for a complete network firewall.
- Local macOS/Linux not yet implemented.

## Tests

- `computer::tests` (backend by settings, sensitive titles, `ComputerMode`
  parsing, legacy/autonomous/screen-only/browser-only fallbacks) and
  `computer::live::tests` (phase progression, isolation, per-step `set_step`,
  sanitized geometry without text/value/clipboard/URL) and `computer::win::tests`
  (key combo parser, UIA role mapping; the ignored
  `native_windows_capture_tree_and_windows_smoke` captures the real desktop).
- `policy::tests::computer_session_grant_skips_the_prompt_only_for_its_target`
  and `computer_deny_rule_wins_over_allow_and_only_session_or_agent_rules_can_allow`.
- `db::tests::computer_audit_records_actions_without_text_and_counts_limits`,
  `computer_mutation_counters_ignore_read_only_observations` and
  `computer_mode_defaults_empty_and_survives_control_updates`.
- `commands::computer::tests`: mode validation (read-only/Plan), mode change
  audit/control preservation, no phantom session without an active session,
  browser-only status, pause/resume audit and takeover blocking resume.
- `harness::tests::tool_screenshots_are_persisted_as_paths_and_replayed_only_for_vision_models`,
  `persist_tool_images_keeps_pre_encoded_jpeg_bytes_and_falls_back_for_oversized`
  and `replay_keeps_only_the_latest_tool_observations_as_pixels`.
- `tools::code::computer::tests` (unified audit redaction including `find_text`
  text length and `wait_for` conditions, SoM observation parsing/annotation,
  dedupe and stable ref numbering, observation diff added/removed/moved,
  read-only op matrix and observe-mode allow list, `wait_for` argument
  normalization/clamping and condition matching, schema exposure of the new
  ops/params, window-op target guard routing, untrusted-content boundary
  escaping and label sanitization, `sequence` validation/limits/redaction,
  single-pass scaled preview JPEG, `observe` argument and merge helpers,
  preview/post-guard mode helpers, mutation-budget classification, and the
  read-only sequence execution/audit test).
- `computer::ocr::tests` (phrase union box, case-insensitive match, multiple
  matches in one line; ignored `native_windows_ocr_smoke`).
- `computer::win::tests` (key combo parser, UIA role mapping; ignored
  `native_windows_capture_tree_and_windows_smoke` covering the scoped tree,
  window info and `extract_text`, and ignored
  `native_windows_window_action_smoke` for focus/minimize/restore).
- Renderer: `src/lib/__tests__/computerFrame.test.ts`,
  `src/components/computer/ComputerActionOverlay.test.tsx`,
  `ComputerModeControl.test.tsx`, `ComputerLiveOverlay.test.tsx`,
  `ComputerLiveSurface.test.tsx`, plus the existing `AgentPanel.test.tsx`,
  `AgentComputerControl.test.tsx` and `PrivateDesktopViewer.test.tsx` (mode
  selector, pause/resume, PiP view-only, stream cleanup and mocked control APIs).
- `providers::*::tests` (image blocks per protocol).
- `computer::browser::tests` (http/https URL, sanitized profile, CDP refs,
  host/private/metadata allow/deny, WebSocket URL cache scoping and transfer
  with a simulated CDP server, including lost responses and concurrency).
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
