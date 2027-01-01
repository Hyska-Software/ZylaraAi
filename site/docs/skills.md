---
title: Skills
description: Instructions and scripts that teach the agent how to build each format, plus how to add your own.
---

A skill is a folder with a `SKILL.md` file: frontmatter with a name and a description, then
instructions the agent reads when it needs them. Skills can include helper scripts, so the
agent does not have to improvise how to write a DOCX or a PDF.

Skills are loaded on demand. The agent sees a short catalog in its prompt and reads the full
skill only when a task matches.

## Bundled skills

| Pack | Skills | Teaches |
| --- | --- | --- |
| Documents | `office-docx`, `office-xlsx`, `office-pptx`, `pdf`, `imagens` | Word documents, Excel workbooks, PowerPoint decks, PDFs and raster/SVG images |
| Authoring | `skill-creator`, `skill-installer` | Creating, testing and installing skills (SKILL.md + references/scripts) |
| Engineering | `brainstorming`, `implementation-plan`, `test-driven-development`, `systematic-debugging`, `verification-before-completion`, `code-review`, `receiving-code-review`, `delegate-work`, `ship-changes`, `fix-ci`, `address-pr-comments` | Design before coding, plan mode, tests first, root-cause debugging, verification, review, delegation, commits/PRs, CI failures and review comments |
| Security | `security-review`, `threat-model`, `fix-security-finding`, `dependency-alert-triage`, `security-ownership-map` | Security review checklist, STRIDE threat models, fixing findings, dependency alerts and git ownership/bus-factor maps |
| Web & design | `frontend-design`, `frontend-app-builder`, `web-artifacts`, `webapp-testing`, `mcp-builder`, `data-visualization` | Visual direction, frontend apps, single-file HTML artifacts, Playwright testing, MCP servers and honest charts |
| Data | `data-analysis`, `business-analysis`, `jupyter-notebook` | Profiling/cleaning datasets, metric diagnostics and KPIs, notebooks |
| Writing | `doc-coauthoring`, `internal-comms` | Co-authoring docs/specs; status updates, incident reports, FAQs and announcements |
| Zylara-native | `genui-blocks`, `research`, `agent-automation`, `connectors`, `browser-automation` | Validated `ui` blocks, web research with citations, memory/routines/tasks, Composio + MCP connectors, browser/desktop control |
| Plugins | `plugin-authoring`, `plugin-manifest`, `plugin-ui`, `plugin-genui`, `plugin-agent`, `plugin-trusted`, `plugin-package` | The in-app plugin creator — see [Plugins](/docs/plugins) |

Bundled skills cannot be deleted, only disabled. Every bundled skill is listed in
the prompt for Chat, Code and Agents (subagents do not load skills).

## Your own skills

Put a folder in the app-data `skills/` directory:

```
<app-data>/skills/my-skill/
  SKILL.md
  scripts/helper.py      (optional)
```

`SKILL.md`:

```markdown
---
name: my-skill
description: One line the agent sees in the catalog, before it decides to open the skill.
---

# My skill

Explain the steps, the file format and any limits. Reference scripts by relative path.
```

Open the folder with **Settings → Tools → Skills → Open skills folder** or from the Skills
page. **Reload** the page after adding files by hand.

### Rules

| Rule | Value |
| --- | --- |
| Name | `[a-z0-9][a-z0-9-]{0,63}`, matching the folder |
| Description | Up to 1,024 characters; YAML block scalars (`>` / `|`) are supported |
| Body | Up to 512 KB |
| Scan depth | One level inside the skills folder; hidden folders are ignored |
| Prompt excerpt | About 200 characters of the description |

Skills are plain Markdown plus optional scripts. Helpers should use the standard library
only, so a user does not need to install packages to use them.

## Skills from other tools

Zylara reads the skill folders other agents use, **read-only**:

- `~/.agents/skills`
- `$CODEX_HOME/skills` or `~/.codex/skills`
- `$CLAUDE_CONFIG_DIR/skills` or `~/.claude/skills`
- `$XDG_CONFIG_HOME/opencode/skills`, `~/.config/opencode/skills` or
  `%APPDATA%\opencode\skills`

They are never modified or deleted by Zylara. When two skills share a name, precedence is
**Zylara → agents → Codex → Claude → OpenCode → bundled**.

## Managing skills

The **Skills** page (sidebar, below **New chat**) groups skills by source: **From Zylara**,
**Agents**, **Codex**, **Claude**, **OpenCode** and **Bundled**.

| Action | Notes |
| --- | --- |
| Enable / disable | A disabled skill is not listed to the agent and its scripts are not used |
| Preview | **Document** and **Code** views, plus **Version history** when available |
| Delete | Only for skills you created; bundled and external skills show **Read-only** |

**Settings → Tools → Skills** has the counts, the **Skills panel in the sidebar** switch,
**Manage skills** and **Open skills folder**.

## When the agent uses a skill

The prompt lists the catalog in Chat, Code and Agents (subagents do not load skills) and
explains when and how to use it:

- **When**: if the request matches a skill's description (file type, workflow, tool or
  symptom), the agent reads that skill before acting. It picks the most specific match and
  skips skills for simple answers or when nothing matches.
- **How**: it calls `read_skill(name)` once, gets the instructions, `baseDir` and file paths,
  follows the instructions (the user's request and the system instructions still take
  precedence), opens `references/` only when needed and runs the helpers with
  [code execution](/docs/code-execution) in Chat or `run_command` in Code/Agents.
- `list_skills` returns the same catalog again when the agent needs a fresh read.

The thinking block shows the read and the run, so you can see which skill produced a file.

## Writing a good skill

1. Write the `description` as a trigger ("Use when …") with concrete symptoms and keywords, ≤ 200
   characters — it is clipped to 200 in the prompt catalog.
2. Keep one job per skill; state the goal and the output format precisely.
3. Prefer steps and examples over theory; name the exact tools and arguments.
4. Move long tables and checklists to `references/` and say when to read them; use standard-library
   scripts for deterministic helpers.
5. Test it: `list_skills`/`read_skill` must show the skill, and the test prompts should trigger it
   (including a near-miss that should not). In Agents, `skill_save` writes instruction-only user
   skills; scripts/references are copied into the skills folder.

Next: [Customization](/docs/customization).
