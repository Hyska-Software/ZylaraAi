---
name: threat-model
description: Use when asked to threat-model a feature, service or repository: assets, trust boundaries, data flows, STRIDE threats, mitigations, residual risks and a Mermaid diagram.
---

# Threat model

Build a model of how the system actually works, where its trust boundaries are
and how an attacker could abuse it. Deliver a concise Markdown document.
Read `references/threat-model-template.md` for the section template.

## Workflow

1. **Scope**: which feature/service/repo, which deployment and which actors
   (user, admin, other tenant, plugin, external service). State what is out of
   scope.
2. **Gather evidence**: read the code and docs (`read_file`, `search_text`,
   `list_dir`), entry points, config and data stores. Cite real paths and
   symbols; do not invent architecture. Ask the user only when the deployment or
   data sensitivity is unknowable.
3. **Assets**: what must be protected (accounts, tokens, user data, payments,
   local files, credentials, availability, model prompts/tools).
4. **Trust boundaries and data flows**: draw a Mermaid diagram
   (`flowchart` or `sequence`) with components, external actors, data stores and
   boundary crossings; note the transport and authentication on each edge.
5. **Attacker capabilities**: what each actor controls (inputs, files, network,
   another account, a malicious plugin/skill/attachment) and what they want.
6. **Threats (STRIDE per element/boundary)**: Spoofing, Tampering, Repudiation,
   Information disclosure, Denial of service, Elevation of privilege. Write
   each as: actor → component → abuse → impact. Keep only plausible threats.
7. **Existing controls**: authentication, authorization, validation, sandboxing,
   limits, isolation, audit logs — cite where they are implemented.
8. **Mitigations and residual risks**: concrete mitigations (what to change,
   where) and a severity for each threat that has no sufficient control.
   Mark assumptions or hypotheses separately from confirmed facts.
9. **Save the document**: in Chat `create_file("threat-model-<scope>.md", …)`;
   in Code write the path the user asks for (for example
   `docs/security/threat-model.md`) and mention it. Use plain Markdown with
   GitHub-compatible Mermaid.

## Quality bar

- The model matches the real code: every component/boundary names a file, route
  or configuration that exists.
- A reader can see which threats are already mitigated, which remain and what
  to do next.
- No exploit steps, payloads or attack automation — this is a design document.
- Update an existing threat model instead of duplicating it when one exists
  (`search_text` for `threat model`/`threat-model` first).
