# Changelog

## 0.20.0 — New Release

### ADDED
- **Local voice dictation:** Dictate prompts from the composer with a microphone button that captures speech and transcribes it on your computer. Audio stays in memory only and is never recorded or uploaded; the network is used only for the one-time model download.
- **Voice models and settings:** Settings → Voice manages the Base (fast) and Small (more accurate) multilingual models: download with SHA-256 verification, cancel, remove, and choose the default model. Select one of 20 languages or automatic detection and check the default microphone. While dictating, a live bar shows the elapsed timer and waveform, inserts recognized text into the draft as you speak, and lets you stop or cancel.
- **Alpha notice:** The first two launches show an early-alpha notice explaining that bugs and instability are expected, with a link to the GitHub repository and a permanent “Don’t show again” option.

### IMPROVED
- **Agent editor:** The agent editor is now a dedicated page instead of a dialog, with sections for Overview, Instructions, Skills, Memory, Access, Settings, Advanced and Action Boundaries, live starter previews and enabled-capability counts.
- **Agent views:** The agent home screen was redesigned with suggestion starters, the Team view and builder/template dialogs were redesigned, and the overview, memory, work, statistics, playbooks, routines, activity, subagents and task board views gain ambient surfaces and refreshed layouts. Agent avatars render transparent by default.
- **Agent sidebar and thread headers:** The agent sidebar uses the shared rail with grouped header actions, tonal tiles and status pills for nested threads and subagents, hover-scrim menus, and a retry hint on loading errors. Thread headers now share a single chrome row with title, status badges, agent/model info and primary controls.
- **Context compaction visibility:** Compaction now leaves a persistent divider in the transcript showing how many messages were summarized, the approximate tokens freed and whether it ran locally or through the provider, including active and failed states.
- **Welcome screens:** Chat and code welcome screens were redesigned around suggestion prompts.
- **Chat and composer:** Shared chat primitives remove inset borders from message surfaces, refine the turn summary card and composer/model-switcher styling, and drop accent focus rings. Toolbar labels collapse earlier when queue actions appear.
- **Generative UI:** GenUI blocks use a tokenized visual system with distinct Chat, Code and Agents surface profiles, semantic tones and variants, a compact tabs rail, fill-free icon tiles, staggered reveals, animated charts and other motion that respects reduced-motion settings.
- **Code workbench:** Right panels share unified header and tab styling with a transparent tab strip and sliding tonal indicators, including the terminal tab; commit controls are restyled as capsule triggers, empty and error states are unified, and the turn summary card follows the borderless chat style.
- **Settings, plugins, skills, Markdown and GitHub:** Settings tabs follow the sidebar rail styling; plugin dialogs and view, agent plugin host panels, skill cards, Markdown prose and GitHub pickers, comments and connect dialog use the updated surfaces and markers.
- **Interface motion:** Buttons, menus, tabs, segmented controls and rail items share capsule hover/press styling and sliding indicators; hover zoom scaling was removed.

### CHANGED
- **Model catalog:** Refreshed built-in model listings, metadata and pricing across providers. New entries include Claude Opus 5.6 and Sonnet 5.6, GLM-5.3 Fast, Kimi K3.1 Pro Fast and K3.2 Flash, Gemini Helium, MiniMax M3.1 Flash, Muse Ember 1.1, Nemotron 3.5 Super VL, and additional OpenRouter, Vercel AI Gateway, StepFun and Venice models; discontinued models were removed.
- **Apps settings:** The available toolkits catalog is now hidden behind a “Show advanced options” toggle. This option is visual only and does not change connections or agent access.
- **Agent registry:** Removed the outdated Agoragentic entry from the bundled ACP agent registry.

### FIXED
- **Git push and branch creation:** Push now resolves the configured push remote and recovers when the upstream branch name differs from the local branch; branches created from a remote-tracking branch no longer inherit a mismatched upstream.
- **Sliding indicators:** Indicator geometry is measured from untransformed layout bounds so the active tab or pill stays aligned.
- **Agent environment options:** Replaced the left accent bar with a background wash.
