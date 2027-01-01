# Security checklist reference

Use only the sections relevant to the code under review.

## Authentication and authorization

- Every sensitive action checks identity *and* permission (default deny).
- Object ownership checks on reads and writes (IDOR): the id comes from the
  request and must belong to the caller/tenant.
- Role checks are not bypassed by alternate routes (export, batch, admin, IPC,
  plugin tool, MCP tool, webhook).
- Session/token validation: signature, expiry, audience, revocation; no trust in
  client-controlled fields.
- Password/token storage uses a slow hash or a proper secret store; no custom
  crypto.

## Input validation and injection

- **SQL**: parameterized queries; no string-built SQL with user input (including
  ORDER BY/column names — use allowlists).
- **Shell/process**: argument arrays instead of a shell string; allowlist
  values that must reach the command; avoid `sh -c` with interpolation.
- **HTML/UI**: escape untrusted text; avoid `dangerouslySetInnerHTML`/innerHTML
  with user data; sanitize rendered Markdown/HTML.
- **Path/file**: resolve and verify the path stays inside the allowed root;
  reject `..`, absolute paths, drive letters, symlinks escaping the root,
  reserved Windows names. See the codebase's safe-path helper when one exists.
- **Templates/regex/eval**: no dynamic code execution from input; escape
  template input; avoid user-controlled regex (ReDoS) or bound it.
- **Logs**: newlines and control characters in untrusted text can forge log
  entries — sanitize before logging.

## SSRF and external requests

- Validate URLs against an allowlist of schemes/hosts; block loopback, link-local
  and private address ranges unless explicitly intended; re-check redirects.
- Do not forward credentials to a host chosen by the user.
- Bound timeouts and response sizes.

## Secrets and sensitive data

- No hardcoded keys, tokens, passwords or private keys in source, tests,
  fixtures or logs.
- Secrets in env/config are never echoed in errors, responses, telemetry or
  tool output.
- Minimize PII in logs and caches; mask when logging.
- If a secret leaked: remove it, rotate it, and mention rotation in the report.

## Cryptography and randomness

- Use standard libraries for hashing/encryption/token generation; no custom
  algorithms; `secrets`/`crypto.randomBytes` for tokens, not `Math.random`.
- Constant-time comparison for secrets/MACs; proper key sizes; TLS verification
  stays enabled.

## Files, uploads and archives

- Uploads: validate size and type by content, store outside executable paths,
  sanitize names, never trust extensions.
- Archives: guard against path traversal and zip bombs (size and entry limits).
- Temp files: use secure creation; remove afterwards.

## Dependencies and supply chain

- New packages: check purpose, maintenance, install scripts and lockfile
  changes; prefer the standard library.
- Never run scripts or installers from untrusted repositories during review.
- Advisories: verify the affected version range and whether the vulnerable code
  path is actually used.

## Configuration and defaults

- Secure defaults: auth required, least privilege, no wildcard CORS with
  credentials, safe cookies (HttpOnly/Secure/SameSite), explicit CSRF strategy.
- Error responses do not reveal stack traces, SQL errors or paths to untrusted
  callers.
- Debug features and permissive permissions are off in production.
