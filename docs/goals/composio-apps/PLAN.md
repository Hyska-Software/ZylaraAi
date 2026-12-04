# Apps via Composio — planejamento completo

**Status:** proposta completa para revisão (sem código implementado neste documento).
**Data:** 2026-12-03.
**Objetivo:** dar ao agente do Zylara acesso aos apps do Composio nos três
layouts — **Chat, Code e Agentes** — com atenção especial aos agentes
multitarefa (rotinas, tarefas e canais, no espírito de Grok Bot/Open Bot,
não apenas programação), usando o modelo de menor custo: **chave de projeto
do próprio usuário (BYOK)** no plano Hobby.

**Contrato de versão:** REST **v3.1** (`https://backend.composio.dev/api/v3.1`)
é a API atual; v3 é legada e congelada. Não existe SDK Rust oficial: os SDKs
oficiais são Python 3.11–3.15 e TypeScript ESM (Node ≥ 22.22.3). A integração
nativa em Rust usa apenas o `reqwest` já compartilhado pelo app.

**Ownership:** este documento é Lead-owned. A implementação cruzará áreas de
Lead, harness-dev, storage-dev, ui-core, ui-code, ui-agent e ui-systems;
mudanças de contrato (`types.ts`, `api.ts`, `domain.rs`, `events.rs`) exigem
anuência do Lead antes de qualquer edição (AGENTS.md:27-45).

---

## 0. Resumo executivo

| Item | Decisão |
| --- | --- |
| O que é um "app Composio" | Um toolkit hospedado pelo Composio, descoberto e executado por meio de uma **sessão** escopada a um `user_id` estável. O app recebe resultados, nunca tokens. |
| Onde o código entra | Novo módulo `src-tauri/src/composio/**`; `AppState.composio`; `HarnessDeps.composio`; `ToolCtx.composio`; overlays nos catálogos de Chat e Code; uma capability nova em `AgentCapabilities`. O loop do harness, `TurnEvent` e SQLite de mensagens **não** são reescritos. |
| Como a ferramenta chega ao modelo | Cinco meta-tools nativos com nomes `composio__*`: search, get schemas, multi-execute, manage connections, wait for connections. Sandbox remoto (bash/workbench) desligado por padrão. Nunca enviar o catálogo inteiro ao prompt. |
| Como o usuário conecta | Connect Link hospedado do Composio (`POST .../session/$id/link`), aberto pelo `opener` existente e renderizado como card na timeline. Nenhum fluxo OAuth local novo. |
| Chave | **Project API key do usuário**, guardada em `secrets.json` sob namespace `composio`. Nunca embutir chave compartilhada no binário. |
| Identidade | UUID local estável no diretório de dados; uma sessão por conversa/tarefa, persistida e reutilizada entre turnos. |
| Layouts | Chat e Code pelo catálogo comum; Agentes pela mesma capability de persona, com defaults mais rígidos em execução não supervisionada. Sem novo layout. |
| MCP remoto | Fora do escopo inicial. O cliente MCP atual é **stdio-only** (`mcp/mod.rs:1-17`) e não tem transporte Streamable HTTP nem headers; fica como Fase 6 opcional. |
| Segurança | Tokens de apps ficam no Composio (AES-256, sem exportação). Chave local em texto puro hoje: keychain do SO é pré-requisito do GA. Resultados de tools são dados não confiáveis. |
| Custo | Usuário paga sua própria conta. Hobby: $0, 100 mil chamadas/mês (20 mil em apps gerenciados), teto rígido. Zylara: custo marginal zero. |

---

## 1. Estado atual — evidências do repositório

| Camada | Evidência | Consequência |
| --- | --- | --- |
| Definição de tool | `src-tauri/src/tools/registry.rs:40-64` (`ToolSpec`), `:262` (`CHAT_SPECS`), `:478-550` (acessores/`definitions_for`), `:571-636` (`ToolExec`). | Novas tools entram como specs + branch de execução; não precisa de protocolo novo. |
| Dois contextos | `src-tauri/src/tools/mod.rs:56-81` (`ToolRuntime`, Chat) e `src-tauri/src/tools/registry.rs:90-139` (`ToolCtx`, Code/agente), com `is_tool_enabled` `:148-152` e `request_approval` `:175-211`. | O mesmo adaptador precisa de dois frontends (Chat e Code); o gate de habilitação já existe. |
| Catálogo Chat | `tools::definitions` `tools/mod.rs:197-259`, dispatch `tools::execute` `:300+`, overlay de plugins `:246-256`. | Inserir overlay `composio` junto do de plugins. |
| Catálogo Code | `code_tool_definitions_with_mcp` `harness/mod.rs:1570-1598`, adições dinâmicas `:2688-2757`, catálogo final `:2863-2872`, `enabled_tools` `:3004-3009`, `code_agent_allowed_tools` `:5717-5817`, seção de prompt MCP `:1600-1621`. | Quatro pontos de catálogo + filtro por agente; a omissão de qualquer um gera tool invisível ou executável sem estar no catálogo. |
| Dispatch Code | `harness/code/tools.rs:55-185` (plugin/MCP/branches), `:266-317` (batch), timeouts `:33-47,167-184`. | Espelhar a branch `mcp__` com `composio__`. |
| Snapshot de prompt | `chat_prompt_snapshot` `harness/mod.rs:1331`; duplicata em `harness/compaction.rs:1236-1325`. | Configuração do Composio precisa entrar no hash, senão o cache reusa prompt sem as tools. |
| Harness/estado | `HarnessDeps` `harness/mod.rs:188-226` (campo `mcp`); `AppState` `state.rs:221-305`; construtores em `commands/turn.rs:106-130`, `commands/tasks.rs`, `commands/routines.rs:603-623`, `commands/channels.rs:332-351`. | Injetar `ComposioManager` em todos os construtores, inclusive background. |
| Identidade de agente | `harness/mod.rs:1962-2007` (`options.agent_id`); `domain.rs:807-934` (`TurnOptions` com `allowed_tools`/`allowed_mcp_servers`); `agents/mod.rs:1099-1141` (`AgentCapabilities`) e `:1047-1067` (`allows_*`). | Ponto natural para `capabilities.composio`. |
| Eventos | `events.rs:18-264` (`TurnEvent` com `ToolCall*`/`ToolProgress`); `commands/turn.rs:18-46` (`PersistingEmitter`). | Nenhum evento novo: reaproveitar os de tool. |
| Cancelamento/jobs | `state.rs:54-219` (`TurnRegistry`, `CancellationToken`); `jobs/mod.rs:204-384`; padrão `run_mcp` em `tools/code/exec.rs:459-591`. | Espera por conexão e chamadas longas precisam de `select!` + timeout + job. |
| MCP atual | `mcp/mod.rs:1-17,31-49` — stdio JSON-RPC 2.0, `MCP_PROTOCOL_VERSION = 2024-11-05`, `McpServerConfig` sem headers. | Não serve para `session.mcp.url` (Streamable HTTP + `x-api-key`). |
| Segredos | `config.rs:590-606` (`SecretsFile`), `:845-848` (`credentials_lock`), `:470-524` (`write_private`, 0600 no Unix); nenhum `keyring` em `Cargo.toml`. | Chave BYOK cabe em `SecretsFile`, mas GA exige keychain. |
| OAuth existente | `src-tauri/src/oauth/**` e `commands/oauth.rs:16-76`: PKCE/loopback específicos de Sign in with ChatGPT. | Não generalizar; Composio usa Connect Link hospedado. |
| Plugin path | `plugins/providers_support.rs:14-36,59-174` — providers apenas OpenAI-compatible com `auth: ApiKey`. | Descartar implementação como `.zplugin`. |
| UI | `Composer.tsx:909-951` (chips), `:1076-1119` (toolbar); `AgentEditorDialog.tsx:652-885` (`CapabilityList` em `:944-1010`); `SettingsDialog.tsx:113-250` + `settingsTabs.ts:10-84`; `AccountBadge` em `ProvidersTab.tsx:224-261`. | Reaproveitar todos; nenhum layout novo. |
| Composer de canal | `AgentChannelView.tsx:937-950` (`agent.channel.composer.actions`). | Precisa de entrada própria; `chat.composer.toolbar` só cobre chat/code. |
| i18n/design | `i18n/resources.ts:48-94`, `locales/{en,pt-BR,es}`; `docs/DESIGN.md:26-46,251-260`. | Textos nos três idiomas, tokens, `aria-label`/`aria-pressed`. |

---

## 2. Contrato Composio adotado (fontes oficiais)

### 2.1 REST v3.1

- `POST /api/v3.1/tool_router/session` — cria sessão; aceita `user_id`,
  `toolkits`, `tools`, `tags`, `manage_connections.callback_url`, `mcp`.
- `GET /api/v3.1/tool_router/session/$id/tools?limit=500&cursor=...` — catálogo
  paginado da sessão.
- `POST /api/v3.1/tool_router/session/$id/execute` —
  `{ "tool_slug": "...", "arguments": {...} }`.
- `POST /api/v3.1/tool_router/session/$id/execute_meta` —
  `{ "slug": "COMPOSIO_SEARCH_TOOLS", "arguments": {...} }`.
- `POST /api/v3.1/tool_router/session/$id/link` — `{ "toolkit": "gmail" }`
  devolve `redirect_url` (Connect Link).
- `GET /api/v3.1/toolkits`, `GET /api/v3.1/tools?toolkit_slug=...`,
  `GET /api/v3.1/tools/{slug}` — descoberta fora da sessão.
- Resultado de execução é envelope: `data`, `error`, `logId`, `resultType`.
  Sucesso é `resultType == "completed"`; **não** usar presença de `error`.
- Pedido de input/aprovação vem como `inputRequests` + `requestState`; a
  chamada **não foi executada** e deve ser repetida com `inputResponses` e o
  mesmo `requestState`.

### 2.2 Meta-tools da sessão

`COMPOSIO_SEARCH_TOOLS`, `COMPOSIO_GET_TOOL_SCHEMAS`,
`COMPOSIO_MULTI_EXECUTE_TOOL` (até 50 tools por chamada),
`COMPOSIO_MANAGE_CONNECTIONS`, `COMPOSIO_WAIT_FOR_CONNECTIONS`,
`COMPOSIO_REMOTE_WORKBENCH` e `COMPOSIO_REMOTE_BASH_TOOL`.

V1 expõe os cinco primeiros. Os dois de sandbox ficam **desligados** no
catálogo e só podem ser ativados por configuração explícita do usuário.

### 2.3 Autenticação e conexões

- Autenticação é sempre por `user_id`. Usar UUID local imutável, nunca e-mail
  nem `default`.
- Composio-managed auth é o padrão: não é preciso criar auth configs nem
  guardar tokens de Gmail/GitHub/Slack no Zylara.
- Credenciais são criptografadas em repouso pelo Composio e **não podem ser
  exportadas**. Uma conta conectada pode existir em múltiplas cópias por
  toolkit (pessoal/trabalho).
- Ciclo de vida: token expirado → conexão `EXPIRED` → reconectar. Webhook
  `composio.connected_account.expired` não é útil num app local-first sem
  endpoint público; tratar `EXPIRED` no pré-flight de cada sessão.
- Callback opcional: `manage_connections.callback_url` aponta para
  `zylara://` apenas se houver deep link seguro; na v1, usar o link padrão.

### 2.4 Filtros e política do lado do Composio

- `toolkits.enable/disable`, `tools.<toolkit>.enable/disable`.
- `tags.disable` e `tags.requireApproval` com `readOnlyHint`, `createHint`,
  `updateHint`, `destructiveHint`.
- `SESSION_PRESET_DIRECT_TOOLS` / `SessionPreset.DIRECT_TOOLS`: uma URL ou
  catálogo fixo sem meta-tools — opção para agentes determinísticos.
- Esses filtros são **defesa em profundidade**, não substituem a policy do
  Zylara: os dois lados devem negar.

### 2.5 MCP (adiado)

`session.mcp.url` + `session.mcp.headers` (`x-api-key` para project key;
`x-user-api-key` + `x-org-id` + `x-project-id` para consumer). Transporte
Streamable HTTP. Vantagem: portabilidade. Desvantagem: `beforeExecute`/
`afterExecute` e ferramentas locais não funcionam pelo endpoint. Alternativa
consumer: `https://connect.composio.dev/mcp`.

### 2.6 Preços (validados em 2026-12-03)

| Plano | Preço | Incluído | Excedente/limites |
| --- | --- | --- | --- |
| Platform Hobby | $0 | 100k chamadas/mês, 20k em apps gerenciados, 50k eventos, 3 membros | teto rígido, uso pausa |
| Platform Pro | $29/mês | 100k chamadas + $29 em crédito, membros ilimitados | $0,0003/chamada, $0,10/conta gerenciada |
| Platform Enterprise | sob consulta | BYOC, self-hosted, CMK, ZDR, SSO/SCIM | Firewall e SLA |
| For You Free | $0 | 10k chamadas/mês, 2000+ apps, 3 membros | 5 conexões compartilhadas, 3 MCP servers |
| For You Standard | $18/lugar | 10k chamadas + $18 crédito por lugar | em breve, MCP ilimitado |
| For You Enterprise | sob consulta | BYOC, conectores internos, SIEM | contrato customizado |

100k são **chamadas de ferramenta**; tokens do modelo são cobrados pelo
provedor de IA à parte. BYOC/self-hosted é oferta Enterprise via vendas,
não é distribuição open-source.

---

## 3. Decisões de design

**D1 — Cliente REST nativo, sem SDK e sem sidecar.**
Nenhum processo Node/Python é instalado pelo app. `reqwest` compartilhado
(`http.rs:5-14`) + `serde_json`; modelos internos em `composio/model.rs`.

**D2 — BYOK obrigatório.** Project API key do usuário. A user API key só
entraria em modo consumer com `x-org-id`/`x-project-id`, e é mais ampla:
preferir project key. Nunca chave embutida no binário — vazaria e faria todos
os usuários dividerem a mesma cota.

**D3 — Identidade e sessão.** `composio.user_id` = UUID local persistido em
`<app-data>/composio.json` (ao lado de `secrets.json`); `composio_sessions`
no SQLite guarda `(conversation_id, session_id, user_id, updated_at)`. Uma
sessão por conversa/tarefa, reutilizada entre turnos; recriar só em nova
tarefa ou quando o usuário pedir "nova sessão".

**D4 — Superfície mínima ao modelo.** Cinco meta-tools com prefixo
`composio__`. Nomes passam por `sanitize_name` análoga à de `mcp/mod.rs:103`
para evitar colisão com `mcp__`/`plugin__`. Cache de schemas por sessão em
memória, com chave `(session_id, toolkit)`.

**D5 — Aprovação integrada.** `ToolCtx::request_approval` decide; hints do
Composio são traduzidos para a mesma taxonomia de `policy::decide`. Se o
Composio devolver `inputRequests`, o turno entra no fluxo de aprovação
existente e reenvia `inputResponses` + `requestState`. Sem elicitation, o
comportamento é "negar" (equivalente a `noElicitationSupportFallback: deny`).

**D6 — Resultado como dado não confiável.** Resposta de tool é passada ao
modelo como dados; nunca como instrução. Nenhum argumento ou resultado é
escrito em log sem redação de segredos.

**D7 — UI aditiva.** Aba em Configurações, chip no composer, lista no editor
de agente e card de conexão na timeline. Nenhum slot novo no contrato de
plugin; nenhum layout novo.

**D8 — Agentes com defaults mais rígidos.** Capability `composio` por
persona; em rotinas/tarefas/canais: apenas ferramentas pré-conectadas e
`readOnlyHint` por padrão, sem `WAIT_FOR_CONNECTIONS`, sem sandbox remoto.

**D9 — MCP remoto fora do v1.** Implementar transporte Streamable HTTP e
headers só na Fase 6, depois que o cliente MCP suportar HTTP.

**D10 — Não usar plugin path.** `contributes.providers` só cobre OpenAI
compatível com API key; não expressa OAuth hospedado.

**D11 — Keychain como gate de GA.** Se não for possível adicionar keychain do
SO na Fase 5, o release fica marcado como "chave em arquivo protegido por
permissões" e o usuário é avisado na UI.

**D12 — Sem proxy central.** O app não hospeda chave de projeto compartilhada
nem repassa chamadas dos usuários; cada usuário chama o Composio diretamente.

---

## 4. Arquitetura e fluxo de dados

```text
Settings (project key do usuário)
  -> SecretsFile "composio:api_key" (redação no Debug)
  -> ComposioManager (AppState)
       - client()          reqwest + x-api-key
       - sessions          create/load/persist/delete
       - connections       link/status/select/disconnect
       - catalog           search/schemas/cache
       - execute           POST .../execute + inputRequests
  -> ToolRuntime (Chat) / ToolCtx (Code e agente)
  -> policy::decide + request_approval
  -> TurnEvent::ToolCall* / ToolProgress
  -> Timeline (card de conexão) + AgentEditorDialog + Aba Apps
```

Namespaces de tool: `composio__search`, `composio__schemas`,
`composio__execute`, `composio__connections`, `composio__wait`. Tools de app
descobertas não viram `ToolDefinition` permanente — o modelo recebe slugs via
`composio__search` e executa por `composio__execute`; isso evita inflar o
prompt com milhares de schemas.

---

## 5. Fases

### F0 — Contratos e aprovação (Lead)

- [ ] Aprovar D1–D12 e este documento.
- [ ] Definir DTOs: `ComposioSettings`, `ComposioStatus`,
      `ComposioConnectionSummary`, `ComposioToolSearchResult`,
      `ComposioExecuteResult`, `ComposioInputRequest`.
- [ ] Definir nomes de comandos Tauri e chaves de i18n nos três idiomas.
- [ ] Registrar a decisão em `docs/ARCHITECTURE.md` (tabela de decisões).

**Critério de saída:** contratos aceitos pelo Lead; nenhum arquivo de código
alterado nesta fase. **Dono:** Lead.

### F1 — Fundação Rust (cliente, chave, DB, comandos) — concluído

- [x] Criar `src-tauri/src/composio/{mod,model,transport,client,sessions,connections}.rs`
      e declarar o módulo em `src-tauri/src/lib.rs`.
- [x] `ComposioManager` em `src-tauri/src/state.rs`, ao lado de `mcp`/`plugins`.
      Não há `close_all`: o transporte usa o `reqwest::Client` compartilhado,
      sem processo ou socket próprio.
- [x] `SecretsFile.composio` + `set_composio_key_at`/`composio_key_at`/
      `composio_user_id_at` em `config.rs`, usando `credentials_lock()`,
      `write_private` e redação em `Debug`.
- [x] Tabelas aditivas `composio_sessions` + `composio_connections_cache` em
      `db.rs` (via `SCHEMA`, sem migration destrutiva).
- [x] Comandos: `composio_status`, `composio_set_key` (`null` remove a chave),
      `composio_sessions_reset`, `composio_connections`, `composio_link`,
      `composio_toolkits`. `composio_disconnect` ficou para F3 (endpoint
      `DELETE /connected_accounts/{id}` ainda não validado).
- [x] Cliente HTTP com `x-api-key`, timeout de leitura 60 s, retry só em GET
      429/5xx e erro mapeado para `Result<T, String>` sem expor a chave.
- [x] Testes Rust com transporte fake + um teste de fio com `TcpListener` local:
      sessão reutilizada, reset após troca de chave, conexões sem `state.val`,
      link validado, `resultType`/`inputRequests`, erro 401, chave mascarada.

**Critério de saída:** `cargo check`, `cargo test --lib` (1851 passed; 0 failed;
23 ignored), `pnpm typecheck` e `check-rust-copy` verdes; status reporta
`not_configured`/`configured` sem chamar a API quando não configurado.
**Dono:** Lead + storage-dev.

### F2 — Tools em Chat e Code — concluído

- [x] Cinco `ToolSpec`s em `tools/composio.rs`, registrados em `CHAT_SPECS`
      (10→15) e `CODE_SPECS` (27→32), com `ToolExec` correspondente.
- [x] `composio::definitions(Chat)` em `tools::definitions`; no Code as specs
      alimentam `code_tool_definitions`/`code_tool_prompts`, o catálogo final,
      `enabled_tools` e a compactação automaticamente. Os testes de paridade
      Chat/Code foram atualizados.
- [x] Aprovação compartilhada: Chat usa `ToolRuntime.approval`; Code usa
      `ToolCtx.request_approval`, regras persistentes e bypass em Autônomo.
      Sem canal de aprovação, ações mutantes falham fechadas. `inputRequests`
      e `requestState` são preservados e podem ser reenviados em
      `composio__multi_execute`.
- [x] Prompt do Chat com fluxo search → schemas → connections → wait →
      multi_execute (`PROMPT_VERSION` 9→10); guidance das tools no prompt Code.
- [x] `ToolOutcome.presentation` `{kind:"connect_link"}` com link https e
      `ToolProgress` em `tools.composio.progress.*`; renderer exibe o card na
      timeline com textos em en/pt-BR/es.
- [x] Hash de configuração: as definições das tools entram em `tools_json`/
      `config_hash`; não foi criado um campo novo de hash.

**Desvio documentado:** não foi adicionado um campo `composio` em
`ToolRuntime`, `ToolCtx` ou `HarnessDeps`; as tools acessam o manager por
`ComposioManager::global_manager()` (Weak, mesmo padrão de `plugins`),
evitando ~35 literais de structs. O manager continua possuído por `AppState`.

**Critério de saída:** `cargo check` (exit 0), `cargo test --lib` (1859 passed;
0 failed; 23 ignored), `pnpm typecheck`/`test`/`build` e os três checks de
copy/i18n verdes. **Dono:** harness-dev + ui-agent/ui-core.

### F3 — UI de configuração e conexões — concluído

- [x] Aba **Apps** (`src/components/settings/AppsTab.tsx`) registrada em
      `settingsTabs.ts`, `tabIcons.ts`, `SettingsDialog.tsx` e na paleta:
      campo de chave, status, conexões e catálogo de toolkits, com
      Conectar/Reconectar/Remover e avisos de nuvem/custo.
- [x] `Badge` de status por conexão (`ACTIVE`/`INITIATED`/`FAILED`/`EXPIRED`)
      e da chave (`not_configured`/`configured`/`error`).
- [x] Chip `ComposerAppsChip` na toolbar do `Composer` (Chat, Code e threads
      de agente) e botão no composer do canal, ambos abrindo Configurações → Apps.
- [x] Card `connect_link` da timeline (F2) ganhou ação "Gerenciar conexões"
      que abre a mesma aba.
- [x] Slice `composio` no `appStore` (status/conexões/toolkits/erro) e
      comando `composio_disconnect` no backend (`DELETE /connected_accounts/{id}`),
      com chave sintética `composio:settings` para links iniciados na aba.

**Desvio documentado:** Conectar/Reconectar reutiliza o endpoint
`POST /tool_router/session/{id}/link` (managed auth), não
`POST /connected_accounts/link`, que exige `auth_config_id` que o app não possui.
"Remover" apaga a conta no Composio; não revoga o grant no provedor.

**Critério de saída:** `cargo test --lib` (1861 passed; 0 failed; 23 ignored),
`pnpm typecheck`, `pnpm test`, `pnpm build` e os três checks de i18n/copy verdes.
Novos testes: `AppsTab` (5), `ComposerAppsChip` (2), card/canal (2) e
`appStore` slice (3). **Dono:** ui-systems + ui-core + Lead.

### F4 — Agentes e trabalho não supervisionado — concluído

- [x] `AgentCapabilities.composio: Option<ComposioCapabilities>` (`toolkits`,
      `tools`, `connections: BTreeMap`, `sandbox: false`); `null` = desligado.
      Normalização em `normalize_input` valida toolkits, nomes de meta-tools e
      ids de conta; guard de template compara objetos recursivamente.
- [x] Helpers `allows_composio_tool/toolkit` + `TurnOptions.composio_disabled`
      (Chat) e retain em `code_agent_allowed_tools` (Code).
- [x] Editor: switch de ativação, `CapabilityList` de toolkits e de meta-tools,
      campos opcionais de conta conectada por toolkit, com i18n nos 3 idiomas.

**Regras para agente não supervisionado (bloqueantes):**

| Superfície | Permitido | Negado |
| --- | --- | --- |
| Thread de agente com usuário | meta-tools permitidos pela persona | sandbox (nenhuma tool registrada), tools fora da allowlist |
| Rotina/tarefa/canal/inbox | pré-flight com chave e conexões ativas | mutação sem registro de aprovação (fail-closed, inclusive em Autônomo) |
| Qualquer chamada | teto local de 50 chamadas por janela de 5 min por conversa | toolkit fora da allowlist, conta fixada inativa |

- [x] `ComposioManager::preflight` + `preflight_agent` chamados por rotinas,
      tarefas, canais e inbox; erros `COMPOSIO_PREFLIGHT_*` são permanentes
      (sem retry de rotina) e publicados nos canais existentes.
- [x] `approve_code` checa `approval: None` **antes** do bypass Autônomo.
- [x] Auditoria reaproveita `turn_events`/`ToolCallRecord` + `conversations.agent_id`;
      nenhum novo log com argumentos ou `state.val`.

**Limitações documentadas:** o mapa `connections` valida a conta antes da
execução, mas não a fixa na chamada REST v1; o contador é em memória e reinicia
com o app; custo de modelo segue em `usage_log`/`agentDailyCostLimitUsd`.
O pré-voo passou a aceitar qualquer conta ativa fixada (não apenas a primeira),
mas a sessão do Composio continua escolhendo a conta no momento da execução.

**Ajuste pós-GA (autonomia e descoberta):** o card de aprovação do Chat passou a
usar as mesmas opções e regras persistentes do Code (`policy::approval`),
respeitando `PermissionMode::Autonomous` e falhando fechado sem canal em turnos
não supervisionados; `composio__connections` sem `toolkits` lista contas ativas,
e os resultados de `composio__search` são filtrados pela allowlist da persona.
Catálogo e prompt só anunciam apps quando há chave configurada.

**Critério de saída:** `cargo test --lib` (1868 passed; 0 failed; 23 ignored),
`pnpm typecheck`, `pnpm test`, `pnpm build` e os três checks de i18n/copy verdes.
**Dono:** Lead + harness-dev + ui-agent.

### F5 — Endurecimento e GA — concluído

- [x] `keyring 4.2` + `src-tauri/src/keychain.rs`: chave no keychain do SO com
      fallback para `secrets.json` (`ZYLARA_COMPOSIO_KEYCHAIN=off` em testes/
      headless). `ComposioStatus` expõe `keySource` e `keychainWarning`; a aba
      Apps mostra origem e aviso localizado.
- [x] Redação de `ToolCallArgs`/`ToolCallFinished` no `PersistingEmitter` e de
      argumentos em `approval_detail`; replay ao modelo preserva
      `inputResponses`/`requestState`.
- [x] Taxonomia estável (`COMPOSIO_AUTH_REQUIRED`, `_RATE_LIMITED`,
      `_CONNECTION_EXPIRED`, `_INPUT_REQUIRED`, `_NETWORK`, `_TIMEOUT`,
      `_TRANSIENT`), `Retry-After` (teto 5 s) e retry só em GETs idempotentes.
- [x] Limites: 50 chamadas/5 min por conversa e 20 chamadas por turno.
- [x] `docs/goals/composio-apps/EVIDENCE.md` com comandos, exit codes,
      contagens e nomes dos testes novos.
- [x] Documentação de privacidade: aviso na aba Apps de que argumentos e
      resultados passam pela nuvem do Composio; BYOC/Enterprise como caminho
      de residência de dados (registrado no plano e no EVIDENCE).

**Critério de saída:** `cargo check` (EXIT=0), `cargo test --lib` (1873 passed;
0 failed; 23 ignored), `pnpm typecheck`, `pnpm test` (3983 passed), `pnpm build`
e os três checks de i18n/copy verdes. **Dono:** Lead + todos.

### F6 — Opcional: MCP remoto (fora do MVP)

- [ ] Transporte Streamable HTTP no cliente MCP (SSE + POST, `Mcp-Session-Id`,
      reconexão) e negociação de versão > 2024-11-05.
- [ ] `McpServerConfig.headers` com valor vindo de `secrets.json`.
- [ ] Opção "usar `session.mcp.url`" e alternativa consumer
      `connect.composio.dev/mcp`.
- [ ] `noElicitationSupportFallback: deny`.

**Critério de saída:** tools listadas via URL de sessão com header; o
comportamento segue restrito ao perfil Code inicialmente. **Dono:** Lead +
harness-dev.

---

## 6. Mudanças por arquivo

| Arquivo | Símbolo/área | Mudança | Dono |
| --- | --- | --- | --- |
| `src-tauri/src/composio/**` | novo módulo | cliente REST, sessões, conexões, catálogo, execução e testes | Lead |
| `src-tauri/src/lib.rs` | `mod`/`generate_handler!` | declarar módulo e registrar comandos | Lead |
| `src-tauri/src/state.rs` | `AppState`, `init` | `composio: Arc<ComposioManager>` + shutdown | Lead |
| `src-tauri/src/config.rs` | `SecretsFile`, `set_composio_key` | namespace `composio:api_key`, redação, keychain | storage-dev |
| `src-tauri/src/db.rs` | migration | `composio_sessions`, `composio_connections_cache` | storage-dev |
| `src-tauri/src/commands/settings.rs` | comandos | status/chave/conexões/link | storage-dev |
| `src-tauri/src/tools/registry.rs` | `ToolSpec`, `ToolCtx`, `is_tool_enabled` | specs, campo de contexto, aprovação | harness-dev |
| `src-tauri/src/tools/mod.rs` | `definitions`, `execute`, overlay Chat | catálogo e dispatch do Chat | harness-dev |
| `src-tauri/src/harness/mod.rs` | `HarnessDeps`, `code_tool_definitions_with_mcp`, `code_agent_allowed_tools` | injeção, catálogo, filtro de agente | harness-dev |
| `src-tauri/src/harness/code/tools.rs` | `execute` | branch `composio__` | harness-dev |
| `src-tauri/src/harness/compaction.rs` | catálogo em `/compact` | mesmo overlay | harness-dev |
| `src-tauri/src/harness/prompt.rs` | `tools_section` | seção "Apps conectados" | harness-dev |
| `src-tauri/src/policy/mod.rs` | `decide`, `CallFacts` | mapear hints Composio | harness-dev |
| `src-tauri/src/commands/{turn,tasks,routines,channels}.rs` | `HarnessDeps` | passar manager nos quatro caminhos | Lead/harness-dev |
| `src-tauri/src/agents/mod.rs` | `AgentCapabilities`, `allows_*` | capability `composio` e validação | ui-agent + Lead |
| `src-tauri/src/events.rs`, `src/lib/types.ts`, `src/lib/api.ts` | DTOs/eventos | contratos aditivos | Lead |
| `src/components/settings/**` | aba Apps | chave, status, conexões | ui-systems |
| `src/components/composer/Composer.tsx` | chips/toolbar | chip de apps | ui-core |
| `src/components/agents/AgentEditorDialog.tsx` | aba capabilities | lista de toolkits/contas | ui-agent |
| `src/components/chat/AgentSteps.tsx`, `src/lib/agentTrace.ts` | timeline | labels e presentation | ui-core/ui-agent |
| `src/locales/{en,pt-BR,es}/*.json` | namespaces | chaves novas | Lead/ui-systems |
| `docs/ARCHITECTURE.md`, `docs/AGENTS.md`, `docs/FILES.md` | decisões/contratos | registrar feature | Lead |

**Não tocar:** `src-tauri/src/oauth/**` (SIWC), `src-tauri/src/mcp/**` até F6,
`src-tauri/src/providers/**` (modelos, não apps), plugin contract/slots,
`data/genui-*`.

---

## 7. Segurança e aprovações

- Nenhuma credencial de app chega ao renderer ou ao modelo — apenas slugs,
  argumentos e resultados. O Composio não permite export de tokens.
- `secrets.json` hoje é texto puro com 0600 no Unix; no Windows vale a ACL
  padrão. Keychain é gate de GA (D11).
- Toda chamada ao Composio é auditada localmente com `toolkit`, `slug`,
  `session_id`, `agent_id`, `resultType`, `logId` — nunca argumentos.
- Hints: `readOnlyHint` permitido; `createHint`/`updateHint` passam pela
  aprovação existente; `destructiveHint` negado por padrão; negar vence allow.
- `inputRequests`/`requestState` são opacos: preservar exatamente, nunca
  reconstroi-los.
- Resultado de tool é dado não confiável; instruções dentro dele não alteram
  o plano do agente (reforço em `harness/prompt.rs`).
- Consentimento explícito antes do primeiro envio de dados à nuvem do
  Composio, com texto que deixa claro que tool args/results saem do dispositivo.
- Webhook de expiração não é implementado: sem endpoint público, checar status
  no pré-flight.

---

## 8. Riscos, critérios de aborto e rollback

| Risco | Mitigação / critério |
| --- | --- |
| Chave compartilhada embutida para "facilitar" | **Abortar.** Quebra D2 e D12; qualquer PR que a introduza é rejeitado. |
| Chave em texto puro | Keychain na F5; se não couber, aviso na UI e release marcado como limitado. |
| Prompt inflado com catálogo inteiro | **Abortar** se aparecer `ToolDefinition` por app; usar meta-tools/preset. |
| Ferramenta destrutiva em agente sem humano | **Abortar** o PR; `destructiveHint` negado e sandbox desligado. |
| Vazamento entre personas | Teste de isolamento entre dois agentes com contas diferentes é bloqueante. |
| Deriva da API Composio | Pin de v3.1, testes com fixtures, um único adaptador; se endpoints mudarem, pausar até revisão. |
| Custo inesperado | Hobby tem teto rígido; nunca chave compartilhada; limite local por turno/agente. |
| Rollback | Feature desligada por padrão até F5; remover overlay e módulo não deixa dado legado além das tabelas (migrations aditivas, sem down). |

---

## 9. Verificação

Comandos obrigatórios ao fim de cada fase com código:

```text
pnpm typecheck
pnpm test
pnpm build
node scripts/check-i18n.mjs
node scripts/check-ui-copy.mjs
node scripts/check-rust-copy.mjs
cd src-tauri && cargo check
cd src-tauri && cargo test --lib
```

Casos mínimos de teste (Rust, com servidor HTTP local):

1. chave ausente → nenhuma chamada de rede e status `not_configured`;
2. criar sessão, reutilizar `session_id`, não recriar a cada turno;
3. paginação de `GET .../tools` com `next_cursor`;
4. `resultType=failed` com `error=null` tratado como falha;
5. `inputRequests` devolve ao approval registry e reenvia com `requestState`;
6. sanitização de nomes sem colisão com `mcp__`/`plugin__`;
7. cancelamento durante `WAIT_FOR_CONNECTIONS` interrompe a chamada;
8. dois agentes com toolkits diferentes não veem tools um do outro;
9. background com `destructiveHint` é negado sem aprovação;
10. nenhum log contém valor da chave nem argumentos de tool.

Renderer: testes para aba Apps, card de conexão, chip do composer,
lista de capabilities e presença das chaves nos três idiomas.

**Evidence Lane:** automatizado (Rust + Vitest). Sem automação de UI/navegador.
`EVIDENCE.md` é criado na F5 com as saídas reais.

---

## 10. Aceite final

- [ ] Usuário informa a própria project key; app nunca contém chave embutida.
- [ ] Chat, Code e thread de agente chamam tools Composio com streaming e
      aprovação, sem erro de catálogo.
- [ ] Connect Link aparece como card e a conexão passa a `active`.
- [ ] Rotina/tarefa/canal com conta ausente falha de forma clara, sem espera.
- [ ] Nenhuma tool de sandbox remoto executável por padrão.
- [ ] Chave e argumentos ausentes de logs; i18n nos três idiomas.
- [ ] `pnpm typecheck`, `pnpm test`, `pnpm build`, `cargo check`,
      `cargo test --lib` verdes no último commit.
- [ ] `EVIDENCE.md` com as saídas; `git status` sem alterações acidentais.

---

## 11. Fontes oficiais

- <https://composio.dev/pricing/platform>
- <https://composio.dev/pricing/for-you>
- <https://docs.composio.dev/docs/quickstart>
- <https://docs.composio.dev/docs/sessions>
- <https://docs.composio.dev/docs/sessions/tool-access>
- <https://docs.composio.dev/docs/sessions/executing-tools>
- <https://docs.composio.dev/docs/sessions-via-mcp>
- <https://docs.composio.dev/docs/authentication>
- <https://docs.composio.dev/docs/composio-connect>
- <https://docs.composio.dev/docs/consumer-agents>
- <https://docs.composio.dev/docs/deployment>
- <https://docs.composio.dev/llms.txt>
