# Composio apps — evidências

Data: 2026-12-03 (F5 — keychain, redação de eventos, taxonomia de erro e GA).

## Verificação final

```text
cd src-tauri && cargo check
EXIT=0

cd src-tauri && cargo test --lib
test result: ok. 1873 passed; 0 failed; 23 ignored; 0 measured; 0 filtered out; finished in 61.86s
EXIT=0

pnpm typecheck
> tsc --noEmit
EXIT=0

pnpm test
Test Files  286 passed (286)
Tests       3983 passed (3983)
Duration    482.78s
EXIT=0

pnpm build
✓ built in 19.77s
EXIT=0

node scripts/check-i18n.mjs      -> i18n catalogs are in parity.
node scripts/check-ui-copy.mjs   -> no hardcoded UI copy found.
node scripts/check-rust-copy.mjs -> no unlocalized Rust UI copy found.
EXIT=0
```

`data/catalog.json` é regenerado por `pnpm build` e foi revertido após a
verificação; nenhuma mudança de catálogo faz parte desta entrega.

## Cobertura adicionada na F5

- `config::tests::composio_keychain_fallback_reports_source_and_warning` —
  backend indisponível cai para `secrets.json`, mantém a leitura da chave e
  reporta origem `file` + aviso.
- `keychain` — módulo com `get/set/delete`, `availability()` e override de teste
  via `ZYLARA_COMPOSIO_KEYCHAIN=off`; `keyring 4.2` adicionado ao lockfile
  (15 crates, MSRV 1.88 ≤ 1.89 do projeto).
- `commands::turn::tests::composio_event_payloads_are_redacted_but_other_tools_are_untouched`
  — `ToolCallArgs`/`ToolCallFinished` de Composio não vazam tokens em
  `turn_events`; tools comuns permanecem intactas.
- `composio::model::tests::classifies_stable_composio_error_codes` —
  401/429/expirado/input-required/5xx/400 mapeados para códigos estáveis.
- `composio::client::tests::rate_limited_get_retries_but_execute_does_not` —
  GET com 429 repete uma vez; POST não repete.
- `composio::mod::tests::per_turn_call_limit_resets_with_a_new_turn_id` —
  limite de 20 chamadas por turno; turno seguinte reinicia.
- `src/components/settings/AppsTab.test.tsx` — badge de origem da chave e
  aviso de fallback exibidos a partir de `ComposioStatus`.

## Evidência de contrato

- `ComposioStatus` expõe `keySource` (`keychain|file|none`) e
  `keychainWarning`; a chave continua redatada em `Debug` e nunca retorna ao
  renderer em claro.
- Argumentos/resultados de Composio são redatados apenas no espelho de eventos;
  `messages.tool_calls` e o replay ao modelo preservam
  `inputResponses`/`requestState`.
- Códigos estáveis: `COMPOSIO_AUTH_REQUIRED`, `COMPOSIO_RATE_LIMITED`,
  `COMPOSIO_CONNECTION_EXPIRED`, `COMPOSIO_INPUT_REQUIRED`, `COMPOSIO_NETWORK`,
  `COMPOSIO_TIMEOUT`, `COMPOSIO_TRANSIENT`; `Retry-After` é respeitado (teto
  5 s) somente em GETs idempotentes.
- Limites ativos: 50 chamadas por janela de 5 min por conversa e 20 chamadas
  por turno, ambos em memória e reiniciados com o app.
