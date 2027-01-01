# Bundled Zylara skills

Each subfolder is a skill: a `SKILL.md` with frontmatter (`name`, `description`)
and instructions for the agent. Folders may contain `references/` (docs loaded
only when needed), `scripts/` (ready-made helpers) and `assets/` (templates).

- Contract and catalog: `docs/FILES.md` §7.
- Skills are embedded in the binary at compile time (`include_dir!`) and
  materialized into `<app-data>/skills-bundled/` on first read.
- User skills live in `<app-data>/skills/` and take precedence over bundled
  ones with the same name; external repositories (Codex/Claude/OpenCode/Agent
  Skills) are read-only and also win over bundled skills by name.
- `SKILL.md` rules (checked by the `tools::skills` tests):
  - `name` matches the folder, `[a-z0-9][a-z0-9-]{0,63}`;
  - `description` is a single line, at most 200 characters, written as a
    trigger ("Use when …") — the prompt catalog clips longer descriptions and
    the body is what teaches the workflow;
  - keep the body focused (under ~500 lines) and point to `references/<file>.md`
    for long material; say when each reference should be read;
  - content is written in English (instructions for the agent); helper
    scripts use only the Python standard library (no `pip install`), accept
    explicit CLI flags (`--spec <file.json> --out <file>` when a spec fits) and
    print `OK <path>` / `ERROR: …`.
