# Threat model template

```markdown
# Threat model — <scope>

- **Status:** draft | reviewed
- **Scope:** <feature/service/repo, deployment>
- **Out of scope:** <…>
- **Evidence:** <files/docs read>

## 1. System overview

<Short description of what the system does and who uses it.>

```mermaid
flowchart LR
  User([User]) -->|HTTPS| UI[Web UI]
  UI -->|IPC| Core[Core service]
  Core -->|SQL| DB[(Database)]
  Core -->|HTTPS| Ext[External API]
```

## 2. Assets

| Asset | Why it matters | Where it lives |
| --- | --- | --- |
| Session token | Account takeover | `src/auth/session.ts` |

## 3. Trust boundaries

| Boundary | What crosses it | Controls in place |
| --- | --- | --- |
| User → UI | Untrusted input | schema validation |

## 4. Actors and capabilities

| Actor | Controls | Wants |
| --- | --- | --- |
| Anonymous user | any request | data access |

## 5. Threats (STRIDE)

| # | Category | Actor → component | Threat | Impact | Existing control | Severity | Mitigation |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T1 | Tampering | User → API | mass assignment | privilege escalation | none | High | allowlist fields in `updateUser` |

## 6. Assumptions and open questions

- Assumption: <…> (verify with the user if it changes the model).

## 7. Residual risks and next steps

- <Highest remaining risk and the recommended change.>
```

## Guidance

- Use one STRIDE row per plausible threat; do not pad with generic items.
- Boundaries worth naming: untrusted input → parser/service, service →
  database, local app → model provider, plugin/skill/MCP → host, user → file
  system, tenant A → tenant B data.
- Severity considers impact × likelihood given the controls already present.
- Separate **confirmed findings** (verified in code) from **hypotheses**.
- Mitigations reference the place to change or the control to add; no exploit
  payloads.
- Keep the document focused (a few pages); link to code paths instead of copying
  code.
