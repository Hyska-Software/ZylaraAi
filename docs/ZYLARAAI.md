# ZylaraAI — provedor nativo, créditos e API

O **ZylaraAI** é o provedor nativo do Zylara: modelos de fronteira (OpenAI, Anthropic, Google) + DeepSeek e Kimi, pagos com uma **cota de créditos** pré-paga (1.000 créditos = US$ 0,93 de custo de provedor pelos preços de tabela; 1 crédito = US$ 0,00093) comprada via Stripe em pacotes avulsos ou planos mensais e anuais. A API Rust vive no repositório [`Hyska-Software/zylara-api`](https://github.com/Hyska-Software/zylara-api) (diretório local `zylara-api/`) e o contrato HTTP em [`docs/API.md`](https://github.com/Hyska-Software/zylara-api/blob/main/docs/API.md).

## 1. Como o app se integra

| Camada | Arquivo | Papel |
| --- | --- | --- |
| Catálogo | `data/catalog.json` (gerado por `scripts/build-catalog.mjs`) | Entrada `zylara-ai` com `models: []` — **sem preços embutidos**; endpoints nativos `/v1/chat/completions`, `/v1/responses`, `/v1/messages`, `/v1beta/models/{model}` e `/v1/models` |
| Catálogo (renderer) | `src/lib/catalog.ts` | `zylara-ai` em `CURATED_PROVIDER_IDS` (aparece nos populares/seletor mesmo antes da chave) |
| Catálogo (Rust) | `commands/models.rs` (`fetch_zylara_models`) | `GET /v1/models` com a API key → `Vec<ModelInfo>` → cache dinâmico (`models-cache.json`); fallback = seed vazio + aviso para configurar a chave |
| Credencial de inferência | `config.rs` (`set_api_key("zylara-ai", …)`) | A API key `zyl_sk_…` fica em `secrets.json` (`providers`) e é usada pelo harness como qualquer outro provedor `api-key` |
| Conta | `src-tauri/src/zylara/*` | Login loopback/PKCE, refresh single-flight, cliente HTTP dedicado (TLS pós-quântico híbrido `X25519MLKEM768`, sem redirects) da conta; access/refresh tokens ficam no keychain do SO (`com.zylara.zylaraai`) com fallback para o bloco `SecretsFile.zylara` (permissão 0600/ACL), nunca no renderer |
| Comandos | `commands/zylara.rs` | `zylara_auth_status`, `zylara_login_{start,wait,cancel}`, `zylara_sign_out`, `zylara_overview`, `zylara_set_quota`, `zylara_usage`, `zylara_usage_summary`, `zylara_credits_ledger`, `zylara_api_keys_{list,create,revoke}`, `zylara_billing_packs`, `zylara_create_checkout`, `zylara_billing_portal` |
| Erros | `providers/mod.rs`, `harness/mod.rs`, `chat/turnError.ts`, `chat/TurnErrorBanner.tsx` | `402` com `insufficient_credits` → “Comprar créditos” (abre o billing do ZylaraAI); `quota_exceeded` → “Ajustar cota” (abre Configurações → ZylaraAI); ambos permanentes (sem retry) |
| UI | `src/components/zylara/ZylaraAiTab.tsx`, `ZylaraAiProviderCard.tsx`, `ZylaraAccountMenu.tsx`, `src/lib/store/zylaraAiStore.ts` | Aba **ZylaraAI** em Configurações (Conta, API key, Créditos, Modelos, Cota, Uso), card compacto em Provedores → abrir aba / testar conexão e, na Compact Rail (Code/Agents), o menu da conta conectada acima de Settings: avatar, créditos disponíveis, data de renovação, atalho para Configurações → ZylaraAI e botão para o console de cobrança do site (`https://www.zylara.dev/{locale}/billing`, com prefixo só para `pt-BR`/`zh-CN`) |
| Seletor | `src/lib/modelMenu.ts` (`hiddenModelKeys`) + `ModelPill`/`ModelPickerDialog` | Modelos desativados em Configurações → ZylaraAI somem do seletor; o modelo da conversa atual nunca é ocultado |

### Fluxo do usuário

1. **Conta**: em Configurações → ZylaraAI, “Entrar no ZylaraAI” abre o browser do sistema em `{api_base}/oauth/authorize` (em produção `https://api.zylara.dev`). Sem sessão, a página `/login` da API oferece **Continuar com Google** ou e-mail/senha; após o consentimento, o código volta para `http://127.0.0.1:<porta>/auth/callback` e o app troca por tokens (PKCE S256). O domínio do site (`zylara.dev/oauth/authorize`) também redireciona para a API por compatibilidade.
2. **API key**: já logado, o usuário pode **Criar API key** no app (o backend salva o segredo direto em `secrets.json`; o renderer só recebe os metadados) ou colar uma chave criada no console do site (`zylara.dev/api-keys`). Salvar valida em `GET /v1/models` e carrega os modelos disponíveis; a lista mostra o prefixo, os últimos 4 caracteres e a expiração (`expiresAt`, 365 dias).
3. **Créditos e planos**: a aba mostra saldo, disponível, reservado, histórico, pacotes avulsos e planos mensais e anuais (`credits-10/25/50/100`, `monthly-10/25/50/100`, `annual-10/25/50/100`, `business-149` e `business-annual-149`), com o ciclo mensal selecionado por padrão. O plano anual paga 12 meses de uma vez com ~10% de desconto (US$ 108/270/540/1.080 por ano; Business US$ 1.608/ano, equivalente a US$ 134/mês) e mantém a mesma cota mensal do plano mensal. “Comprar créditos” ou “Assinar” chama `POST /v1/billing/checkout-sessions` (`{packId}` ou `{planId}`) e abre o **Stripe Checkout** no browser; o retorno padrão do Stripe cai em `zylara.dev/billing?checkout=success|cancel`. Créditos de pacotes entram no `checkout.session.completed`; créditos de planos mensais entram a cada `invoice.paid` (renovação recorrente); nos planos anuais o `invoice.paid` concede o mês 0 e as 11 cotas seguintes são creditadas mês a mês pelo job do servidor enquanto a assinatura estiver ativa. Todos os créditos não expiram. O botão **Portal de cobrança** chama `POST /v1/billing/portal-sessions` e abre o Billing Portal do Stripe, também usado para cancelar o plano. As URLs devolvidas são validadas no backend e no renderer (HTTPS + `checkout.stripe.com`/`billing.stripe.com`) antes de abrir. Ao voltar para o app, o foco da janela atualiza saldo/uso. **Business**: os planos `business-149` (US$ 149/mês) e `business-annual-149` (US$ 1.608/ano, equivalente a US$ 134/mês) entregam 120.000 créditos/mês para até 10 pessoas e criam o time no `invoice.paid`; o app mostra o pool compartilhado e o status de membro, mas a gestão do time (membros, cotas e modelos) fica no console web `zylara.dev/team`. Membro ativo não vê portal/compra/alteração de cota no app; usa o pool do owner e a própria cota definida pelo owner.
4. **Uso**: o usuário escolhe o ZylaraAI no seletor como qualquer provedor e conversa normalmente. O gateway debita créditos da cota pelo uso real (input, cache, output) convertendo o custo de provedor em micro-créditos a 930 micro-USD por crédito (`cost_micro_usd` continua guardando o custo real); em um time Business, `usage_records.user_id` é o ator e `billing_user_id` é o owner pagador. A aba Uso mostra gasto em créditos, requisições, tokens, falhas, gráfico diário e tabela com filtros de período/modelo/provedor/status; `GET /v1/models` e a inferência respeitam a allowlist de modelos do time.
5. **Cota**: limite mensal (opcional) e alerta de cota baixa são salvos no servidor em créditos (`PATCH /v1/account/quota`) e aplicados antes de cada requisição; para membro ativo do time, a cota individual é definida pelo owner em `/v1/team/members/{userId}` e o app a exibe somente para leitura.

## 2. API (repositório [`zylara-api`](https://github.com/Hyska-Software/zylara-api))

Crate Rust independente (Axum 0.8 + SQLx/Postgres 17). Ver README para Docker, Google OAuth, Stripe e sync.

- **Modelos/preços**: `models/{sync,upstreams,models_dev,registry}.rs`. Dois jobs diários independentes (fuso `SYNC_TIMEZONE`, padrão `America/Sao_Paulo`): **catálogo/modelos às 19:00** (`CATALOG_SYNC_HOUR`, padrão `19`), que consulta as APIs oficiais dos 5 upstreams + metadados do models.dev e grava `upstream_models`; e **preços às 20:00** (`PRICE_SYNC_HOUR`, padrão `20`), que lê o catálogo models.dev (mesma fonte do app; fallback para `cost` inline no `raw`) e grava `model_prices`. Cada execução registra `model_sync_runs.kind` (`catalog`/`prices`), com catch-up no boot apenas quando o slot anterior daquele job foi perdido; `sync_all`/`sync-models` roda os dois em sequência. Falha preserva o snapshot anterior; nunca há preço hardcoded no app. `ModelRegistry::load_enabled` faz JOIN de `upstream_models` + `model_prices` e `GET /v1/models` expõe a lista.
- **Créditos**: `credits/{pricing,quota,holds,ledger}.rs`. Saldo/cota (micro-créditos inteiros), carteira e holds com lock de linha; preço de provedor convertido a `creditValueMicroUsd=930`; liquidação idempotente por `request_id`; ledger append-only com `idempotency_key` único; cota mensal com período UTC e holds ativos; `billing_user_id` separa pagador e ator em times. Legado convertido a ×800 na migração `0014_credit_quota.sql` (US$ 1 antigo → 800 créditos).
- **Times/Business**: `team/mod.rs` + migração `0015_team_plans.sql` (`teams`, `team_members`). `resolve_billing_context` escolhe a carteira pessoal, a do owner ou o pool de um membro ativo; `activate_team_tx` roda na mesma transação do `invoice.paid` do plano com `maxMembers`; endpoints `/v1/team*` gerenciam nome, membros, cotas mensais e allowlist de modelos. O time só está ativo com assinatura vinculada `active`/`trialing`.
- **Billing**: `billing/{stripe,checkout,webhooks,annual}.rs`. Checkout REST para pacotes (`mode=payment`) e planos mensais/anuais (`mode=subscription` com preço recorrente inline no intervalo `month`/`year`, incluindo `business-149` e `business-annual-149`), Portal, assinatura de webhook (HMAC + tolerância 5 min), dedupe em `stripe_events`, concessão por `checkout.session.completed` (pacote) e `invoice.paid` (assinatura; `kind='subscription_grant'`, idempotência por `stripe_invoice_hash` em `purchases` e ledger `purchase:<purchaseId>`; ativação do time em plano Business). Planos anuais (`migrations/0016_annual_plans.sql`): `subscriptions.billing_interval`/`next_credit_at` agendam as 11 cotas mensais restantes após o mês 0 da fatura anual; `billing::annual::grant_due_annual_credits` (loop líder a cada 60 s) concede cotas vencidas com idempotência `annual-grant:<subscriptionId>:<periodStart>:<month>` e a renovação anual quita o período anterior. Status de assinatura via `customer.subscription.updated|deleted` e `invoice.payment_failed`, crédito/estorno proporcional sobre `purchases.credits_micros`. Membro ativo não compra pacotes/planos (`409 team_member_cannot_purchase`).
- **Inferência**: `inference/{router,proxy,upstream,usage_parse}.rs`. Pass-through dos 4 protocolos nativos; parsers de uso SSE/JSON; preflight e `plan_request` (limita saída ao saldo, respeitando thinking); task de proxy com canal (desconexão cancela upstream e liquida); erros no envelope do protocolo com códigos estáveis.
- **Segurança**: Argon2id, tokens opacos com hash, API keys com hash/prefixo, CSRF no consentimento, CORS só dos origins do site, rate limits compartilhados em Postgres com buckets HMAC keyed (`LOGIN_RPM`, `OAUTH_RPM`, `MUTATION_RPM`, `INFERENCE_RPM`), logs sem prompts/segredos, corpo de inferência limitado a 25 MB (formulários 64 KB, JSON 256 KB, webhook 2 MB), e-mail verificado para comprar/criar chaves, cookies `__Host-` sem fallback legado sob HTTPS, CSP sem scripts e TLS 1.3 híbrido pós-quântico (`../zylara-api/docs/TLS-PQ.md`). No desktop, tokens no keychain com fallback seguro, URLs de Checkout/Portal restritas a hosts `*.stripe.com` HTTPS e o cliente Zylara não segue redirects.

### Decisões e limites conhecidos

- **Modelos e preços**: a disponibilidade vem das APIs oficiais de modelos de cada upstream; os preços vêm do catálogo público **models.dev** (`MODELS_DEV_URL`, padrão `https://models.dev/api.json`) — o mesmo método que `scripts/sync-catalog.mjs`/`build-catalog.mjs` usam para os provedores no app (bucket por upstream em `models_dev_provider`; `moonshot` → `moonshotai`). `tiers` e o formato legado `context_over_200k` viram tiers de contexto; `cost` inline da API oficial só é usado quando o models.dev não tem preço para o modelo. Falha do models.dev/upstream preserva o snapshot anterior; modelo sem preço resolvido não é habilitado.
- **Sem tradução entre protocolos**: um modelo só responde no(s) protocolo(s) declarados em `protocols` (OpenAI → `openai-responses`, Anthropic → `anthropic`, Google → `google`, DeepSeek/Moonshot → `openai-chat`).
- **Custo real > hold**: o débito é real e pode deixar o saldo levemente negativo (bloqueia novas requisições).
- **Console do site**: vive no LuminaSite (`/billing`, `/api-keys`, `/usage`) e consome a API com a sessão web do navegador (`cookie HttpOnly` + CORS com credenciais + `x-zylara-csrf` nas mutações); `/oauth/authorize` no site é só uma ponte de compatibilidade para a API.
- **Console administrativo privado**: `/{locale}/admin` no LuminaSite consome `/v1/admin/*` em `ChatTauri/zylara-api/src/admin/`. O acesso exige K1 (`zyl_adm_…`, hash Argon2id) + K2 (TOTP cifrado com AES-256-GCM), emitidos uma vez pelo CLI `admin bootstrap|rotate` em `src/bin/admin.rs`; a sessão é cookie host-only `__Host-zyl_admin` com idle de 15 min/absoluto de 8 h, CSRF por sessão, lockout e reautenticação para créditos/suspensão/exclusão. O console gerencia usuários, créditos, cotas, modelos/provedores (overrides que o sync não sobrescreve) e auditoria; detalhes em `zylara-api/docs/API.md` §5 e `SECURITY.md`.
- **VPS/produção**: fora do escopo desta entrega; a imagem Docker de produção está pronta e o README traz as variáveis necessárias.

## 3. Desenvolvimento

```bash
# API (PUBLIC_WEB_URL=http://localhost:3000 no compose para CORS, login e Stripe)
cd zylara-api
cp .env.example .env
docker compose up --build
# Site (outro terminal): ZYLARA_API_URL=http://localhost:8080 no .env.local
cd ../../LuminaSite && npm run dev
# app (debug) apontando para a API local e para o console do site
$env:ZYLARA_API_BASE_URL='http://localhost:8080'
$env:ZYLARA_WEB_BASE_URL='http://localhost:3000'
pnpm app:dev
```

Use `localhost` nos dois lados (site e API) para o cookie de sessão ser same-site. Login OAuth, consentimento e conta ficam na API; `/billing` e `/api-keys` abrem no LuminaSite.

Verificação:

```bash
cd zylara-api && cargo test
docker compose run --rm api cargo test --test integration   # com Postgres do compose
cd src-tauri && cargo check && cargo test --lib zylara
pnpm typecheck && pnpm test && pnpm test:scripts && pnpm i18n:check && pnpm build
```

No Windows, `src-tauri` exige `LIBCLANG_PATH` (bindgen do `whisper-rs`) e `cmake` no `PATH` (ver `docs/AUDIO.md`).
