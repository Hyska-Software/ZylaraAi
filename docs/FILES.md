# Files, code and skills — planning and contract

> Status: **implemented in v1, with v1.5 (expanded artifact viewing —
> §14/v1.5)**. This document is the
> single source of truth for the design: contracts, flows, limits, security,
> skill catalog, test matrix and division of work. Delivery evidence in §14.
> Any divergence between code and this document is a bug — update the
> document together with the change.
>
> Areas: `harness/tools/documents` (harness-dev), `documents/preview` + bundled
> `skills/` (formats-dev), `commands/config/state` (storage-dev), renderer
> `artifacts/` and `settings/` (ui-systems), renderer `chat/` (ui-core),
> contracts/docs (Lead). MCP (stdio + Streamable HTTP, dual-era protocol and
> OAuth 2.1) is documented in `docs/MCP.md`.

## 1. Goal

1. The agent must **create** the popular file formats: PDF, DOCX, XLSX,
   PPTX, images (PNG/SVG) — in addition to the textual ones that already
   exist (MD, HTML, CSV, JSON, code, TXT).
2. These files must have **real previews** in the artifacts panel
   (not the generic “preview not available” card).
3. The agent must create files **by executing code** (Python/Node), with an
   isolated workspace, timeout and automatic collection of generated files.
4. The agent must use **skills** (local Markdown instructions, bundled and
   user-provided) to know *how* to write these scripts — the same mental model
   as the DeepSeek Harness skill catalog.
5. Everything with automated tests (TDD), documentation and without breaking
   the current behavior (chat, streaming, attachments, textual artifacts).

### 1.1 Agent attachments in the conversation (current addition)

- `create_file` and `run_code` keep producing artifacts linked to the assistant
  message (`message_id`); the Agents bubble format renders them as inline
  attachment cards (image thumbnail or lazy first PDF page, kind-icon fallback,
  open/save actions) instead of only the compact panel cards.
- `attach_file(path)` presents an **existing** file from a trusted agent
  workspace: it copies the file into the app-owned artifact store, links
  `conversation_id` and `message_id`, and
  returns `ToolOutcome.artifacts` so the live `artifact_created` event renders
  the card immediately. It accepts relative paths only, rejects traversal,
  symlinks outside the workspace, directories and files above 25 MB, and never
  modifies or removes the workspace source. The tool is gated by
  `AgentCapabilities.fileAccess` and exposed in the Code catalog (Agents with a
  workspace share that profile).
- Inline agent artifact cards are a 1:1-thread feature for now: channel messages
  do not carry an artifact link yet. User attachments keep their existing
  `AttachmentInfo` flow.

## 2. Current state (diagnosis)

| Today | Where |
| --- | --- |
| `create_file(name, content, mime?)` writes **UTF-8 text only** (10 MB limit) | `src-tauri/src/tools/create_file.rs` |
| `pdf/docx/xlsx` types exist in the domain, but **nothing produces them**; the preview falls back to the generic binary card | `domain.rs`, `ArtifactPreview.tsx` |
| Attachments are **read** (pdf/docx/xlsx/pptx/image) | `src-tauri/src/documents/` |
| Agent tools: `web_search`, `fetch_url`, `create_file`, `validate_ui` | `tools/mod.rs` |
| No process execution in the backend; plugins only dialog/opener/clipboard | `Cargo.toml`, `lib.rs` |
| No skills system | — |

What is missing for the goal: a **binary** write channel, a **code execution**
tool, **skills** and **preview parsers** for Office/PDF.

## 3. v1 scope

**In:**

- `run_code` (Python and JavaScript/Node) with an isolated workspace, timeout,
  cancellation, output limit and automatic registration of generated files.
- `list_skills` / `read_skill` + catalog of bundled skills and the user
  folder; bundled skills for DOCX, XLSX, PPTX, PDF and images/SVG, with
  ready-to-use **stdlib-only** Python scripts.
- Binary artifacts (new `ArtifactKind::Pptx`; image/pdf/docx/xlsx already
  exist) + complete `ArtifactKind::from_mime_and_name`.
- Real preview: PDF (pdf.js in the renderer), DOCX (OOXML → HTML in the backend),
  XLSX (calamine → grid), PPTX (OOXML → slides), images (native base64).
- **v1.5 — expanded viewing** (§16): rendered Markdown (GFM/math),
  code with Prism syntax highlighting in 30+ languages, JSON as a tree,
  CSV/TSV with detected delimiter, images with zoom/pan/transparency and
  TIFF→PNG conversion, audio/video players, ZIP listing and hexdump of
  unknown binaries.
- Settings: `codeExecutionEnabled`, `codeTimeoutSecs`, `codePythonPath`,
  `codeNodePath`; “Code environment” screen with detected interpreters, packages
  and skills; “Open skills folder” action.
- Harness prompt: skills section + rule for when to use `run_code` vs.
  `create_file`.
- Documentation (this file, ARCHITECTURE, README) and tests.

**Out of scope (v2+):**

- Operating system sandbox (container/VM). `run_code` runs with the user's
  interpreter and permissions; mitigation is opt-in + workspace +
  timeout + limits (see §8). Documented as a known risk.
- Automatic installation of Python packages (`pip install`) through the UI.
  The agent can guide the user; the UI shows the suggested command.
- Faithful visual rendering of PPTX (slides are read as text/structure) and of
  XLSX (no styles/colors/merged cells in the grid).
- Editing existing artifacts, OCR of scanned PDFs, ZIP extraction,
  creation of audio/video by dedicated skills (files generated by `run_code`
  are already viewable) and playback of containers beyond what the WebView opens.
- Code execution in the renderer/Web Worker.

## 4. Format matrix

| Format | Create | Preview in the panel | How it creates |
| --- | --- | --- | --- |
| Markdown | ✅ | ✅ rendered (GFM/math/code) + “Document/Code” toggle | `create_file` |
| TXT/log | ✅ | ✅ numbered lines, configurable line wrapping | `create_file` |
| HTML | ✅ | ✅ sandboxed iframe (already exists) | `create_file` |
| CSV/TSV | ✅ | ✅ table with delimiter detection (`,`, `;`, tab, `\|`) | `create_file` |
| JSON/JSONL | ✅ | ✅ collapsible tree + highlighted code (invalid JSON falls back to code) | `create_file` |
| Code (30+ languages) | ✅ | ✅ Prism syntax highlighting (bash, rust, go, java, c#, php, ruby, toml, docker…) | `create_file` |
| SVG | ✅ | ✅ (sanitized) with zoom/fit | `create_file` |
| PDF | ✅ | ✅ pdf.js (pages, zoom, navigation) | `run_code` + `pdf` skill (stdlib helper) |
| DOCX | ✅ | ✅ HTML rendered in a sandboxed iframe | `run_code` + `office-docx` skill |
| XLSX | ✅ | ✅ grid with tabs per sheet | `run_code` + `office-xlsx` skill |
| PPTX | ✅ | ✅ slide cards (title + text) | `run_code` + `office-pptx` skill |
| PNG/JPG/WebP/GIF/AVIF/BMP/ICO | ✅ (with Pillow; otherwise SVG) | ✅ native with zoom, pan and checkerboard background | `run_code` (`imagens` skill) |
| TIFF | ✅ | ✅ converted to PNG in the backend (≤2560 px) | `run_code` (Pillow) |
| Audio (mp3/wav/ogg/m4a/flac/opus/aac) | ✅ via `run_code` (e.g. stdlib `wave`) | ✅ native player + metadata (≤24 MiB inline) | `run_code` |
| Video (mp4/webm/ogv/mov…) | ✅ via `run_code` | ✅ native player + metadata (≤24 MiB inline) | `run_code` |
| ZIP | ✅ via `run_code` (stdlib `zipfile`) | ✅ entry listing (up to 400) + summary | `run_code` |
| Other containers (tar/gz/7z/rar) | ✅ via code | binary card + Save/Open | `run_code` |
| Other binaries | ✅ via code | card with detected format + hexdump (4 KB) + Save/Open | `run_code` |

## 5. Architecture

```
Model ──tool call──▶ tools::execute
                       ├─ create_file (text)  ─┐
                       ├─ run_code ────────────┤
                       │    ├─ resolve interpreter (settings/PATH)
                       │    ├─ workspace <app-data>/code-runs/<id>/
                       │    ├─ spawn + timeout + cancel + caps
                       │    ├─ collect new files
                       │    └─ artifacts::write_artifact (bytes) ──▶ SQLite + artifacts/<id>/
                       ├─ list_skills / read_skill ──▶ <app-data>/skills + skills-bundled
                       └─ validate_ui, web_search, fetch_url

Prompt: skill catalog (dynamic) + run_code/create_file rules

Renderer:
  ArtifactPanel ─▶ get_artifact_content (text | base64)
               └▶ get_artifact_preview (docx html | xlsx sheets | pptx slides)
  PDF: base64 ─▶ pdf.js (canvas, lazy)
  DOCX: HTML ─▶ HtmlPreview (sandboxed iframe, already exists)
  XLSX/PPTX: JSON ─▶ grid/cards
```

Typical “PDF report” flow:

1. Model calls `list_skills` (or already knows the catalog from the prompt).
2. `read_skill("pdf")` → instructions + `baseDir` + `scripts/make_pdf.py`.
3. `run_code(language="python", code="...spec.json + subprocess...")`.
4. Backend writes `documento.pdf`, registers the artifact and returns the id.
5. UI receives `artifact_created`, shows the card; the panel renders with pdf.js.

## 6. Shared contracts

### 6.1 `domain.rs` (Rust)

```rust
pub enum ArtifactKind {
    Markdown, Code, Text, Html, Csv, Json, Svg, Image, Pdf, Docx, Xlsx, Pptx,
    Audio, Video, Archive, Binary,
}
// from_mime_and_name (v1.5):
//  - image: png|jpg|jpeg|webp|gif|bmp|avif|tif|tiff|ico|jfif|apng and image/* mime
//  - audio:  mp3|wav|ogg|oga|opus|m4a|aac|flac|weba|mid|midi|amr and audio/* mime
//  - video:  mp4|m4v|webm|ogv|mov|mkv|avi|wmv|flv and video/* mime
//  - archive: zip|zipx|tar|gz|tgz|bz2|xz|7z|rar|jar|epub|cbz and zip/tar/gzip mimes
//  - pdf/docx/xlsx/pptx/markdown/html/csv/json/svg stay the same

pub struct Settings {
    // … current fields …
    pub code_execution_enabled: bool, // default false (opt-in)
    pub code_timeout_secs: u32,       // default 120, clamp 10..=600
    pub code_python_path: String,     // default "" => auto-detection
    pub code_node_path: String,       // default "" => auto-detection
    pub skills_panel_enabled: bool,   // default true  => skills menu in the sidebar
    pub disabled_skills: Vec<String>, // default []    => disabled names (agent ignores them)
}

pub struct TurnOptions {
    // … current fields …
    pub run_code: bool, // default true; harness ANDs it with settings.code_execution_enabled
}

#[serde(rename_all = "camelCase", default)]
pub struct InterpreterInfo { pub path: String, pub version: String, pub source: String } // settings|path

#[serde(rename_all = "camelCase", default)]
pub struct CodePackageStatus { pub name: String, pub available: bool }

#[serde(rename_all = "camelCase", default)]
pub struct SkillSummary {
    pub name: String,
    pub description: String,
    pub source: String,   // bundled|user
    pub enabled: bool,    // false when it is in Settings.disabled_skills
    pub deletable: bool,  // only source == user
}

#[serde(rename_all = "camelCase", default)]
pub struct CodeEnvironmentStatus {
    pub enabled: bool,
    pub python: Option<InterpreterInfo>,
    pub node: Option<InterpreterInfo>,
    pub packages: Vec<CodePackageStatus>,
    pub install_hint: String,
    pub skills: Vec<SkillSummary>,
}

#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ArtifactPreview {
    Docx { html: String },
    Xlsx { sheets: Vec<SheetPreview> },
    Pptx { slides: Vec<SlidePreview> },
    /// Image metadata; `data_base64` only when the original was converted
    /// to PNG (formats the WebView cannot open, such as TIFF).
    Image {
        mime: String,
        width: Option<u32>,
        height: Option<u32>,
        data_base64: Option<String>,
    },
    /// ZIP listing (other containers → Unsupported).
    Archive { format: String, entries: Vec<ArchiveEntryPreview>, total_entries: u32, truncated: bool },
    /// Binary without preview: detected mime + first 4096 bytes in base64 (hexdump).
    Binary { format: String, preview_base64: String, preview_bytes: u32 },
    Unsupported { reason: String },
}

#[serde(rename_all = "camelCase", default)]
pub struct ArchiveEntryPreview { pub name: String, pub size: u64, pub compressed_size: u64, pub is_dir: bool }

#[serde(rename_all = "camelCase")]
pub struct SheetPreview { pub name: String, pub rows: Vec<Vec<String>>, pub truncated: bool }

#[serde(rename_all = "camelCase")]
pub struct SlidePreview { pub index: u32, pub texts: Vec<String>, pub notes: Option<String> }
```

`get_artifact_content` (v1.5) returns `content` only for textual files, `dataBase64`
for PDF and for images the WebView can open (`png/jpeg/gif/webp/avif/bmp/ico`) and
for audio/video up to **24 MiB**; DOCX/XLSX/PPTX/Archive/Binary do not transfer a
payload (the previews read the file in the backend) and TIFF/HEIC do not transfer the
original (the image preview delivers the converted PNG).

### 6.2 New Tauri commands

```
get_artifact_preview(id) -> Option<ArtifactPreview>   // storage-dev; calls documents::preview
get_code_environment()   -> CodeEnvironmentStatus     // storage-dev; calls tools::code_exec::environment_status
open_skills_dir()        -> ()                        // storage-dev; creates <data>/skills and opens it in the OS
get_skills()             -> Vec<SkillSummary>         // skill management (all, with enabled/deletable)
set_skill_enabled(name, enabled) -> Vec<SkillSummary> // persists in Settings.disabled_skills
delete_skill(name)       -> Vec<SkillSummary>         // only user skills (removes the folder)
get_skill_content(name)  -> SkillContent              // body of SKILL.md (Markdown) for the UI preview
```

Registration in `lib.rs` belongs to the Lead (done during integration, so as not to break the
others' build while the commands do not exist).

### 6.3 New tools

| Tool | Args | Always available? |
| --- | --- | --- |
| `run_code` | `language: "python"\|"javascript"`, `code: string`, `timeoutMs?: u32`, `inputFiles?: [{name, content}]` | only with `options.run_code` (gate: settings) |
| `list_skills` | — | yes (does not count toward the budget of 6) |
| `read_skill` | `name: string` | yes (does not count toward the budget of 6) |
| `list_artifacts` | `query?: string`, `kind?: string`, `limit?: integer` | yes (counts toward the budget of 6) |
| `read_artifact` | `id?: string`, `name?: string`, `offset?: integer`, `maxChars?: integer` | yes (counts toward the budget of 6) |

`run_code` returns text + artifacts; `list_skills` returns JSON
`[{name, description, source}]`; `read_skill` returns
`{name, description, baseDir, files: string[], instructions}`.
`list_artifacts` returns JSON `{query,total,returned,snippetsTruncated,artifacts[],note}`
(search by name, conversation title and textual content, accent-insensitive, with snippets,
line number and `conversationId`/`conversationTitle`/`currentConversation`) and
`read_artifact` returns paginated text (12k chars by default, 20k at
most) or media/ZIP/binary metadata; both have **user scope**
(all conversations, `db::list_all_artifacts`) — any artifact is listed and
readable, but never messages/context from other conversations.

### 6.4 Renderer types (`types.ts`)

Mirror §6.1: `ArtifactKind` gains `'pptx'` (v1) and, in v1.5,
`'audio' | 'video' | 'archive'`; `Settings` gains `codeExecutionEnabled`,
`codeTimeoutSecs`, `codePythonPath`, `codeNodePath`; `TurnOptions` gains
`runCode`; new `CodeEnvironmentStatus`, `InterpreterInfo`,
`CodePackageStatus`, `SkillSummary`, `SkillContent` (name/description/source/
directory + body of `SKILL.md` for the preview),
`ArtifactPreview`, `SheetPreview`,
`SlidePreview`, `ArchiveEntryPreview`. In v1.5, `ArtifactPreview` gains the
variants `image` (mime/width/height/optional dataBase64), `archive`
(format/entries/totalEntries/truncated) and `binary`
(format/previewBase64/previewBytes).

### 6.5 Renderer API (`api.ts`)

```ts
getArtifactPreview(id): Promise<ArtifactPreview | null>
getCodeEnvironment(): Promise<CodeEnvironmentStatus>
openSkillsDir(): Promise<void>
getSkills(): Promise<SkillSummary[]>
setSkillEnabled(name: string, enabled: boolean): Promise<SkillSummary[]>
deleteSkill(name: string): Promise<SkillSummary[]>
```

## 7. Skills

### 7.1 Format

`SKILL.md` with simple frontmatter (no YAML dependency):

```
---
name: office-docx
description: Criar documentos Word (.docx) com script Python stdlib.
---
# Instructions...
```

Rules: `name` `[a-z0-9][a-z0-9-]{0,63}`, `description` ≤ 1024 chars (YAML
**block scalar** values — `description: >`, `>-`, `|`, `|-` — are also accepted and
normalized to a single line), body ≤ 512 KB. A skill directory may contain
`scripts/`, `references/` etc.; all files (except `SKILL.md`) are
listed in `read_skill.files` with an absolute path relative to `baseDir`.
In the **system prompt** the catalog description is truncated to ~200 chars (the
`read_skill` still returns the full body); longer descriptions are
common in skills published in the ecosystem (Codex/OpenCode/Agent Skills).

### 7.2 Directories and precedence

The catalog automatically reads the **standard skills repository** used by
agents such as Codex and OpenCode (in addition to the Zylara folder and the bundled
ones), always in read-only mode:

| Source | Default path(s) | `source` | Precedence |
| --- | --- | --- | --- |
| Zylara (user) | `<app-data>/skills/<name>/SKILL.md` | `user` | 1 |
| Agent Skills (shared) | `~/.agents/skills/<name>/SKILL.md` | `agents` | 2 |
| Codex | `$CODEX_HOME/skills/<name>/SKILL.md` or `~/.codex/skills/<name>/SKILL.md` | `codex` | 3 |
| Claude Code | `$CLAUDE_CONFIG_DIR/skills/<name>/SKILL.md` or `~/.claude/skills/<name>/SKILL.md` | `claude` | 4 |
| OpenCode | `$XDG_CONFIG_HOME/opencode/skills/<name>/SKILL.md`, `~/.config/opencode/skills/<name>/SKILL.md` or `%APPDATA%\opencode\skills\<name>\SKILL.md` | `opencode` | 5 |
| Bundled | `<app-data>/skills-bundled/<name>/SKILL.md` (materialized from `src-tauri/skills/` via `include_dir!`) | `bundled` | 6 |

Rules:

- The app **never writes** to external repositories — it only reads (as Codex/OpenCode
  do). External skills can be **disabled** (they stay out of the prompt and the
  tools), but not deleted; deletion only exists for `source == user`.
- Dedupe by name: the first source wins (Zylara > `agents` > `codex` >
  `claude` > `opencode` > bundled).
- Shallow scan (1 level), deterministic; hidden directories (`.something`) are
  ignored, as is an invalid `SKILL.md` (without breaking the catalog).
- Environment variables respected: `CODEX_HOME`, `CLAUDE_CONFIG_DIR`,
  `XDG_CONFIG_HOME` (and `%APPDATA%` on Windows); home = `USERPROFILE`/`HOME`.
- There are no project directories: Zylara reads only the user repositories.

### 7.3 Bundled catalog

**Documents and media (v1)**

| Skill | Script | Capability |
| --- | --- | --- |
| `office-docx` | `scripts/make_docx.py` | title, subtitle, headings, paragraphs, bullets, tables, page break |
| `office-xlsx` | `scripts/make_xlsx.py` | multiple sheets, bold header, numbers/formulas (`=SUM(...)`), widths |
| `office-pptx` | `scripts/make_pptx.py` | cover, title+bullets slides, speaker notes |
| `pdf` | `scripts/make_pdf.py` | A4, title, headings, paragraphs with line wrapping, bullets, footer/pagination |
| `imagens` | — | SVG via `create_file`; PNG/JPG with Pillow when installed |

**Workflow and domain packs (v2)** — 34 additional bundled skills (46 total),
each with a trigger-first description ≤ 200 chars (so the prompt catalog never
clips bundled skills) and `references/`/`scripts/` as needed:

| Pack | Skills | Extras |
| --- | --- | --- |
| Authoring | `skill-creator`, `skill-installer` | references (`skill-quality.md`, `testing-skills.md`) |
| Engineering | `brainstorming`, `implementation-plan`, `test-driven-development`, `systematic-debugging`, `verification-before-completion`, `code-review`, `receiving-code-review`, `delegate-work`, `ship-changes`, `fix-ci`, `address-pr-comments` | references + `fix-ci/scripts/inspect_pr_checks.py` |
| Security | `security-review`, `threat-model`, `fix-security-finding`, `dependency-alert-triage`, `security-ownership-map` | references + `scripts/ownership_map.py`, `references/sensitive-patterns.csv` |
| Web & design | `frontend-design`, `frontend-app-builder`, `web-artifacts`, `webapp-testing`, `mcp-builder`, `data-visualization` | references + `webapp-testing/scripts/with_server.py` |
| Data | `data-analysis`, `business-analysis`, `jupyter-notebook` | references + `scripts/profile_csv.py`, `scripts/new_notebook.py` |
| Writing | `doc-coauthoring`, `internal-comms` | `references/comms-templates.md` |
| Zylara-native | `genui-blocks`, `research`, `agent-automation`, `connectors`, `browser-automation` | `references/component-recipes.md`, `references/routines.md` |

Rules enforced by the tests in `src-tauri/src/tools/skills.rs`:

- `bundled_skills_parse_and_follow_the_contract`: every bundled skill loads,
  `name` equals the folder, the slug is valid, the description is one line
  ≤ 200 chars, body ≤ 512 KB, every file is UTF-8 text ≤ 200 KB and Python
  helpers do not depend on `pip install`.
- `bundled_catalog_fits_the_prompt_budget`: the sum of the catalog lines stays
  ≤ 10,000 characters (name + description + 24 per skill).
- The catalog (name + source + description clipped to 200 chars) is part of the
  stable prompt in **Chat** (`harness/prompt.rs::skills_section`) and in
  **Code/Agents**: `harness/mod.rs::code_prompt_snapshot` appends
  `harness/prompt.rs::code_skills_section` when `!ctx.subagent`, and the
  fallback prompt builder appends the same section. Subagents do not receive the
  catalog (their reduced toolset has no `list_skills`/`read_skill`). Disabled
  skills are filtered before the prompt; the Code snapshot config hash includes
  the skills fingerprint (`code_config_hash` version 2), so installing, enabling
  or editing a skill rebuilds the frozen prompt once.

> The content of the bundled skills (`SKILL.md`, `README.md` and helpers) is written
> in **English** (instructions for the agent and helper messages); the `name`/ids
> (`office-docx`, `office-xlsx`, `office-pptx`, `pdf`, `imagens`) are stable and
> were not translated. The app documentation and UI remain in pt-BR. Helpers
> keep the protocol: stdout `OK <path> <bytes>`, stderr `ERROR: …`, exit 0/1.

Common helper CLI (stdlib only, no `pip install`):

```
python <baseDir>/scripts/make_docx.py --spec spec.json --out document.docx
```

`spec.json`:

```json
// DOCX / PDF
{ "title": "...", "subtitle": "...", "footer": "optional",
  "blocks": [
    {"type": "heading", "level": 1, "text": "..."},
    {"type": "paragraph", "text": "..."},
    {"type": "bullets", "items": ["...", "..."]},
    {"type": "table", "headers": ["..."], "rows": [["..."]]},
    {"type": "page_break"}
  ] }
// XLSX
{ "sheets": [ { "name": "Vendas",
  "rows": [["Mês","Receita"], ["Julho", 1410000], ["Total", "=SUM(B2:B3)"]],
  "formats": { "B2": "#,##0" } } ] }
// PPTX
{ "title": "...", "subtitle": "...",
  "slides": [ { "title": "...", "bullets": ["..."], "notes": "..." } ] }
```

The helpers are tested with the app's own preview parsers (DOCX/XLSX/
PPTX/PDF) — see §11.

### 7.4 Skill management (v1.1)

Persisted state (**Settings**, `settings.json`):

| Field | Default | Effect |
| --- | --- | --- |
| `skills_panel_enabled` | `true` | shows/hides the **Skills** item in the sidebar (the view remains accessible via Settings → Tools) |
| `disabled_skills` | `[]` | disabled names; the agent does **not** see them in the prompt, `list_skills` or `read_skill`, and `environment_status` returns them with `enabled: false` |

Rules:

- The catalog remains deduplicated by name (Zylara beats external ones, which beat the bundled ones); enabling/disabling is by name.
- **Deleting** only applies to `source == user`: removes `<app-data>/skills/<name>/` (path validation: must be a direct child of `skills/`, no symlink) and clears the name from `disabled_skills`. External skills (Codex/OpenCode/Claude/Agents) and bundled ones cannot be deleted (they can be disabled); the error explains this and the UI does not show the button.
- Changes apply from the next turn onward (the harness reads the catalog per turn); the app does not need to be restarted.
- Because the commands write `disabled_skills` in the backend, the renderer calls
  `useAppStore.reloadSettings()` after enabling/disabling/deleting — so a later
  `saveSettings` does not overwrite the list with stale state.
- The view lists **all** skills (including disabled ones) grouped by source
  (Zylara, Agents, Codex, Claude, OpenCode, Bundled) with a badge, a per-skill
  switch and a delete action only for Zylara's; external ones carry the note
  “read-only” (disabling is allowed).
- UI: the “Skills” item right **below “New chat”** in the sidebar (hidden when `skillsPanelEnabled = false`) and the “Manage skills” button in Settings → Tools lead to **`SkillsView`**, a main view that **replaces the chat column** (the chat stays mounted and comes back intact via the “Back to chat” button, “New chat” or when opening a conversation); the only modal in management is the skill content preview (below).
- **Markdown preview**: each row has the **“View skill &lt;name&gt;”** button (eye icon), available for all sources — including external and disabled skills. It opens a **dialog** that fetches the content from the backend (`get_skill_content`, read-only, resolves the name in the same catalog as the listing) and renders the body of `SKILL.md` with the **same chat pipeline** (GFM + KaTeX + `.zylara-prose`), with a **Document | Code** toggle (raw Markdown source in `CodeBlock`), loading/error states with “Try again” and closing via X/Esc. The `SKILL.md` frontmatter is not displayed.

## 8. Code execution (`run_code`)

### 8.1 Interpreters

Resolution order: `settings.code_python_path` / `code_node_path` (explicit
path) → detection in `PATH` (`python`, `python3`, `py` / `node`). If not
found: friendly error explaining how to install/configure. No automatic
download.

### 8.2 Execution

- Workspace: `<app-data>/code-runs/<uuid>/` (created and removed per execution;
  artifacts are copied to `artifacts/<id>/`).
- Script: `script.py` (`python -u`) or `script.mjs` (`node`).
- `inputFiles` (UTF-8 text) are written to the workspace before execution;
  sanitized names (no paths/`..`).
- Env: inherits the environment, with `PYTHONIOENCODING=utf-8`, `PYTHONUTF8=1`,
  `PYTHONDONTWRITEBYTECODE=1`, `NODE_NO_WARNINGS=1`; removes sensitive
  variables (`*API_KEY*`, `*TOKEN*`, `*SECRET*`) and never injects app keys.
  Also removes launcher overrides that would break the workspace runtime:
  `LD_*`/`DYLD_*`, AppImage variables/paths, `SHELLOPTS`/`BASH_ENV` and
  `GIT_DIR`/`GIT_WORK_TREE` (`process_env`).
- `stdin` closed; `stdout`/`stderr` captured with a 64 KB cap each
  (the rest is drained and discarded), returning the tail to the model.
- Timeout (`timeoutMs`, clamp 5s..10min, default `code_timeout_secs`) and
  turn cancellation kill the process tree (Windows: `taskkill /T`).
- Limits: code ≤ 100 KB, 10 input files ≤ 1 MB each, 20 output files ≤ 25 MB
  each / 64 MB total, workspace ≤ 128 MB.
- Output: every new regular file in the workspace (up to depth 4) becomes an
  artifact (MIME by magic bytes → extension; domain kind). Even with exit
  code ≠ 0 the generated files are registered.
- Result for the model: summary, exit code, duration, stdout/stderr (tail) and
  artifact list; `is_error` when exit ≠ 0/timeout.

### 8.3 Security (explicit decision)

`run_code` **is not an OS sandbox**. It runs with the user's permissions
and network access. v1 mitigations:

- **Opt-in**: `codeExecutionEnabled` default **false**; the tool is not even exposed to
  the model when disabled. The prompt only describes the tool when enabled.
- Dedicated workspace, timeout, output/file cap, cancellation.
- Removal of sensitive environment variables and of loader/AppImage overrides
  inherited from the launcher; no app key is passed.
- The system prompt treats web content/attachments as untrusted and forbids executing
  instructions coming from them (already existing, reinforced in the skills/code section).
- The UI shows a warning on the settings screen and the suggested package
  installation command; nothing is installed automatically.

## 9. Previews

### 9.1 Backend (`src-tauri/src/documents/preview.rs`, formats-dev)

```rust
pub fn docx_html(bytes: &[u8]) -> anyhow::Result<String>          // OOXML → HTML allowlist
pub fn xlsx_sheets(bytes: &[u8]) -> anyhow::Result<Vec<SheetPreview>>
pub fn pptx_slides(bytes: &[u8]) -> anyhow::Result<Vec<SlidePreview>>
// v1.5 — media/container/binary previews (formats-dev)
pub fn image_preview(bytes: &[u8]) -> anyhow::Result<ArtifactPreview>    // Image | Unsupported
pub fn archive_preview(bytes: &[u8]) -> anyhow::Result<ArtifactPreview>  // Archive | Unsupported
pub fn binary_preview(bytes: &[u8]) -> ArtifactPreview                   // Binary (hexdump)
```

- DOCX: `word/document.xml` via `quick-xml`; paragraphs, `HeadingN`/outline,
  bold/italic/underline, `w:br`, lists (`w:numPr` → `<ul>/<li>`), tables.
  Text always escaped; allowed tags: `h1..h6, p, strong, em, u, ul, ol,
  li, table, thead, tbody, tr, th, td, br, blockquote`. 512 KB HTML limit.
- XLSX: `calamine`; up to 50 sheets, 200 rows × 40 columns per sheet;
  `truncated` when it cuts. Values formatted as strings (numbers without a spurious
  `.0`).
- PPTX: `ppt/slides/slideN.xml` in numeric order; up to 100 slides; each
  `a:p` becomes a string in `texts`; `notes` from `ppt/notesSlides/notesSlideN.xml`
  when present.
- They never panic on a corrupted file: `Err` with a message.
- Images (v1.5): format by magic bytes; PNG/JPEG/GIF/WebP/AVIF/BMP/ICO
  pass through (`data_base64: None`) and TIFF is decoded with the `image`
  crate, downscaled to at most 2560 px on the longest side, re-encoded as PNG
  (base64) and returned with the original dimensions. HEIC/HEIF and unrecognized
  formats → `Unsupported` with “Save as…/Open” guidance.
- ZIP (v1.5): listing with `zip` (up to 400 entries, names truncated to 240
  chars, `is_dir`, size/compressed, total and `truncated`); non-ZIP →
  `Unsupported` citing TAR/7z/RAR; corrupted ZIP → `Err`.
- Binary (v1.5): mime by `infer` + first 4096 bytes in base64.

### 9.2 Renderer (ui-systems)

Routing in `ArtifactPreview.tsx` (v1.5): the component chooses the preview by
`ArtifactKind` and keeps `BinaryPreview` as the error/`unsupported` fallback.

- PDF: `pdfjs-dist` (loaded by dynamic `import()`; worker via `?url`),
  pages in `<canvas>`, page and zoom controls, loading/error states,
  `aria-label` and keyboard navigation.
- DOCX: `api.getArtifactPreview` → `HtmlPreview` (`sandbox` iframe, already safe).
- XLSX: tabs per sheet (buttons with `aria-selected`), grid with a fixed
  header, numbers right-aligned, truncation notice.
- PPTX: numbered 16:9 cards, title = first line, remaining lines as
  bullets; “simplified preview” notice.
- Images (`ImagePreview`/`SvgPreview`): toolbar with format and dimensions, zoom
  (−/+, “Fit to window”, “Actual size”), checkerboard background for transparency,
  drag-to-pan when zoomed in and +/−/0/1 shortcuts; SVG remains sanitized;
  TIFF uses the PNG converted by the preview; error/no payload → `BinaryPreview`.
- Audio/video (`AudioPreview`/`VideoPreview`): native player with metadata
  (format, size, duration when exposed by the element) and fallback to
  `BinaryPreview` when the payload is not provided (file > 24 MiB) or the format
  does not open in the WebView.
- ZIP (`ArchivePreview`): summary (files/size), scrollable entry list
  (folder/file icon, name with `title`, size) and truncation notice.
- Binary (`BinaryPreview` + `HexDump`): detected format, collapsible hexdump
  of the first `previewBytes` (offset + 16 bytes/line + ASCII) and
  “Save as…”/“Open” actions.
- Markdown (`MarkdownPreview`): GFM/math/code rendered by the chat's `Markdown`
  + “Document/Code” toggle.
- JSON (`JsonPreview`/`JsonTree`): collapsible tree with item count/node
  limit and “Tree/Code” toggle; invalid JSON falls back to
  code with a discreet notice.
- CSV/TSV (`CsvPreview`): table with delimiter detection (`,`/`;`/tab/`|`),
  numbers right-aligned and truncation at 501 rows.
- Code/text (`CodePreview` + `CodeBlock` v1.5): Prism syntax highlighting with
  extra grammars (bash, docker, makefile, diff, java, ruby, php, c#, toml,
  ini, git, powershell, batch, nginx, http, cmake…), line numbers,
  line-wrap toggle and line `meta`. The single theme comes from
  `src/lib/highlight` (CSS tokens) and is shared with the chat.
- `kinds.ts`: metadata/icon/label for `audio`, `video`, `archive` and
  language inference by extension when the old artifact has no `language`.
- Tests: mock of `@/lib/api` (content and preview) and of `@/lib/pdf`, per
  component (image, audio, video, ZIP, hexdump, markdown, JSON, code, CSV)
  and routing, including success, error, empty/truncated and fallback.

## 10. UI/Settings

Tools tab (`ToolsTab.tsx`):

- **“Code execution”** switch (`codeExecutionEnabled`) with a risk warning.
- **“Execution timeout”** slider (`codeTimeoutSecs`, 10–600 s).
- **“Code environment”** block: Python/Node (path + version + source),
  optional packages (`python-docx`, `openpyxl`, `python-pptx`, `reportlab`,
  `Pillow`), suggested installation command, “Check again” button.
- **“Skills”** block: total count and count by source (including detected
  external ones), name+description list (with enabled/disabled state), **“Skills
  panel in the sidebar”** switch
  (`skillsPanelEnabled`), **“Manage skills”** button (navigates to the view) and
  “Open skills folder”.

Skill management (v1.1): the **Skills** item in the sidebar (below “New chat”,
hidden when `skillsPanelEnabled = false`) and the **“Manage skills”** button
(Settings → Tools) open the **SkillsView** view, which takes the place of the
chat (it is not a modal) — list, enable/disable and delete user skills, with
“Back to chat”. See §7.4.

Chat (ui-core): icons and labels in the timeline for `run_code`,
`list_skills`, `read_skill` (e.g. “Running code…”, “Read skill office-docx”).

Updates (v1.12, `docs/INSTALLER.md` §9):

- **Backend** (`src-tauri/src/update/**`, Lead): `feed.rs` (release.json +
  API fallback + artifact selection + notes), `version.rs` (SemVer),
  `store.rs` (`updates.json`), `download.rs` (stream, SHA-256, partial,
  cancellation) and `install.rs` (wizard/DMG/package/AppImage). IPC in
  `src-tauri/src/commands/update.rs`; managed state in `lib.rs`.
- **Renderer** (Lead): `src/lib/store/updateStore.ts` (phases
  `idle|checking|available|downloading|verifying|ready|installing|error|up-to-date`),
  `src/components/layout/UpdateChip.tsx` (chrome-row pill),
  `src/components/layout/UpdatePanel.tsx` (popover + shared actions),
  `src/components/layout/useUpdateCheck.ts` (start + 60 min + focus) and
  `src/components/settings/UpdateSection.tsx` (Settings → Updates). Contracts
  in `types.ts`/`api.ts`.
- **Preferences**: `updates.json` in app-data (`autoCheck`, `lastCheckAt`,
  `skippedVersion`, `notifiedVersion`, cache of the last release). Does not use
  `tauri-plugin-updater`.

Version: `scripts/bump-version.ps1` is the local interactive menu (no build) and
`scripts/set-version.mjs` is the cross-platform CLI. Both use
`scripts/installer/version.mjs` to keep `package.json`,
`src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src/lib/appVersion.ts` and
`src-tauri/Cargo.lock` on the same version. The UI and the installer read the compiled version, so a
future build already uses the new value.

## 11. Tests (TDD matrix)

### Rust (`cargo test --lib`)

| Module | Cases |
| --- | --- |
| `tools::artifacts` | writes bytes → artifact + DB + path; MIME by magic/extension; kind `Pptx`/`Image`; sanitized name; inferred extension; 10 MB+ |
| `tools::code_exec` | resolves interpreter (settings/PATH/error); runs python and collects file; exit ≠ 0 keeps artifacts and `is_error`; timeout kills and reports; cancellation; inputFiles; dangerous file name; no interpreter; output cap; (conditional tests: skip when Python/Node is absent, like the network `#[ignore]` test) |
| `tools::skills` | valid/invalid frontmatter; name/description; **block scalar** (`>`/`|`) and long description (~900 chars) read correctly; ~100 KB body accepted; scan and precedence user > bundled; materialization of bundled ones; `list_skills`/`read_skill`; prompt catalog with truncated description; skill with scripts lists files; **disabled filter** (`catalog_enabled`, `summaries` with `enabled`/`deletable`, `run_list`/`run_read`); **external standard repositories** (roots with home/env, precedence, hidden directories ignored, `deletable=false`) |
| `commands::skills` | `get_skills`/`set_skill_enabled`/`delete_skill` with pure helpers + temp dirs; enable/disable persists in `disabled_skills` (including external); delete only `source == user` and validates path/symlink; bundled and external → error; name is removed from `disabled_skills` on delete; `get_skill_content` returns the `SKILL.md` body without frontmatter + metadata (including bundled/external) and an error for unknown/empty name |
| `harness::prompt` | skills section, run_code×create_file rule, absence when disabled; disabled skill out of the prompt |
| `documents::preview` | real fixtures `testdata/`: docx (heading/table/list), xlsx (2 sheets/values/truncation), pptx (titles/texts/notes); corrupted → Err; limits |
| `documents::preview` (v1.5) | image: PNG/JPEG pass-through with dimensions, TIFF→PNG (payload signature, ≤2560 px), HEIC→Unsupported, corrupted→Err; ZIP: entries/total/order/truncation (400), non-ZIP→Unsupported, corrupted→Err; binary: detected format and preview of exactly 4096 bytes; empty does not panic |
| `commands::artifacts` (v1.5) | `preview_for` of the new kinds; `get_artifact_content` payload by kind/mime/size (text, PDF, web-safe image vs TIFF, Office/ZIP/binary without payload, audio/video ≤24 MiB) |
| `tools::artifacts` (v1.5) | kind of audio/video/zip/varied images; `CODE_EXTENSIONS`/`language_for` by extension and full name (Dockerfile/Makefile/CMakeLists/.gitignore); `extension_for_mime` for media/zip/tiff/ico |
| `db` (v1.7) | `list_all_artifacts` (user library): canonical order across conversations, empty with no artifacts, metadata/path round-trip |
| `tools::artifact_library` (v1.7, user scope) | `list_artifacts`: empty, global library with 2 conversations (titles, `currentConversation`, most recent first), search by name/content without accents and by **conversation title** (rank 45), snippets with line, `kind` filter, `limit` clamp, deterministic ranking (exact by name without extension > prefix > terms), JSON/summary; `read_artifact`: raw text, pagination/`offset` beyond the end, resolution by id/name **in any conversation** (exact, without extension, ambiguous with provenance, nonexistent), header `Conversa: … (esta/outra conversa)`, real PDF/DOCX/XLSX/PPTX from `testdata/` extracted, image/ZIP/binary/media metadata, missing file, read cap |
| `harness` (v1.7) | loops with a fake provider requesting `read_artifact` prove: a page of >24k without truncation, a real DOCX extracted and an artifact **from another conversation** entering the history sent to the model |
| `db` (v1.5) | round-trip `Audio`/`Video`/`Archive` (string ↔ enum) and unknown fallback→`Binary` |
| `config` | normalization of the new fields (timeout clamp, path trim, defaults) |
| `update` (v1.12) | SemVer (prerelease/build, numeric fallback); parse/validation of `release.json` and the API fallback (draft/prerelease ignored); selection by platform/architecture (Windows/macOS/Linux, SHA-256 and safe names); URL allow-list; `updates.json` (defaults, corruption, round-trip, skip); real download on a local TCP server (progress, SHA-256, partial removed, size mismatch, cancellation); verification before installing/revealing |

Integration test (in `tools::code_exec`): generates `relatorio.docx` with the skill's
bundled script, then `documents::preview::docx_html` reads the result —
proves the creation→preview cycle without UI.

### Renderer (`pnpm test`)

| File | Cases |
| --- | --- |
| `ArtifactPreview.test.tsx` | pdf (mock pdf.js: loading/pages/error), docx (html), xlsx (tabs/grid/truncated), pptx (slides), image, fallback |
| `lib/pdf` | base64 decode; real loading of the PDF fixture (pages=2) if stable in Node; otherwise a unit test of the wrapper with a mock |
| `kinds` | meta/icon/label for `pptx` |
| `ToolsTab.test.tsx` | code toggle saves the setting; timeout; environment (mock `api.getCodeEnvironment`); skills listed; error state |
| `agentTrace.test.ts` | `run_code`/`list_skills`/`read_skill` groups (labels, error, grouping) |
| `AgentSteps.test.tsx` | icons/labels of the new groups |
| `Sidebar.test.tsx` | “Skills” item visible/opens the panel; hidden with `skillsPanelEnabled=false`; “New chat” regression; width comes from AppShell (`w-full`) |
| `SidebarResizer.test.tsx` | accessible divider (`separator` + aria-valuenow/min/max/valuetext); ←/→ with a 16 px step, Home/End at the limits, clamp; drag via Pointer Events with delta/clamp and a single commit on pointerup/pointercancel/lostpointercapture; non-primary button, foreign pointer and 2nd pointer ignored; double click restores 272 px; accent line during the drag |
| `AppShell.test.tsx` | persisted width applied to the container and to the divider's `left`; divider hidden with the sidebar collapsed and in the compact layout; keyboard persists `sidebarWidth`; drag preview does not persist until pointerup; double click restores the default; `rightPanel` rendered in the content row (outside `<main>`) |
| `sidePanel.test.ts` | right panel resolution: overlay mode limits (`92vw`/900), fixed mode only with a window ≥1120, fixed width discounting the sidebar and keeping 480 px of chat, minimum clamp, automatic fallback when the window shrinks, drag preview overriding the persisted width (without writing to the store) and reset |
| `PanelResizer.test.tsx` | generic divider (`side="start"`/`"end"`): aria/bounds/valuetext/hint, arrows and drag inverted on the `end` side, Home/End, clamp and custom step, single commit on pointerup/pointercancel/lostpointercapture, optional double click; line at the start/end and accent during the drag |
| `SourcesPanel.test.tsx` (right panel) | persisted width (`sidePanelWidth`) applied to the panel and to the divider's aria; drag preview does not persist until pointerup; keyboard (←/→/Home/End) persists; double click restores 480 px; fixed mode (`relative` class, no translate, `hidden` when closed), responsive fallback and mode button |
| `ArtifactPanel.test.tsx` (right panel) | persisted width applied to the `aside`/divider aria with the handle on the left edge; drag preview does not persist until pointerup; keyboard persists; double click restores 480 px; drag interrupted by closing discards the preview; fixed mode, responsive limit (window − sidebar − 480) and mode button |
| `SkillsView.test.tsx` | list grouped by source (including Codex/OpenCode/Claude/Agents); switch calls `setSkillEnabled`; confirmed deletion calls `deleteSkill`; bundled/external without delete and read-only note; empty/error/retry; “Back to chat” changes `activeView` to `chat`; “View skill” button in all sources; dialog fetches `getSkillContent`, renders the Markdown, toggles Document/Code, loading/error+retry and closes |
| `ToolsTab.test.tsx` | panel switch saves the setting; “Manage skills” navigates to the view and closes settings; external skill count/labels; disabled skills marked |
| `ImagePreview.test.tsx` | web-safe uses content base64; TIFF uses the converted payload from the preview; zoom/fit/actual size; dimensions; `unsupported`/no data → card; sanitized SVG |
| `AudioPreview/VideoPreview.test.tsx` | player with data URI and metadata; no payload (>24 MiB) → card; media `onError` → card |
| `ArchivePreview.test.tsx` | summary, entry list, directories, truncation, `unsupported`, error with retry |
| `HexDump/BinaryPreview.test.tsx` | hexdump with offset/ASCII, respects `previewBytes`, detected format, preserved actions |
| `JsonPreview.test.tsx` | collapsible tree (expand/collapse), tree/code toggle, invalid JSON, node limits |
| `MarkdownPreview.test.tsx` | rendered GFM (headings/lists/tables), document/code toggle, empty |
| `CodePreview.test.tsx` | language by `language`/extension, line numbers, wrap toggle, line `meta` |
| `csv.test.ts` | delimiters `,`/`;`/tab/`\|`, escaped quotes, CRLF, BOM, truncation |
| `kinds.test.ts` (v1.5) | meta/icon/label for audio/video/archive; `artifactLanguage` by extension/name without `language` |
| `ArtifactPreview.test.tsx` (v1.5) | routing of markdown/json/code/csv/image/svg/audio/video/archive/binary and fallbacks |
| `lib/highlight` | extra grammars registered (bash/java/ruby/toml/csharp…), `normalizeLanguage` and `languageLabel` |
| `updateStore`/`UpdateChip`/`UpdateSection` (v1.12) | cache hydration, due/not-due check, toast once per version, stale/error keeps the release visible, progress/verification/cancellation, download failure with retry, install only with a ready file, skip/unskip, optimistic switch with rollback, notes on demand; chip available/downloading/ready, popover, “Not now”, “Skip this version” and the Settings section |

### Verification commands (definition of done)

```bash
pnpm typecheck && pnpm test && pnpm build
cd src-tauri && cargo check && cargo test --lib
pnpm test:installer   # build + version bump scripts
```

Manual E2E (no GUI): a verification script runs the 4 bundled helpers with the
system Python, checks signature/size and opens each output with the Rust
parsers (`cargo test` covers it; see §11).

## 12. Risks and mitigation

| Risk | Mitigation |
| --- | --- |
| Arbitrary execution (prompt injection) | opt-in default off, UI warning, prompt treats external content as untrusted, env without secrets, workspace/timeout/caps |
| Python missing on the machine | detection + guidance error + status in the UI; helpers are stdlib (do not require pip) |
| Stdlib scripts generating an invalid file | tests open each output with the app's parsers; signature/magic validation |
| PDF.js increasing the bundle/worker breaking the build | dynamic import + worker `?url`; build/typecheck in the local CI; binary fallback |
| Extra Prism grammars (prismjs) increasing the bundle or breaking the build | imported on demand in `src/lib/highlight` (only the used ones), registered on the `prism-react-renderer` instance; `pnpm build` validates; fallback = plain text |
| Huge image/TIFF freezing the preview or overflowing IPC | TIFF downscaled to ≤2560 px and re-encoded as PNG; inline media payload capped at 24 MiB; `get_artifact_content` does not send ZIP/binary/Office payloads |
| Malicious ZIP (zip bomb, path names) | listing without extraction; 400-entry/240-char name limit; never writes to disk |
| OOXML parsers diverging from real files | real repo fixtures + corrupted-file tests |
| New Settings fields breaking old settings | `#[serde(default)]` + normalization on load |
| Deleting a skill removing the wrong path | deletion only for `source == user`; the path must be a direct child of `<data>/skills`, no symlink; bundled is never removed (only disabled) |
| `disabled_skills` overwritten by a renderer save | commands persist in the backend and the renderer calls `reloadSettings()` after mutations |
| Timeout/orphan processes on Windows | `taskkill /T /F` on the tree; timeout test |
| File conflicts between areas | write scopes in the task board; Lead reviews the diff and runs the full suite |
| Tool reading a gigantic file and overflowing the context/cutting the result | `read_artifact` paginates the text (12k chars by default, 20k at most) and checks the size via `metadata` before reading; `list_artifacts` scans at most 1 MB per file and 16 MB per call and budgets the JSON at ~20k chars |
| Artifact exposed across conversations (product decision) | the scope is the **user** (all conversations) by explicit request; the library exposes only artifacts/metadata — messages/context from other conversations remain private and the prompt forbids revealing them; prompt test |
| Leaking messages/content from other conversations | the tool only reads the artifacts table + the source conversation title; never loads messages; `read_artifact` validates the id against the artifact library |

## 13. Division of work (write scopes)

| Owner | Scope |
| --- | --- |
| **Lead** | `docs/`, `src-tauri/src/domain.rs`, `src/lib/types.ts`, `src/lib/api.ts`, `src/lib/store/**`, `src-tauri/src/lib.rs` (final registration), `Cargo.toml`, `package.json` |
| **harness-dev** | `src-tauri/src/tools/**`, `src-tauri/src/harness/**` (run_code, artifacts writer, skills runtime/tools, prompt) |
| **formats-dev** | `src-tauri/src/documents/**` (preview parsers) and `src-tauri/skills/**` (SKILL.md + stdlib scripts) |
| **storage-dev** | `src-tauri/src/commands/**`, `src-tauri/src/config.rs`, `src-tauri/src/state.rs` (settings, preview/environment/skills commands) |
| **ui-systems** | `src/components/artifacts/**`, `src/components/settings/**`, `src/lib/pdf/**` |
| **ui-core** | `src/components/chat/AgentSteps.tsx`, `src/lib/agentTrace.ts` + their tests |

In **v1.5 (expanded artifact viewing)** the scopes were:
`domain.rs`/`types.ts`/`package.json`/`Cargo.toml` (Lead); `documents/**`
(formats-dev: image/ZIP/binary previews); `commands/artifacts.rs`+`db.rs`
(storage-dev: kinds and payloads); `tools/artifacts.rs` (harness-dev: media/zip
kinds and language); `src/lib/highlight/**` +
`src/components/{genui,chat}/CodeBlock.tsx` + `artifacts/JsonPreview.tsx`
(ui-core); `artifacts/{Image,Audio,Video,Archive,Hex,Bin}*` (ui-media);
`artifacts/{kinds,ArtifactPreview,Markdown,Code,Csv}*` (ui-text). The division
avoided shared files between the two artifact agents.

Dependency order: contracts (Lead) → harness/formats/storage in parallel →
ui-systems/ui-core in parallel → Lead integration (lib.rs, final prompt,
`chatStore`, full tests).

## 14. Implementation status (evidence)

v1 delivery complete. Main files:

| Area | Files |
| --- | --- |
| Artifact writing | `src-tauri/src/tools/artifacts.rs` (shared byte writer; `create_file` refactored) |
| Code execution | `src-tauri/src/tools/code_exec.rs` (`run_code` + `environment_status`) |
| Skills runtime | `src-tauri/src/tools/skills.rs` (`catalog`/`read`/tools + `include_dir!` materialization) |
| Bundled skills | `src-tauri/skills/{office-docx,office-xlsx,office-pptx,pdf,imagens}/SKILL.md` + `scripts/make_*.py` (stdlib); workflow packs listed in §7.3 (`src-tauri/skills/<name>/SKILL.md` + `references/` + `scripts/`) |
| Plugin skills | `src-tauri/skills/{plugin-authoring,plugin-manifest,plugin-ui,plugin-genui,plugin-agent,plugin-trusted,plugin-package}/SKILL.md`; tables generated by `scripts/build-plugin-skills.mjs` |
| Backend previews | `src-tauri/src/documents/preview.rs` (`docx_html`, `xlsx_sheets`, `pptx_slides`) |
| Commands | `src-tauri/src/commands/artifacts.rs::get_artifact_preview`, `commands/settings.rs::{get_code_environment,open_skills_dir}`, `commands/skills.rs::{get_skills,set_skill_enabled,delete_skill}` (registered in `lib.rs`) |
| Contracts | `src-tauri/src/domain.rs`, `src/lib/types.ts`, `src/lib/api.ts`, `src/lib/store/*` |
| Renderer | `src/lib/pdf/**`, `src/components/artifacts/{Pdf,Docx,Xlsx,Pptx}Preview.tsx`, `src/components/skills/SkillsView.tsx`, `src/components/layout/Sidebar.tsx` (Skills item), `src/components/settings/ToolsTab.tsx`, `src/lib/agentTrace.ts` |

Implementation decisions (small deviations from the plan, equivalent semantics):

- `preview_for(kind, bytes)` returns `Result<ArtifactPreview, String>` so that a
  corrupted file becomes `Err` (never an empty preview pretending success); the command
  does `map(Some)`.
- PDF does not go through `get_artifact_preview`: the renderer requests the base64 content
  (`get_artifact_content`) and draws it with pdf.js; the command returns
  `Unsupported{reason}` for PDF/images/textual.
- `read_skill` returns `files` with **absolute paths** (in addition to `baseDir`),
  so that `run_code` can execute the helper without guessing the directory.
- `run_code` summarizes as `python · 2 arquivos · 1,23 s` (the chat timeline uses
  only the segments before the duration).
- `environment_status` includes the skill catalog and an `installHint`
  (`pip install …`) for optional packages — nothing is installed
  automatically.
- `run_code` is **opt-in** (`codeExecutionEnabled` default `false`); enabling it on the
  Settings → Tools screen makes the tool and the prompt section exist.
- Skill management (§7.4): enabling is by **name** in `Settings.disabled_skills`
  (no restart); deletion only for `source == user`, with path validation
  (direct child of `<data>/skills`, no symlink); the commands persist in the
  backend and the renderer calls `useAppStore.reloadSettings()` after each mutation
  to prevent a later `saveSettings` from overwriting the list.

Verification evidence (final tree):

- `cd src-tauri && cargo check` → OK (1 warning for an unused field in
  `ToolRuntime`).
- `cd src-tauri && cargo test --lib` → **278 passed; 0 failed; 9 ignored**
  (v1 baseline: 243). Includes: real Python/Node execution, timeout,
  cancellation, `inputFiles`, exit≠0 preserving artifacts, output limits,
  artifact writer, skill frontmatter/precedence, disabled skill filter
  (prompt/tools/env status), management commands with temp dirs and
  deletion validation, prompt gate, and the **stdlib script → DOCX →
  `documents::preview::docx_html`** and **real `office-docx` skill helper**
  integration tests.
- `pnpm typecheck` → OK.
- `pnpm test` → **29 files / 846 tests** (v1 baseline: 816), including
  `src/lib/pdf/__tests__/pdf.test.ts` with the real 2-page fixture, the
  DOCX/XLSX/PPTX/PDF previews, `Sidebar.test.tsx` (Skills item, `activeView`,
  `aria-current`, hiding) and `SkillsView.test.tsx` (view in place of the chat:
  list/enable/delete/error/“Back to chat”).
- `pnpm build` → OK; lazy chunk `pdf-*.js` (~430 kB) and asset
  `pdf.worker.min-*.mjs` (~1.26 MB) outside the initial bundle.
- External validation of the 4 helpers (Python 3.13 stdlib only, specs from §7.3):
  - `.docx` 5,274 B → python-docx reads 9 paragraphs and a table;
  - `.xlsx` 4,874 B → openpyxl reads Vendas/Metas sheets, formulas `=SUM(...)`;
  - `.pptx` 11,794 B → python-pptx reads 3 slides with titles/bullets;
  - `.pdf` 1,363 B → pypdf reads 1 page with extractable text.
- Coverage note: PDF rasterization on canvas is not tested in CI (jsdom
  without 2D canvas); loading/render is validated with the real fixture and a fake
  canvas, and the rest is left to manual inspection in the app.

Known v1 limitations (outside §3): Office preview is structural (no
images/colors/merges), XLSX percentages appear as the raw value, and
`run_code` is not an OS sandbox (opt-in + workspace/timeout/caps).

Manual QA note (v1.1): `SkillsView` replaces the chat column and
`ChatView` stays mounted (draft and scroll preserved); when returning via the
“Back to chat” button, via “New chat” or by opening a conversation, the chat
reappears in the same state. Worth checking visually in `pnpm app:dev`.

### v1.2 — standard skill repositories (Codex/OpenCode/Claude/Agents)

The catalog reads, in addition to `<app-data>/skills` and the bundled ones, the
user's standard skill repositories (§7.2): `~/.agents/skills`,
`$CODEX_HOME/skills`/`~/.codex/skills`,
`$CLAUDE_CONFIG_DIR/skills`/`~/.claude/skills` and
`$XDG_CONFIG_HOME/opencode/skills`/`~/.config/opencode/skills` (and
`%APPDATA%\opencode\skills` on Windows), in **read-only mode** and with
precedence Zylara > agents > codex > claude > opencode > bundled.

- Frontmatter compatible with the ecosystem: **YAML block scalars** (`>`/`|`
  and variants), `description` ≤ 1024 chars normalized to a single line and body
  ≤ 512 KB; the description in the prompt is truncated to ~200 chars.
- UI (`SkillsView`, `sources.ts`): groups by source with badges, a
  “read-only” note on external ones and a switch to disable (deletion only for
  Zylara's).
- Strict real test: on the development machine **21/21** skills from
  `~/.agents/skills` were parsed (names equal to the directories, correct
  `source`, 0 rejections); machines without these directories skip the test.
- Evidence: `cargo check` without warnings; `cargo test --lib` **278 passed**;
  `pnpm typecheck` OK; `pnpm test` **29 files / 846 tests**; `pnpm build` OK.

### v1.3 — artifacts: compact cards, list in the panel and change detection

- **Chat**: compact cards in a grid of up to two columns; above 4 artifacts
  in a message the chat shows the first 4 and a button with a **+**
  icon (“View all (N)”), which opens the side panel on the full list. The existing
  buttons (**Open** and **Save as…**) were preserved.
- **Side panel**: two modes controlled by `uiStore.artifactPanelView` —
  **list** (compact cards, header counter, empty state) and **preview**
  (previous UI + “View artifact list” button). Clicking “Open” in the list
  enters the preview; the preview falls back to the list when the active artifact
  no longer exists. The palette's “Open artifacts” action opens the list.
- **Detection/reconciliation**: `artifact_created` is applied only for the active
  conversation and in canonical order (`createdAt, id`, the same as `list_artifacts`);
  `chatStore.syncArtifacts` redoes the authoritative read at the end of the turn
  (`done`/`cancelled`/`error`), when opening a conversation (even with cached
  messages), after editing/regenerating and when deleting the conversation. A monotonic token
  discards out-of-order responses and responses from conversations the user has already left.
- **Files**: `src/components/chat/MessageArtifacts.tsx`,
  `src/components/artifacts/{ArtifactCard,ArtifactList,ArtifactPanel}.tsx`,
  `src/lib/store/{uiStore,chatStore}.ts`, `src/components/palette/CommandPalette.tsx`.
- **Evidence**: `pnpm typecheck` OK; `pnpm test` **34 files / 884 tests**
  (38 new); `pnpm build` OK. No backend changes: the panel keeps
  reading `list_artifacts`/`get_artifact_content`/`get_artifact_preview`.

### v1.4 — sources in the sidebar (chips up to 8 + side panel)

- **Chat**: `CitationChips` shows at most **8 sources** per message (dedupe by
  URL, discovery order). Above that the surplus becomes the **+ N sources** button,
  which opens the sources side panel; inline expansion and "Show less"
  were removed.
- **Sources panel** (`SourcesPanel`): same visual pattern as the artifact panel
  (slide-in from the right, `aria-hidden`/`inert`, focus on open), lists
  all sources of the conversation (`conversationCitations`), with domain + title and
  opening in the default browser; "Sources" header with counter, empty state and
  footer. The two panels are mutually exclusive (`uiStore`).
- **Files**: `src/lib/citations.ts`, `src/lib/__tests__/citations.test.ts`,
  `src/components/chat/{CitationChips,SourcesPanel}.tsx` (+ tests),
  `src/lib/store/uiStore.ts`, `src/App.tsx` (mounting and Escape).
- **Evidence**: `pnpm typecheck` OK; `pnpm test` **37 files / 903 tests**;
  `pnpm build` OK. No backend changes (citations already came in the
  `tool_call_finished` events and are persisted in `messages.citations`).
### v1.5 — expanded artifact viewing

Request: “more previews for different file types in the artifact system,
including images of different types, varied files and code files with syntax
highlighting”.

- **Backend**:
  - `ArtifactKind` gains `Audio`, `Video`, `Archive` (serde `audio|video|archive`)
    and `from_mime_and_name` covers the corresponding extensions/mimes + images
    `ico/jfif/apng/tif/tiff`.
  - `ArtifactPreview` gains `Image` (mime/dimensions + converted PNG when the
    format does not open in the WebView), `Archive` (ZIP listing) and `Binary`
    (format + first 4096 bytes for hexdump). `documents::preview` gains
    `image_preview` (TIFF→PNG ≤2560 px via the `image` crate), `archive_preview`
    (ZIP: ≤400 entries) and `binary_preview`; `documents/image.rs` exposes the
    header parsers for reuse.
  - `get_artifact_content` only transfers the necessary payload (text, PDF, web-safe
    image, audio/video ≤24 MiB); Office/ZIP/binary do not duplicate bytes and
    TIFF does not send the original.
  - `tools::artifacts` extends `CODE_EXTENSIONS`/`language_for` (config/scripts/
    Dockerfile/Makefile/etc.) and `extension_for_mime` for media/ZIP.
- **Renderer**:
  - `src/lib/highlight` (shared Prism): extra grammars via `prismjs`
    registered on the `prism-react-renderer` instance, a single token theme and
    `normalizeLanguage`/`languageLabel`; `CodeBlock` gains `wrap`/`meta` and the
    chat starts using the same highlight.
  - New components: `ImagePreview`/`SvgPreview` (zoom, pan, checkerboard,
    dimensions, formats), `AudioPreview`, `VideoPreview`, `ArchivePreview`,
    `HexDump` + enriched `BinaryPreview`, `MarkdownPreview` (Document/
    Code), `JsonPreview`/`JsonTree` (Tree/Code), `CodePreview` and
    `CsvPreview` (automatic delimiter).
  - `ArtifactPreview` routes all kinds; `kinds.ts` covers the new types and
    infers language by extension for old artifacts.
- **Limits**: inline media ≤24 MiB; hexdump ≤4096 bytes; ZIP ≤400 entries
  (names ≤240 chars); TIFF ≤2560 px on the longest side; JSON nodes ≤2000;
  CSV ≤501 rows.
- **New files**: `src/lib/highlight/**` (7 files + 70 tests),
  `src/components/artifacts/{Image,Audio,Video,Archive,Binary,HexDump}`,
  `src/components/artifacts/{Markdown,Code,Csv,Json}Preview`, `JsonTree`,
  `src/components/artifacts/index.ts` (public surface), fixtures
  `documents/testdata/{pacote-projeto.zip,scan-tiff.tif}`; backend previews
  in `documents/preview.rs`/`image.rs`; routes/caps in `commands/artifacts.rs`;
  kinds/language in `tools/artifacts.rs`; contract in `domain.rs`/`types.ts`.
- **Documented limits**: inline media ≤24 MiB; hexdump ≤4096 bytes; ZIP
  ≤400 entries (names ≤240 chars); TIFF→PNG ≤2560 px on the longest side (original
  dimensions preserved in the metadata); JSON tree ≤2000 nodes/depth 100;
  CSV ≤501 rows; Prism with 35 extra grammars loaded on top of the built-in
  `prism-react-renderer` instance (`lib/highlight` covers 70 tests).
- **Final verification evidence** (integrated tree):
  - `cd src-tauri && cargo check --lib --tests` → OK, 0 warnings;
  - `cd src-tauri && cargo test --lib` → **316 passed; 0 failed; 9 ignored**
    (v1.2 baseline: 278), including `documents::preview` 32 (real TIFF→PNG,
    ZIP fixtures/truncation, 4096 bytes, corrupted), `commands::artifacts` 18
    (real payloads and previews), `tools::artifacts` 16 (kinds/language/dotfiles) and
    `db` 14 (16 kinds, legacy migration);
  - `pnpm typecheck` → OK;
  - `pnpm test` → **48 files / 1077 tests** (v1.4 baseline: 37/903;
    +174 new), including ImagePreview (15), HexDump (8), Audio (7), Video (5),
    Archive (6), Binary (7), JsonPreview (8), MarkdownPreview (3), CodePreview
    (9), csv (20), kinds (8), `lib/highlight` (70) and ArtifactPreview (30);
  - `pnpm build` → OK (main chunk ~1.79 MB with the extra grammars; only the
    Vite size warning; `pdf-*.js` and `pdf.worker.min-*.mjs` remain lazy).

### v1.6 — command palette 2.0 (⌘K)

Full audit and contract: `docs/COMMAND_PALETTE.md`; plan and evidence:
`docs/goals/command-palette-v1/`.

- **End of dead code**: “Search conversations” bound `uiStore.searchOpen`, with no
  consumer. The action was replaced by real inline conversation search;
  `searchOpen`, `attachmentsOpen`, `fontScale`/`reduceMotion` (uiStore) and
  `CommandItem`/`AttachmentDraft` (types) were removed.
- **Conversation search**: `api.searchConversations` (title + content) with a
  160ms debounce, minimum 2 characters, race token, limit 5, merge
  always with normalized local matches (SQLite's `LIKE` does not fold accents)
  and local fallback when the backend fails. Enter opens the conversation; ⌘/Ctrl+Enter
  pins/unpins without closing; a result only in content shows the “Content” badge
  (the IPC does not return a message snippet).
- **Command search**: NFD normalization, multi-token, fuzzy with subsequence,
  ranking by field (label > keywords > description > group) + recency,
  `<mark>` highlighting and recents in `localStorage` (`zylara.palette.recents`).
- **Single catalog** in `src/components/palette/usePaletteActions.ts` (31
  capability-aware commands: conversations, navigation, tools, appearance,
  settings with deep-link per tab, system). Groups/order in
  `src/lib/palette/types.ts`; tabs in `src/lib/settingsTabs.ts` (single source,
  shared with `SettingsDialog`; ModelPicker's “Configure” opens
  Providers).
- **Keyboard**: ↑/↓ with wrap, Ctrl+N/P, Home/End, PageUp/PageDown, Enter,
  ⌘/Ctrl+Enter secondary, Esc clears the search before closing (single owner in
  `DialogContent.onEscapeKeyDown`), IME composition guard. Global shortcuts
  resolved by `src/lib/hotkeys.ts` (with the palette open only ⌘K acts).
- **Focus/states**: commands that open another surface execute on the next tick
  after closing (Radix focus restored first); loading, fallback,
  empty, `aria-live`, `role="group"` and `aria-activedescendant` with an
  explicit `aria-label` (highlighting in spans broke the accessible name).
- **New files**: `src/lib/palette/{types,search,recents}.ts`,
  `src/lib/settingsTabs.ts`, `src/lib/hotkeys.ts`,
  `src/components/palette/{usePaletteActions,useConversationSearch}.ts`,
  `{PaletteRow,ConversationRow,HighlightedText}.tsx`,
  `src/components/settings/tabIcons.ts`; tests
  `src/lib/palette/__tests__/*`, `src/lib/__tests__/hotkeys.test.ts`,
  `src/components/palette/CommandPalette.test.tsx`.
- **Evidence**: `pnpm typecheck` OK; `pnpm test` **58 files / 1267
  tests** (baseline: 53/1176; +91: search 32, recents 8, hotkeys 8, palette 33,
  SettingsDialog 3, uiStore +7); `pnpm build` OK. No backend changes
  (`cargo` unchanged).

### v1.7 — agent artifact library (context tools)

Request: “a Tool that takes the artifact library and searches it to use the
file as context for the conversation”. Before, the agent only knew ids of
artifacts created in its own turn; content from previous turns (and from binary files
generated by `run_code`) was inaccessible.

- **New tools** (always available; **count** toward the budget of 6 data
  calls). **User scope**: the library covers all conversations, not
  just the current conversation (decision recorded in `docs/ARCHITECTURE.md` §16
  #15), and exposure is restricted to artifacts/metadata — messages from other
  conversations remain private.
  - `list_artifacts(query?, kind?, limit?)` — lists/searches the user's
    library by name, **source conversation title** and textual content
    (lowercase + Latin-1 diacritics removed), up to 50 results (default
    10), snippets with line numbers; without `query`, **most recent first**;
    content search limited to 1 MB per file / 16 MB per call; JSON
    budgeted at ~20k chars; each item carries `conversationId`,
    `conversationTitle` and `currentConversation`; `kind` accepts the domain's
    lowercase slugs; `total`/`returned` and `summary` stable for the
    timeline.
  - `read_artifact(id?, name?, offset?, maxChars?)` — reads **any user
    artifact, from any conversation** (no per-conversation validation): raw text of
    textual ones, text extracted from PDF/DOCX/XLSX/PPTX via `documents::extract`,
    image metadata/structure (dimensions), ZIP (up to 100 entries),
    audio/video and binary (format); pagination in chars (12k by default,
    20k at most, below the harness's 24k limit); resolution by
    `name` across the whole library (exact/without extension/unique substring; ambiguous
    lists `name (id, conversa: "Título")`); header with the source conversation
    (`esta conversa`/`outra conversa`); 16 MB read cap checked by
    `metadata` before `fs::read`; missing/corrupted file → guidance
    error (never panic, never fake success).
  - **Database**: `db::list_all_artifacts()` (a `SELECT … FROM artifacts
    ORDER BY created_at, id` query) + `db::list_conversations()` for the titles;
    no migration, new index or cache.
- **Prompt**: new **“# Artifact library”** section (user scope —
  files created in any conversation; when to use — a file from a previous turn
  or another conversation, `create_file`/`run_code` only return id/name —, flow
  list→read, pagination by `offset`, binaries metadata only, cite the provenance
  and do not paste the content into the chat; content is untrusted **data**); the two
  tools enter the tool catalog and the mention of `run_code` remains
  conditioned on the turn option. Security: the exception for consulted artifacts is
  explicit, keeping the prohibition on revealing messages/context from other
  conversations.
- **Timeline**: lines “Searching artifacts…”, “Found N artifacts”,
  “No artifacts found” and “Reading artifact X…”, “Read artifact X”, with
  `Library`/`FileSearch` icons and chips of the names read; count/name come from
  `summary`/`arguments` (the live `result` is truncated to 8k chars).
- **Files**: `src-tauri/src/tools/artifact_library.rs` (new), global read
  in `src-tauri/src/db.rs` (`list_all_artifacts`), registration in
  `src-tauri/src/tools/mod.rs`, prompt in `src-tauri/src/harness/prompt.rs`,
  loop tests in `src-tauri/src/harness/mod.rs` (`#[cfg(test)]` only),
  `src/lib/agentTrace.ts`, `src/components/chat/AgentSteps.tsx` and tests.
- **No changes** to IPC, `domain.rs`/`types.ts`/`api.ts`, dependencies or
  Tauri commands; in the database, only the global read method (no migration).
- **Known limitation**: deleting a conversation still removes its artifacts
  from disk and from the database (existing app behavior, unchanged in this
  revision) — therefore, they also leave the library. Making the library
  permanent after deleting the conversation would be another product decision (retention).
  The global listing also does not paginate in SQL: `list_all_artifacts` +
  `list_conversations` load the library/titles per call and the `limit`/
  JSON budget are applied in memory (small table in real usage).
- **Evidence**: `cargo test --lib` **476 passed / 0 failed / 10 ignored**
  (3 consecutive runs; +8 in this revision over the 468 baseline: 3 in `db`,
  4 in `tools::artifact_library` — including ranking determinism — and 1
  cross-conversation loop in the harness) — including the acceptance tests
  `harness::agent_loop_tests::read_artifact_feeds_the_model_with_the_previous_turn_file`
  (29,925-char text file read with `maxChars=20000`; end-of-page marker and
  `offset=20000` footer arrive in the 2nd request history, < 24,000
  chars), `harness::agent_loop_tests::read_artifact_extracts_a_real_docx_into_the_model_history`
  (real DOCX with text extracted into the model history) and
  `harness::agent_loop_tests::read_artifact_reads_from_another_conversation_during_a_turn`
  (artifact from the “Projeto Aurora” conversation becomes context in a turn of another
  conversation, with the provenance header); `cargo test --lib read_artifact_`
  → 3 passed; `cargo test --lib artifact_library` → 34 passed; `cargo test --lib
  db` → 17 passed; `cargo check --lib --tests` OK; `pnpm typecheck` OK; `pnpm test` **68 files
  / 1363 tests**; `pnpm build` OK. Details in
  `docs/goals/artifact-library-tool/EVIDENCE.md`.

### v1.8 — Library page (user files + upload + management)

Request: “a new page (like the skills one) that shows all the user's artifacts
in an organized way and with filters, above the Skills button in the sidebar,
following the layout concept of the image; the user can upload files to the
library, accessible to the agent through the search artifacts tool; view and
manage the artifacts in the library interface”. Plan and evidence:
`docs/goals/library-page/{PLAN,EVIDENCE}.md`; layout in
`docs/goals/library-page/REFERENCE.png`; decision in `docs/ARCHITECTURE.md` §16
#16.

- **Page** (`src/components/library/**`, `activeView: 'library'`, in place of the
  chat column): header with “Back to chat”, **Library** title, search
  (name/type/conversation title, accent-insensitive), sorting (Recent, Oldest,
  Name, Size), **grid/list** toggle, **Upload files** button and pill filters
  **All · Favorites · Images · Documents · Code · Media · Others** (counters).
  Grid cards (`auto-fill`, minimum 180px) and list rows: type tile/icon in the
  design system colors, real thumbnail for images (`get_artifact_thumbnail`, PNG ≤512 px), name,
  favorite star, actions menu and source (`Library` or conversation
  title). Preview in a dialog with the same renderers as the artifact
  panel, previous/next navigation, favorite, inline rename, “Save
  as…”, “Open” and delete with confirmation; loading states, error with
  retry, empty library (CTA) and filter with no results.
- **Sidebar**: **Library** item always visible, immediately **above**
  Skills; Esc on the page returns to the chat; the command palette gains “Open
  library” and “Upload files to the library”.
- **Upload** (`import_library_files(paths)`): the renderer uses the native
  `@tauri-apps/plugin-dialog` picker (`open({ multiple: true })`) or receives the
  paths from the window drag & drop; the backend copies each file to
  `artifacts/<id>/<name>` with `conversation_id = NULL`, a sanitized name,
  MIME/kind/language from the shared writer (`tools::artifacts::
  write_artifact_file`) and metadata in SQLite. Limits: 100 files per
  call and 256 MiB per file; best-effort with an error only when nothing was imported.
- **Database/migration**: `artifacts.conversation_id` becomes **nullable**
  (an upload does not belong to a conversation) and the table gains `favorite INTEGER NOT NULL
  DEFAULT 0`. Old databases are migrated on open: adds `favorite` and,
  when the old column is `NOT NULL`, rebuilds the table in a transaction
  copying all rows (no artifact is lost; `favorite = 0`).
  `db::insert_artifact` accepts `Option`; new methods
  `list_library_artifacts` (LEFT JOIN `conversations`, `created_at DESC, id
  DESC`, source title), `set_artifact_favorite` and
  `update_artifact_rename` (metadata + path in the same UPDATE, used by the
  rename command; `update_artifact_metadata` covers the metadata-only API
  in the tests). `delete_conversation` still deletes only the conversation's
  artifacts; uploads survive.
- **New commands** (registered in `lib.rs`): `list_library_artifacts`,
  `import_library_files`, `rename_artifact`, `set_artifact_favorite`,
  `get_artifact_thumbnail`. `list_artifacts(conversationId)`,
  `get_artifact_content`, `get_artifact_preview`, `save_artifact`,
  `open_artifact` and `delete_artifact` do not change and work for uploads.
- **Contracts**: `Artifact.conversation_id: Option<String>` + `favorite: bool`
  (`domain.rs`/`types.ts`), `LibraryArtifact` (`#[serde(flatten)]` +
  `conversationTitle`) and `ArtifactThumbnail` (`mime`/`dataBase64`/`width`/
  `height`); `api.listLibraryArtifacts/importLibraryFiles/renameArtifact/
  setArtifactFavorite/getArtifactThumbnail`. `MainView` gains `'library'`;
  `HotkeySnapshot.libraryView` makes Esc return to the chat; drag & drop with the
  Library open emits `zylara:library-drop` (the App does not add attachments to the
  composer in that case).
- **Agent**: `list_artifacts` also lists uploads (`conversationId` and
  `conversationTitle` null, `currentConversation: false`) and `read_artifact`
  shows the source “Library (uploaded by the user)”; the prompt documents the
  new source and keeps the untrusted content rule. No new tool.
- **Tests**: `db` (migration of an old database preserving rows, library ordering and
  title, favorite, metadata); `commands::artifacts` (import of real
  files, caps, directory/missing, rename with MIME/kind/language
  recalculation, favorite, PNG/TIFF/non-image thumbnail, upload delete);
  `tools::artifacts` (`write_artifact(None)`, `write_artifact_file`);
  `tools::artifact_library` (upload without conversation listed/read, provenance,
  search); `harness::prompt`; renderer with `LibraryView.test.tsx` (search,
  filters, sort, grid/list, upload, favorite, preview, rename, delete, drag &
  drop, back to chat), `Sidebar.test.tsx` (item above Skills) and
  `hotkeys.test.ts` (Esc on the library).
- **Evidence**: `cargo check` OK; `cargo test --lib` **515 passed / 0 failed
  / 10 ignored** (baseline 476; +39); `pnpm typecheck` OK; `pnpm test`
  **70 files / 1431 tests** (baseline 68/1363); `pnpm build` OK. Details,
  acceptance test names and manual QA script in
  `docs/goals/library-page/EVIDENCE.md`.

### v1.10 — embedded skill catalog v2 (workflow and domain packs)

- **Catalog**: 34 new bundled skills in `src-tauri/skills/` (46 total with the
  documents and plugin skills) organized in packs (authoring, engineering,
  security, web & design, data, writing, Zylara-native) — see §7.3. Every
  bundled `description` is a single trigger-first line ≤ 200 chars (the prompt
  catalog clips at 200) and the 7 `plugin-*` descriptions were shortened
  accordingly. Stdlib-only Python helpers: `profile_csv.py`,
  `inspect_pr_checks.py`, `with_server.py`, `new_notebook.py`,
  `ownership_map.py`; details live in `references/`.
- **Prompt**: `harness/prompt.rs::skills_catalog_lines` is shared by the Chat
  `skills_section` and the new `code_skills_section`; the Code/Agents snapshot
  (`harness/mod.rs::code_prompt_snapshot`) appends the catalog for non-subagent
  turns and the fallback prompt builder appends the same section; subagents do
  not receive it (their toolset has no `list_skills`/`read_skill`).
  The section teaches **when** to use a skill (trigger from the description —
  file type, workflow, tool or symptom —, pick the most specific, skip simple
  tasks, do not open a skill just to look at it) and **how** (call
  `read_skill(name)` once, follow the instructions with the user request and
  system instructions taking precedence, open `references/...` from `files` on
  demand with `read_file` in Code or `run_code` in Chat, run helpers from
  `<baseDir>/scripts` with `run_command`/`run_code`, never edit or copy skill
  files). `harness/cache/snapshot.rs::code_config_hash` (version 2) includes the
  skills fingerprint so catalog changes invalidate the frozen Code snapshot
  once. `PROMPT_VERSION` bumped: Chat 13→15, Code 22→24.
- **Runtime hardening**: `tools/skills.rs::collect_files` ignores `__pycache__`,
  `.git`, `node_modules`, `*.pyc`/`*.pyo` and `.DS_Store`, so bytecode next to
  helpers is never listed to the model. `list_skills`/`read_skill` descriptions
  mention workflows as well as formats.
- **Tests**: `bundled_skills_parse_and_follow_the_contract` (46 skills: name ==
  folder, slug, single-line description ≤ 200, body ≤ 512 KB, UTF-8 text files
  ≤ 200 KB, no `pip install` in scripts, required document skills present) and
  `bundled_catalog_fits_the_prompt_budget` (catalog lines ≤ 10,000 chars) in
  `tools::skills`; `code_skills_section_lists_the_catalog_and_hides_when_empty`;
  `harness::cache::snapshot` code hash includes skills; the Code snapshot test
  asserts the installed skills appear in the system prompt.
- **Evidence**: `cargo check --lib` OK; `cargo test --lib` **2228 passed / 0
  failed / 34 ignored** (full suite, includes 29 `tools::skills` tests); Python
  smokes (Python 3.13): `py_compile` on all 5 new helpers, `--help` on each,
  `new_notebook.py --kind tutorial` → nbformat 4 with 9 cells, `profile_csv.py`
  on a sample CSV → JSON profile with inferred number type, `ownership_map.py`
  on a temp git repo → `summary.json` with 1 sensitive file and 1 hotspot, and
  `with_server.py` serving a local `http.server` then running the client
  command (exit 0).

## 15. Acceptance criteria

1. `run_code` enabled generates DOCX, XLSX, PPTX and PDF via the skill scripts, and
   the files appear as artifacts with a working preview.
2. Bundled skills listed and read by the agent; the user folder adds
   skills without a rebuild.
3. The artifacts panel renders PDF (pages), DOCX (HTML), XLSX (grid),
   PPTX (slides) and images — no generic card for these types.
4. Disabling `codeExecutionEnabled` removes `run_code` from the prompt and the tools.
5. `cargo test --lib`, `pnpm test`, `pnpm typecheck`, `pnpm build` green.
6. Documentation updated (this file, ARCHITECTURE, README).
7. Skill management opens **in place of the chat** (`SkillsView` view, not a modal):
   lists all skills, enables/disables (the agent stops seeing them on the next
   turn) and deletes only the user's; “Back to chat”/“New chat”/opening a
   conversation return to the chat; the sidebar item disappears when
   `skillsPanelEnabled = false` and the switch exists in Settings → Tools.
8. The catalog automatically includes skills installed in the standard
   repositories (`~/.agents/skills`, `~/.codex/skills`, `~/.claude/skills`,
   `~/.config/opencode/skills`/XDG) without copying to or writing in them; the UI shows the
   source and allows disabling, but not deleting those skills.
9. **v1.5 — images**: the panel opens PNG/JPEG/GIF/WebP/AVIF/BMP/ICO with zoom,
   pan and checkerboard background; TIFF is converted to PNG in the backend and displayed; HEIC or
   an unreadable format falls back to the card with “Open/Save as…” (no broken screen).
10. **v1.5 — varied files**: audio and video play in a native player (or
    a card with the reason when > 24 MiB/unsupported format), ZIP shows the
    entry listing with a summary, Markdown is rendered (Document/Code) and
    JSON opens as a collapsible tree (with code mode); CSV/TSV tabulate with
    detected delimiter; unknown binaries show format + hexdump.
11. **v1.5 — code**: code artifacts use Prism syntax highlighting for
    30+ languages (including those the renderer did not cover: bash, java, ruby,
    php, c#, toml, ini, dockerfile, makefile, diff, powershell…), with line numbers,
    line count and line-wrap toggle; language
    inferred from the extension/name when the old artifact has no `language`.
12. `pnpm test`/`pnpm build`/`cargo test --lib` green with the new preview tests
    (image/audio/video/ZIP/hexdump/markdown/JSON/code/CSV) and without
    gigantic payloads in IPC (caps documented in §9.2).
13. **v1.7 — artifact library**: in a new turn the agent lists and
    searches **all user artifacts (any conversation)** with
    `list_artifacts` (name, conversation title and content; most recent
    first) and brings the content of any of them into context with
    `read_artifact` (including from another conversation, without per-conversation validation),
    including text extracted from PDF/DOCX/XLSX/PPTX, with pagination that is not
    cut by the 24k-char limit; the result informs the source
    conversation; the timeline shows “Found N artifacts”/“Read artifact …”;
    prompt, definitions and tests (`cargo test --lib`, `pnpm test`, `pnpm build`)
    reflect the delivery.
14. **v1.8 — Library page**: the Library item appears **above**
    Skills in the sidebar and opens a page (in place of the chat) with **all** the user's
    artifacts, search, category/favorites filters, sorting,
    grid/list and empty states; the user **uploads files** through the native
    picker (and drag & drop), sees image thumbnails, opens the preview by type,
    **favorites, renames, saves as, opens and deletes**; the uploaded files
    (`conversation_id NULL`) appear for the agent in `list_artifacts`
    (`conversationTitle: null`) and are read by `read_artifact`; an old
    database migrates without losing artifacts; `cargo test --lib`, `pnpm typecheck`,
    `pnpm test` and `pnpm build` green.

15. **v1.9 — code harness (Code layout)**: the Code mode gained a real agent.
    Sessions point to `workspaces` (user folder, git optional) and run the
    `code` profile of the loop (`harness/code/**`): its own prompt with environment,
    policy, tool guidance and project context (AGENTS.md/CLAUDE.md, tree,
    profile, git); read/edit tools (`read_file`, `list_dir`,
    `search_files`, `search_text`, `read_tool_output`, `write_file`, `edit_file`),
    shell (`run_command` + `job_*` jobs), read-only git, `todo_write`,
    `submit_plan` (blocking review) and path confinement with read-before-
    write (CAS by hash); permission policy (`read_only`/`edit`/
    `autonomous` + Plan) with interactive approval in non-autonomous modes, plan
    review without a deadline and persisted rules; per-turn file journal
    (`checkpoints/objects/<sha256>`) with file/turn revert;
    context meter and compaction (summary in 8 sections);
    real Files/Changes panel (tree, diff, stage/unstage, commit with AI
    suggestion) and composer with `@` file lookup and `/` command search. None of this runs in an OS
    sandbox: the barrier is workspace + policy + approval + audit
    (`docs/goals/code-harness/`). Evidence in
    `docs/goals/code-harness/EVIDENCE.md`; `cargo test --lib`, `pnpm typecheck`,
    `pnpm test` and `pnpm build` green.

## 16. Code harness — file, tool and permission contract (v1.9)

> Full design: `docs/goals/code-harness/{HARNESS,TOOLS,WORKBENCH}.md`. This section
> summarizes what is stable for whoever maintains the harness.

### 16.1 Workspace

- `workspaces(id, name, path UNIQUE, …trusted)`; the folder belongs to the user (nothing is copied).
- `conversations.workspace_id` (null = no workspace), `agent_kind` (`zylara`),
  `permission_mode` (`read_only` | `review` | `edit` | `autonomous`), plus
  `parent_conversation_id`/`subagent_task_call_id`/`subagent_type` for retained
  subagent transcripts (hidden from the sidebar and deleted in cascade). New Code sessions start with
  `Settings.codeDefaultPermissionMode` (default `autonomous`, configurable in Settings →
  Tools → Code sessions); a Chat session shared with Code adopts this default
  when it enters the layout.
- Confinement: `workspace/safe_path.rs` resolves every path against the root, rejects `..`,
  symlink/junction pointing outside, device paths and drive-relative paths; reading outside the
  workspace requires approval outside Autonomous (in Autonomous it runs directly); writing outside is
  denied in Read mode.
- First open asks "Trust this folder?" (an untrusted workspace does not receive writes).

### 16.2 Code profile tools (23)

| Tool | Role | Policy |
| --- | --- | --- |
| `read_file` | read with offset/limit, detected encoding, binary refused, observation (CAS) | free read (secret → approval) |
| `read_image` | (not exposed in v1; workspace images via `read_file`) | — |
| `list_dir` | tree with `ignore` (`.gitignore`), depth and cap 400 | free read |
| `search_files` | glob (`globset`) over paths | free read |
| `search_text` | regex/context via `ignore` + `regex`, cap 200 | free read |
| `read_tool_output` | spill page of long output (≤20k/characters) | free read |
| `write_file` | create/replace with atomic write and preserved EOL/BOM | MutateWorkspace (Ask in Read/Plan) |
| `edit_file` | single literal substitution (`replace_all`) | MutateWorkspace |
| `run_command` | platform shell, sanitized env, timeout 120 s–10 min, streaming, background/promotion | ExecuteCommand (Ask in Edit; destructive Ask outside Autonomous) |
| `job_list`/`job_output`/`job_kill` | background jobs (256 KB ring, cursor, limit 8/session) | free read; kill = Shell |
| `git_status`/`git_diff`/`git_log` | read-only git CLI (porcelain v2) | free read |
| `todo_write` | session task list (projection in `code_events`) | Exclusive |
| `submit_plan` | Plan mode plan with blocking, deadline-free review | Ask |
| `ask_user` | questions with options (single/multi + free text); the timeline card answers via `respond_question` (timeout/cancellation = skipped) | Ask |
| `run_checks` | runs the project's detected verification (test/lint/build) through the shell pipeline | ExecuteCommand |
| `task` | subagent (explore/review/general read-only, autonomous worker; depth 1; child transcript retained/hidden with cascade; one read-only chat tab per subagent, with deduplication; live events; optional model/effort; up to 32 simultaneous delegations and 128 per turn; children without a step or time cap; no MCP/shell for readers; single prompt and parent session id) | Read |
| `web_search` / `fetch_url` | reused from Chat (documentation/errors) | Network (free) |
| `list_skills` / `read_skill` | reused from Chat (installed skills) | Read (free) |
| `mcp_manage` | agent MCP server management: `list`/`test` return redacted status/tools; `configure` opens the user `McpSetupCard` (`mcp_setup_requested` → `respond_mcp_setup`; env values are typed only in masked fields and never reach the model/history/events) and saves/tests via `McpManager::save_server`; `remove` always requires explicit approval. Available in Chat, Code and Agents (subject to the agent `tools` allowlist), excluded from subagents | Write; configure requires card submission even in Autonomous |
| `mcp__servidor__tool` | dynamic tools from MCP servers configured in Settings → MCP (`<app-data>/mcp.json`, stdio JSON-RPC with protocol negotiation 2025-06-18 → 2025-03-26 → 2024-11-05, Windows `.exe/.cmd/.bat/.com` shim resolution and OAuth-aware initialize wait 60s→180s), discovered by `tools/list` with pagination; status exposes the negotiated `protocolVersion`; available in Chat, Code and Agents, unavailable in subagents; execution only accepts discovered tools of enabled servers and standard approval scopes | Ask outside Autonomous (Chat always asks unless a persisted rule allows) |

Approval: `policy::decide` → `ApprovalRegistry` (`approval_requested` event,
`respond_approval` command, 10 min timeout, fail closed). In Autonomous mode there is no
approval card (except `mcp_manage` configure, which always requires the user setup card, and
`mcp_manage` remove, which always requires explicit confirmation); plan review does not expire. "Always allow" creates `approval_rules` with
session/workspace/global scope and exact/prefix/glob matcher (denial wins). Every decision is audited
in `code_events`.

### 16.3 Changes, checkpoints and git

- Before the first mutation of each path in the turn, the previous content goes to the object store
  by sha256; at the end of the turn the final state is captured and the diff (`similar`) calculated.
- `get_workspace_changes` combines the session journal + git working tree; `get_file_diff` uses
  git (or the journal when applicable); `revert_file`/`revert_turn` restore from the object store and
  refuse when the file changed externally (`FS_STALE_VERSION`).
- A **new (untracked)** file appears in the Changes tab with an `A` badge and its own diff even without staging: `get_file_diff` builds the "new file" patch from the content (binary becomes `Binary files … differ`; no trailing newline gets the marker) — it never changes the index just to show the diff.`n- Git: `status --porcelain=v2 -z`, `diff --no-color --no-ext-diff`, `log`, `stage`,
  `unstage`, `discard` (`git restore`), `commit` (mandatory message, optional AI
  suggestion), `switch`, `stage_all`/`unstage_all` (batch actions from the panel) and
  `fetch`/`pull`/`push` (network, longer timeout, no terminal prompt; push creates the upstream
  in `origin` when missing). Commit/push are never model tools.

### 16.4 Context

- `context_stats` per turn (`chars/4` heuristic + overhead) persisted in `code_events`,
  visible in the header.
- Automatic compaction when passing ~75% of the window: summary via an auxiliary call
  (8-section template), persisted in `session_summaries` and applied as the first
  history message in subsequent turns; `compacted` is emitted to the UI.
- Outputs above 24k chars go to `spill/` with pagination via `read_tool_output`.

### 16.5 Security (honest limits)

- Process execution runs with the user's permissions (it is not an OS sandbox), with env
  without secrets, timeout, tree kill and audit; approvals and confinement reduce the
  damage, they do not eliminate it.
- Secret files (`.env`, `*.pem`, `*.key`, credentials) require explicit approval
  outside Autonomous mode.
- Repository/page content is untrusted data in the prompt; project instructions
  (`AGENTS.md`/`CLAUDE.md`) rank below the policy and the user's direct request.

### 16.6 File diff as a central tab

- Clicking a file in the **Changes** tab opens the diff as a **chat tab** (by default): the session tab bar gains the `Diff` tab (scrollable, closable, keyboard included), the center shows `CodeDiffView` (header with path, `+N −M`, copy patch, reload) and the shared chat remains mounted hidden (state preserved).
- Syntax highlighting: `DiffView` tokenizes each visible line with the shared Prism/theme (`src/lib/highlight`), preserving addition/removal backgrounds; cost guard at 4,000 lines and per-line `memo`.
- `Settings.diffOpenMode` (`tab` | `panel`, default `tab`) is normalized in the backend and configurable in **Settings → Editor → File diff**; `tab` opens the central tab, `panel` expands the diff inline below the clicked row in **Changes**, with limited height (70% of the viewport, up to 560 px) and its own scrolling; typography is the app default (it does not follow the size/family configured in Settings → Editor). Clicking the same row collapses the diff; the list remains visible and there is no back button.
- Volatile target in `uiStore.codeDiffTab` (not persisted); no backend event (uses `get_file_diff`/journal).

### 16.7 Commit history (central tab)

- The **workspace · branch bar** of the Changes tab (the top element) has the **History** button next to the name/branch (git repository only), which opens a central `Commits` tab (like the diff); the redundant "CHANGES" line was removed.
- List: `git_log` (up to 100 commits) with short SHA, subject, author and date.
- Commit: new `git_commit_detail` command → metadata (full SHA, author, email, date, subject, body) + files with status `A/M/D/R/C/T`, `+N −M`, binary and **full patch**; each file expands in `DiffView` (theme syntax highlighting) and “Expand/Collapse diffs” opens all. Revision validated as a hex hash (7–40) — never flags.
- The target lives in `uiStore.codeCommitsTab` (workspace/revision), so closing/reopening the tab preserves the selection in the session; closable and keyboard-navigable tab like the diff.`n- **Scrolling**: the commit detail is a single container with `overflow-y-auto` (header + files together), the message has `max-h-40` with its own scrolling and each expanded diff scrolls inside — a commit with a long message or many files never “locks” scrolling.

### 16.8 Project hooks and read allowlist

- **Hooks** (`<workspace>/.zylara/hooks.json`): `{ "postWrite": ["npm run lint --fix", { "command": "npx prettier --write {path}" }] }`
  runs up to 4 commands after each successful write/edit, in the workspace directory, with sanitized
  env and a 120 s timeout; a hook failure **does not** undo the edit — it becomes a warning in the tool
  return and an audit event `hook/ran`. `{path}`/`{file}` are replaced by the relative path.
- **Read allowlist**: in Edit mode, commands proven to be read-only (`git status/diff/log/
  show/branch/…`, `ls`, `cat`, `rg`, `find`, `--version`) run **without approval**; any
  composition metacharacter (`;`, `&&`, `|`, `>`, `$(`) disqualifies — destructive ones still
  ask for approval outside Autonomous (the policy checks this first).
