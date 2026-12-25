# ZylaraAI API

Serviço Rust (Axum + SQLx/Postgres) que dá suporte ao provedor nativo **ZylaraAI** do app Zylara:

- contas (login com **Google OIDC** ou e-mail/senha), sessão web e **OAuth 2.0 PKCE** para o desktop;
- API keys de inferência (`zyl_sk_…`), carteira de créditos em `micro-USD` (1 crédito = US$ 1,00), cota mensal e ledger append-only;
- compra de créditos via **Stripe Checkout** com webhooks assinados e idempotentes (refund/dispute ajustam o saldo);
- catálogo de modelos sincronizado a partir das **APIs oficiais** dos provedores (OpenAI, Anthropic, Google, DeepSeek e Moonshot);
- gateway de inferência que fala os protocolos nativos (`openai-chat`, `openai-responses`, `anthropic`, `google`) sem tradução, com tee de uso e liquidação por preço de tabela em dólar.

O console completo do site (`zylara.dev`) fica para depois; a API já entrega todos os endpoints que ele vai consumir. O app desktop e a API compartilham o contrato descrito em [`docs/API.md`](docs/API.md).

## Desenvolvimento com Docker

Requisitos: Docker + Docker Compose. Opcional: Stripe CLI para testar webhooks.

```bash
cp .env.example .env          # preencha chaves que quiser testar; os defaults locais funcionam
docker compose up --build     # api + postgres 17 + mailpit
# API:     http://localhost:8080/healthz
# Mailpit: http://localhost:8025
```

As migrations em `migrations/` rodam automaticamente no boot. O compose monta o código em `/app` (`target` e registry em volumes), então `cargo` compila dentro do container sem exigir toolchain local.

O app desktop em modo debug pode apontar para a API local:

```powershell
$env:ZYLARA_API_BASE_URL = 'http://localhost:8080'
$env:ZYLARA_WEB_BASE_URL = 'http://localhost:8080'
pnpm app:dev
```

(Em builds release essas variáveis são ignoradas; valem `https://api.zylara.dev` e `https://zylara.dev`.)

### Login com Google

1. No Google Cloud Console, crie um OAuth Client (Web) com redirect URI `${PUBLIC_API_URL}/auth/google/callback` (em dev, `http://localhost:8080/auth/google/callback`).
2. Defina `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` no `.env`.
3. A página `/login` mostra “Continuar com Google”. O callback valida `state`, `nonce`, PKCE e o ID token via JWKS (`iss`, `aud`, `exp`, `email_verified`) e cria/vincula a conta por e-mail verificado.

Sem Google configurado, o cadastro/login por e-mail e senha continua funcionando (o link de verificação aparece no Mailpit em dev).

### Modelos e preços

O catálogo **não é escrito à mão**. O sync usa o mesmo método do catálogo do app (`scripts/sync-catalog.mjs` + `scripts/build-catalog.mjs`) e roda em dois jobs diários independentes:

- **Catálogo — modelos (19:00)** — `GET {models_url}` de cada upstream (API oficial de modelos, autenticada com a chave do upstream), enriquecido com metadados do models.dev (`name`, `limit`, `reasoning`, `reasoning_options`, `attachment`, `modalities`; limites explícitos da API oficial prevalecem). Grava só em `upstream_models` (disponibilidade, capacidades, `enabled`); modelos ausentes da lista oficial são desabilitados. Entradas sem saída de texto no models.dev não são tratadas como chat.
- **Preços (20:00)** — catálogo público **models.dev** (`MODELS_DEV_URL`, padrão `https://models.dev/api.json`), a mesma fonte que o app usa para OpenAI, Anthropic, Google, DeepSeek e Moonshot. O bucket de cada upstream fica em `models_dev_provider` na `config/upstreams.toml` (`moonshot` → `moonshotai`). Grava só em `model_prices` (com `source_url` e `fetched_at`). Não precisa de API key dos upstreams.
- O `cost` do models.dev é lido como no app: `input`/`output`, `cache_read`, `cache_write`, `tiers` (`{ "tier": { "type": "context", "size": N } }`) e o formato legado `context_over_200k` (vira um tier de 200k quando não há `tiers`). Todos os valores são **USD por milhão de tokens**.
- Se a API oficial de modelos devolver `cost`/`pricing` inline, ele fica guardado no `raw` do modelo e o job de preços só o usa quando o models.dev não tem preço para aquele modelo (o `source_url` indica a fonte: URL do models.dev ou a `models_url`). Modelos sem preço em nenhuma das fontes continuam fora do `GET /v1/models` (o endpoint faz JOIN com `model_prices`) e preservam o último preço salvo.
- Cada job registra `model_sync_runs` com `kind = 'catalog'` ou `'prices'`. Uma falha no upstream ou no models.dev registra `status = 'error'` e **preserva o último snapshot bom**.
- Agenda (`SYNC_TIMEZONE`, nome IANA, padrão `America/Sao_Paulo`): **catálogo às 19:00** (`CATALOG_SYNC_HOUR`, padrão `19`) e **preços às 20:00** (`PRICE_SYNC_HOUR`, padrão `20`). No boot cada job roda na hora só se o último horário agendado foi perdido (primeiro deploy ou API fora do ar naquele horário), sempre com o catálogo antes dos preços; senão espera o próximo slot. Para rodar o sync completo (catálogo + preços) manualmente:

```bash
docker compose run --rm api cargo run --bin sync-models
# ou
cargo run --bin sync-models
```

Configure `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GOOGLE_API_KEY`, `DEEPSEEK_API_KEY` e `MOONSHOT_API_KEY` no `.env`. Upstreams sem chave são ignorados.

### Stripe (test mode)

1. Defina `STRIPE_SECRET_KEY` (chave de teste) no `.env`.
2. Encaminhe os webhooks em dev:

```bash
stripe listen --forward-to localhost:8080/webhooks/stripe
# copie o whsec_... para STRIPE_WEBHOOK_SECRET no .env e reinicie a API
```

3. Packs ficam em `config/credit_packs.json` (`amountCents` e `creditsMicroUsd`). O Checkout usa `mode=payment`, `automatic_tax` (configurável), `locale=auto` e customer do Stripe; para multi-país ative **Adaptive Pricing**, **Stripe Tax** e os métodos de pagamento desejados no Dashboard. Créditos sempre em USD (1:1 com o valor-base do pack).
4. Eventos tratados: `checkout.session.completed` (só creditando `payment_status=paid`), `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`. Todos são deduplicados por `event_id` em `stripe_events` e idempotentes por chave de ledger.

## Testes

```bash
cargo test                                   # unitários (sem banco)
# com Postgres do compose:
docker compose up -d db mailpit
docker compose run --rm api cargo test --test integration
# ou, fora do container:
$env:TEST_DATABASE_URL='postgres://zylara:zylara_dev@localhost:5432/zylara'; cargo test --test integration -- --test-threads=1
```

Os testes de integração usam um servidor mock local para as APIs oficiais de modelos, o catálogo models.dev (preço vencedor + fallback inline), o stream OpenAI Responses, Stripe REST e Google OIDC (token/JWKS).

## Variáveis de ambiente

Ver `.env.example`. Segredos nunca devem ser commitados. Em produção, sirva o binário `zylara-api` atrás de um proxy com TLS (Caddy/Traefik/Nginx), use um Postgres gerenciado ou com backup e injete `STRIPE_*`, chaves dos upstreams e credenciais SMTP pelo gerenciador de segredos do host.

### Segurança e criptografia em produção

- `APP_ENV=production` ativa validação fail-closed: `PUBLIC_*`, upstreams, Google, Stripe, models.dev e redirect URLs precisam ser `https`; SMTP precisa ser `starttls`/`tls`; `DATABASE_URL` precisa de `sslmode=verify-full` e não pode usar credenciais de desenvolvimento.
- `DATA_ENCRYPTION_KEYS`: keyring `key_id:base64url(32 bytes)` separado por vírgula (ex.: `v1:...`); `DATA_ENCRYPTION_ACTIVE_KEY_ID` escolhe a chave ativa; `BLIND_INDEX_KEY`: 32 bytes em base64url para os índices cegos HMAC. Sem essas variáveis o boot em produção falha. Use um gerenciador de segredos/KMS; nunca as coloque no banco.
- `TRUSTED_PROXY_CIDRS`: CIDRs dos proxies reversos confiáveis (ex.: `10.0.0.0/8`). `X-Forwarded-For`/`X-Real-IP` só são aceitos quando o peer TCP está nessas redes; caso contrário o IP do socket é usado.
- `PRICE_MAX_CHANGE_FACTOR` (padrão `5.0`): variação máxima aceita no job de preços antes de preservar o último preço e registrar erro; útil contra um feed comprometido.
- `NON_STREAMING_TIMEOUT_SECS` (padrão `120`) e `INFERENCE_CONCURRENCY` (padrão `64`) limitam respostas não-stream e concorrência de inferência.
- **Migração de dados legados:** após aplicar a migration `0004_security.sql`, rode `cargo run --bin backfill-encryption`, confirme `--verify` com zero pendências e só então aplique manualmente `migrations-manual/0006_drop_plaintext.sql` (backup verificado antes). O código não lê mais colunas em texto plano.
- O compose de desenvolvimento publica Postgres/Mailpit/API apenas em `127.0.0.1`; não use `APP_ENV=production` dentro dele. O container de runtime roda como usuário não-root.
- Tokens sensíveis não aparecem em logs: o access log estruturado (console + `active_logs`) registra request id, método, path sem query string, status, latência, ator, `error_code`, upstream/modelo e metadados de uso; IP/User-Agent só como hash. Prompts, respostas, corpos, headers de autorização, cookies, query strings, e-mails e chaves são descartados/redigidos antes do console e do banco. Ainda assim, configure o proxy reverso para redigir `token`, `code`, `key` e `api_key` das URLs de acesso.
- Retenção, rotação de chaves, resposta a incidentes e checklist de cutover: ver [`docs/SECURITY.md`](docs/SECURITY.md).

### Logs e health

- **Logs**: `src/logging/` inicializa um subscriber `tracing` com dois destinos — console sanitizado e persistência assíncrona em `active_logs` (lote, fila limitada, retry curto e flush no shutdown gracioso). `RUST_LOG` (padrão `info`) filtra ambos; probes de `/healthz` ficam em `debug` para não poluir; `active_logs` persiste alvos da própria API (`zylara_api…`), enquanto logs de dependências ficam só no console. Campos: `level`, `target`, `message`, `request_id`, `method`, `path`, `route`, `status`, `latency_ms`, `user_id`, `api_key_id`, `ip_hash`, `user_agent_hash`, `error_code`, `upstream`, `model_id` e `metadata JSONB`. A inferência registra tokens/custo/latência/TTFT/`usage_estimated`/protocolo sem conteúdo. Retenção: `ACTIVE_LOG_RETENTION_DAYS` (padrão 30 dias), limpeza horária no loop de segurança. Toda resposta devolve `x-request-id` gerado pelo servidor.
- **Health**: `GET /healthz` (público) retorna `status`, `service`, `version`, `environment`, `timestamp`, `startedAt`, `uptimeSeconds`, `db` e `checks` (`database`, `migrations`, `catalog`, `sync`, `cleanup`, `inference`). HTTP 503 somente para banco/migrations indisponíveis; catálogo/sync/cleanup degradados retornam 200 com `status:"degraded"`. Sem segredos/erros/SQL no corpo; timeout de 2 s, cache de 2 s e rate limit `HEALTH_RPM` (padrão 120/min por IP; `0` desativa). Contrato completo em [`docs/API.md`](docs/API.md#5-health).

## Estrutura

```
src/
  main.rs / lib.rs          bootstrap, router, CORS, security headers, healthz
  logging/                  console sanitizado + active_logs, request id e access log
  health.rs                 healthcheck público (db, migrations, catálogo, sync, cleanup, inferência)
  config.rs, state.rs       configuração e AppState (pool, HTTP, mailer, rate limit, health)
  auth/                     senha, sessão web, Google OIDC, OAuth PKCE, API keys
  web/                      páginas mínimas (login/cadastro/consentimento/retorno)
  models/                   registry, motor de preços, sync oficial dos upstreams
  credits/                  carteira, quota, holds, ledger
  billing/                  Stripe REST, Checkout, webhooks
  inference/                proxy dos 4 protocolos, parsers de uso, settlement
  account/, usage/          endpoints de conta, cota, ledger, API keys e uso
migrations/                 schema Postgres (aplicado no boot; inclui 0006_active_logs)
config/                     upstreams.toml (operacional) e credit_packs.json
docs/API.md                 contrato HTTP
tests/integration.rs        fluxos ponta a ponta com Postgres real + mocks
```

Novas variáveis: `ACTIVE_LOG_RETENTION_DAYS` (1–3650, padrão `30`) e `HEALTH_RPM` (padrão `120`; `0` desativa o rate limit do health).
