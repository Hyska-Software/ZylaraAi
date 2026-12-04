# Composio apps — evidências

Data: 2026-12-03 (F5 — keychain, redação de eventos, taxonomia de erro e GA;
página de catálogo de apps adicionada em seguida).

## Verificação final

```text
cd src-tauri && cargo check
EXIT=0

cd src-tauri && cargo test --lib
test result: ok. 1874 passed; 0 failed; 23 ignored; 0 measured; 0 filtered out; finished in 48.82s
EXIT=0

pnpm typecheck
> tsc --noEmit
EXIT=0

pnpm test
Test Files  287 passed (287)
Tests       3992 passed (3992)
Duration    320.52s
EXIT=0

pnpm build
✓ built in 9.64s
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

## Página de catálogo de apps (pós-GA)

- `AppsView` passou a ser uma host page nativa nos três layouts: botão na
  sidebar do Chat (`host:apps-chat`) e no CompactRail de Code/Agents
  (`host:apps-code`, `host:apps-agent`), com ordem persistida em `RAIL_ITEM_IDS`.
- A página separa **Conectado** e **Mais apps**, com busca por nome/slug/
  descrição, contagem dinâmica (`52 apps` no cenário de teste) e botão de
  conexão por app; reconexão e remoção ficam no menu `...` com confirmação.
- Metadados vêm de `meta.description`, `meta.logo`, `meta.categories` e
  `meta.tools_count` de `GET /api/v3.1/toolkits` (`limit=1000`). Logo https é
  exibido em `<img>` validado; falha cai para iniciais.
- Testes novos: `composio::client::tests::list_toolkits_extracts_catalog_metadata`,
  `src/lib/plugins/ui/__tests__/nav.test.ts` (3 layouts), `CompactRail.test.tsx`,
  `Sidebar.test.tsx`, `WorkspaceCenter.test.tsx` e `AppsView.test.tsx` (5 casos).

## Ajuste pós-GA — acesso autônomo e apps conectados

- Aprovação compartilhada: `policy::approval::standard_options()` e
  `rule_decision_for_tool()` substituem as funções locais de `tools/code/exec.rs`;
  o Chat agora honra regras persistentes (negar vence), o modo Autônomo com canal
  interativo e falha fechada em turnos sem canal. Regras "sempre permitir" de
  `composio__*` passam a gravar o nome da ferramenta em vez do texto do card.
- Descoberta: `composio__connections` sem `toolkits` lista `connectedAccounts`
  via `GET /connected_accounts` (sem criar link), filtrados pela allowlist;
  `composio__search` descarta toolkits/slugs não permitidos antes do replay.
- Correção de slug: `GOOGLE_SHEETS_*` casa com `googlesheets` por prefixo
  normalizado; pré-voo aceita uma segunda conta ativa fixada.
- Catálogo/prompt: `tools::composio::composio_ready()` esconde as ferramentas e
  a seção "Apps conectados" quando não há chave; `PROMPT_VERSION` do Chat = 11.
- Testes novos em `tools/composio.rs` (regras de Chat, listagem de contas,
  filtro de busca, slug multi-palavra), `commands/code.rs` (regra derivada) e
  `composio/mod.rs` (conta fixada não-first).

