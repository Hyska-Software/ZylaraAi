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

O catálogo **não é escrito à mão**. O sync usa o mesmo método do catálogo do app (`scripts/sync-catalog.mjs` + `scripts/build-catalog.mjs`):

- **Disponibilidade e capacidades** — `GET {models_url}` de cada upstream (API oficial de modelos, autenticada com a chave do upstream).
- **Preços** — catálogo público **models.dev** (`MODELS_DEV_URL`, padrão `https://models.dev/api.json`), a mesma fonte que o app usa para OpenAI, Anthropic, Google, DeepSeek e Moonshot. O bucket de cada upstream fica em `models_dev_provider` na `config/upstreams.toml` (`moonshot` → `moonshotai`).
- O `cost` do models.dev é lido como no app: `input`/`output`, `cache_read`, `cache_write`, `tiers` (`{ "tier": { "type": "context", "size": N } }`) e o formato legado `context_over_200k` (vira um tier de 200k quando não há `tiers`). Todos os valores são **USD por milhão de tokens**. Metadados do models.dev (`name`, `limit`, `reasoning`, `reasoning_options`, `attachment`, `modalities`) preenchem o que a API oficial não traz; limites explícitos da API oficial prevalecem. Entradas sem saída de texto no models.dev não são tratadas como chat.
- Se a API oficial devolver `cost`/`pricing` inline, ele só é usado quando o models.dev não tem preço para aquele modelo. `model_prices.source_url` aponta para a fonte usada (URL do models.dev ou a `models_url`).
- O resultado é persistido em `upstream_models`, `model_prices` (com `source_url` e `fetched_at`) e `model_sync_runs`. Modelos sem preço resolvido não são habilitados.
- Uma falha em um upstream (ou a indisponibilidade do models.dev sem preço inline) registra `model_sync_runs.status = 'error'` e **preserva o último snapshot bom**.
- O sync automático roda **uma vez por dia às 20:00** (8 da noite) e atualiza listas de modelos + preços: `CATALOG_SYNC_HOUR` (0-23, padrão `20`) e `CATALOG_SYNC_TIMEZONE` (nome IANA, padrão `America/Sao_Paulo`). No boot ele só roda na hora se o último horário agendado foi perdido (primeiro deploy ou API fora do ar às 20:00); senão espera o próximo slot. Para rodar manualmente:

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

## Estrutura

```
src/
  main.rs / lib.rs          bootstrap, router, CORS, healthz
  config.rs, state.rs       configuração e AppState (pool, HTTP, mailer, rate limit)
  auth/                     senha, sessão web, Google OIDC, OAuth PKCE, API keys
  web/                      páginas mínimas (login/cadastro/consentimento/retorno)
  models/                   registry, motor de preços, sync oficial dos upstreams
  credits/                  carteira, quota, holds, ledger
  billing/                  Stripe REST, Checkout, webhooks
  inference/                proxy dos 4 protocolos, parsers de uso, settlement
  account/, usage/          endpoints de conta, cota, ledger, API keys e uso
migrations/                 schema Postgres (aplicado no boot)
config/                     upstreams.toml (operacional) e credit_packs.json
docs/API.md                 contrato HTTP
tests/integration.rs        fluxos ponta a ponta com Postgres real + mocks
```
