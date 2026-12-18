# Execution Docker — contract

> Status: local/Docker execution for `run_command`/`run_checks`/jobs, `run_code`
> and the interactive terminal; container hardening, separate graphical image,
> per-agent image override and status/validation/cleanup commands.

## Settings

- `shellEnabled` (default `true`): global master gate for `run_command`, `run_checks` and job tools in Code and Agents;
- `executionEnvironment`: `local` (default) or `docker`;
- `dockerImage`: command image (default `node:22-bookworm`);
- `dockerNetwork`: container network (default `false`);
- `dockerMemoryMb` (256–16384, default 2048), `dockerCpus` (0.25–16, default 2)
  and `dockerPidsLimit` (32–4096, default 256);
- `dockerReadOnlyRoot` (default `true`; `/workspace` and `/tmp` stay
  writable);
- `computerDockerImage` / `computerDockerContainer`: graphical computer use. The
  default is the published image `ghcr.io/hyska-software/zylara-computer:latest`
  (published by the `computer-image.yml` workflow). The app does not pull
  automatically: the UI offers **Download image** in Settings → Agents and
  in the Screen panel error state. It also accepts a local image built
  with `docker build -t zylara/computer:latest docker/computer`. The configured
  name is a **prefix**; each conversation uses
  `<name>-<conversationId>`, with no published graphical port; the interface uses a
  one-off local bridge per `docker exec`;
- `browserAllowedDomains` / `browserBlockedDomains` /
  `browserAllowPrivateHosts`: browser host policy;
- `computerAllowedApps` / `computerBlockedApps`: desktop app allow/deny;
- `computerAllowUnattendedBrowser`: browser in routines without a card (desktop
  stays fail-closed);
- concurrency/budget limits in `maxConcurrentTurns`,
  `maxConcurrentTurnsPerAgent`, `maxQueueLengthPerThread`,
  `agentDailyCostLimitUsd`.

## Commands (`run_command`/`run_checks`/jobs)

When `executionEnvironment=docker`, `workspace::exec::docker_shell_for` builds:

```text
docker run --rm --init -i
  --cap-drop ALL
  --security-opt no-new-privileges
  --label zylara.owner=zylara
  --pids-limit <dockerPidsLimit>
  --memory <dockerMemoryMb>m
  --cpus <dockerCpus>
  --user 1000:1000
  --tmpfs /tmp:rw,exec,nosuid,size=512m
  [--read-only]
  --mount type=bind,source=<workspace>,target=/workspace
  --workdir /workspace/<subdir>
  [--network none]
  <image> sh -lc <command>
```

It never mounts the home directory, `/`, the Docker socket or credentials. The output still
goes through the runner's timeout/cancellation/spill.

## `run_code` in Docker

- The temporary `run_code` workspace is mounted at `/workspace`; the script runs
  with `python -u` or `node` inside the image.
- The container receives `--network none`, `--cap-drop ALL`,
  `no-new-privileges`, CPU/memory/pids limits, read-only rootfs (when
  configured) and `--tmpfs /tmp`.
- Timeout/cancellation force `docker rm -f` on the container in addition to killing the CLI.
- Artifacts are still collected from the workspace even on failure/timeout.
- Real integration (ignored by default):
  `cargo test --lib docker_mode_runs_node_and_collects_artifacts -- --ignored`
  with the `node:24-bookworm-slim` image present.

## Panel terminal in Docker

- `open_terminal` reads `Settings`; in Docker mode the PTY runs
  `docker run --rm -it` with the conversation workspace (or the workspace opened from the
  sidebar menu, with no session) at `/workspace`.
- The shell tries `bash` and falls back to `sh`; sensitive app variables do not enter the
  container.
- Closing/ending the tab kills the process and removes the container (`docker rm -f`).
- There is no noVNC and no published ports for the terminal.

## Per-agent profile

- `agents.docker_image` (optional, ≤200 chars) is only applied when
  `AgentCapabilities.dockerExecution=true`.
- The harness switches `executionEnvironment` to `docker` and uses the agent image
  for the turn; without an explicit image, it inherits the global setting.
- The agent editor UI disables the field without the capability.
- Agent shell tools additionally require `AgentCapabilities.shellExecution`, the global
  `shellEnabled` setting, and an explicit trusted workspace. The internal per-conversation
  folder is not consent to execute host processes; permission modes and approval rules still apply.
- The interactive PTY (`open_terminal`) is user-facing; Agents use `run_command` and job tools.

## Images

- Commands/terminal: `docker/agent` (Node 22 + Python 3 + git/rg/jq +
  build-essential) or any image with `sh`/`bash`; the image must exist
  in the daemon.
- `run_code`: Python needs an image with `python`; JavaScript, `node`.
- Computer use: `ghcr.io/hyska-software/zylara-computer:latest` (published
  by the `.github/workflows/computer-image.yml` workflow, multi-architecture) or
  `docker/computer/Dockerfile` (Xvfb + openbox + Chromium + xdotool + scrot +
  RFB) for a local build. The GHCR package must be public for anonymous
  pulls; private images require `docker login ghcr.io`.
- Production: pin `image@sha256:...`; the validator shows id/architecture and runs a
  smoke test with `--entrypoint /bin/sh` (the graphical image starts the desktop in the
  entrypoint and does not exit on its own).

## Tauri commands

- `docker_status` — daemon, version, images;
- `docker_pull_image` — explicit pull with timeout; before pulling, the backend
  ensures the engine (opens Docker Desktop and waits up to 120 s) and returns
  `DOCKER_DAEMON_UNAVAILABLE`/`DOCKER_DAEMON_START_TIMEOUT`/
  `DOCKER_DAEMON_LAUNCH_FAILED` when the problem is the daemon, not the image;
- `docker_start_daemon` — explicit UI action to open Docker Desktop and
  wait for the engine (`{ running, started, serverVersion }`);
- `docker_validate_image` — inspect + smoke run (same daemon check). The
  smoke runs with `--entrypoint /bin/sh` and looks for the `zylara-smoke-ok` marker
  in stdout: the graphical image does not exit on its own, so `docker run <imagem> sh
  -lc true` would be blocked until the 60 s timeout;
- `docker_cleanup` — removes containers with the `zylara.owner=zylara` label.
- On boot, the app terminates orphaned computer use sessions and removes Zylara
  containers left by the previous process. Cleanup does not run periodically, so
  it does not kill legitimate terminals/`run_code` in progress.

## Tests

- `workspace::exec::tests::docker_shell_mounts_the_workspace_and_disables_network_by_default`
  covers mount/workdir/network/hardening/flags.
- `config::tests::execution_environment_and_docker_image_are_normalized` covers
  memory/CPU/pids.
- `terminal::tests::docker_terminal_uses_hardened_container_flags`.
- Real integration with the daemon is environment-conditional (it does not run in the
  default suite); Docker `run_code` has an `#[ignore]` test.

## Current limitations

- Per-workspace profile and `.devcontainer`/compose are not implemented yet.
- `--read-only` may require a compatible image (caches in `/tmp`/workspace).
- Windows uses Docker Desktop (Linux containers); there is no support for
  Windows containers. Engine auto-start only covers Docker Desktop (Windows/macOS): on
  Linux the app only detects and guides the user to start the daemon.
- There is no automatic pull: downloading the graphical image is explicit in the UI
  (Settings → Agents or the Screen panel error). What exists is engine auto-start
  on those explicit actions, never at boot.
