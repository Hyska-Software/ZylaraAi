# ZylaraAI API — contrato HTTP

Base de produção: `https://api.zylara.dev` (site/console: `https://zylara.dev`).
Em dev: `http://localhost:8080`. Todas as respostas são JSON (exceto páginas HTML mínimas e streams SSE).
Boas práticas: cada requisição recebe um `x-request-id` (UUID) gerado pelo servidor e devolvido em toda resposta; o header é exposto no CORS. O `X-Request-Id` enviado pelo cliente é registrado apenas como `clientRequestId` em log sanitizado e **nunca** é usado como id de cobrança/uso.

## 1. Autenticação

### 1.1 Conta web (browser)

- `GET /login`, `POST /login`, `GET/POST /signup`, `POST /logout`, `GET /verify-email?token=…` (renderiza confirmação), `POST /verify-email` (consome o token), `GET/POST /forgot-password`, `GET/POST /reset-password`.
- Formulários de login/cadastro/recuperação/reset usam CSRF double-submit (`zyl_csrf`; `__Host-zyl_csrf` sob HTTPS) + validação de `Origin`/`Sec-Fetch-Site`.
- Cookie de sessão: `zyl_session` em dev e `__Host-zyl_session` sob HTTPS (`HttpOnly`, `SameSite=Lax`, `Secure`), hash SHA-256 no banco, 30 dias absolutos e 7 dias de inatividade. Em produção `__Host-` exige HTTPS, `Path=/` e sem `Domain`.
- **Google OIDC**: `GET /auth/google/start?return_to=/caminho` → `303` para o Google e grava cookie `HttpOnly` de binding + transação em `oauth_login_states`; `GET /auth/google/callback` exige o cookie de binding, consome o estado atomicamente, troca o code, valida o ID token via JWKS (`iss`, `aud`, `exp`, `nonce`, `email_verified`, `kid` exato) e cria/vincula a conta por e-mail verificado. `return_to` só aceita caminho relativo same-origin. Conta local não verificada com o mesmo e-mail não é vinculada.
- **Dados em repouso:** e-mail, nome, `stripe_customer_id`, subject OAuth e e-mails de identidade são cifrados com AES-256-GCM (AAD por campo/linha, keyring versionado). Buscas usam blind index HMAC-SHA-256; senhas usam Argon2id e tokens são armazenados apenas como hash. O backfill é feito por `backfill-encryption` antes de `migrations-manual/0006_drop_plaintext.sql`.

### 1.2 OAuth 2.0 do desktop (Authorization Code + PKCE S256)

Cliente público `zylara-desktop`. Redirect permitido: `http://127.0.0.1:<qualquer porta>/auth/callback` (ou `localhost`; sem query/fragmento).

1. `GET /oauth/authorize?client_id=zylara-desktop&redirect_uri=…&response_type=code&scope=…&state=…&code_challenge=…&code_challenge_method=S256`
   - sem sessão web → redireciona para `/login?return_to=…`;
   - com sessão → página de consentimento (CSRF derivado do cookie de sessão) → `POST /oauth/authorize` → `303` para `redirect_uri?code=…&state=…`.
2. `POST /oauth/token` (`application/x-www-form-urlencoded` ou JSON):
   - `grant_type=authorization_code` + `code`, `redirect_uri`, `client_id`, `code_verifier` → `{access_token, token_type:"Bearer", expires_in:900, refresh_token, scope}`.
   - `grant_type=refresh_token` + `refresh_token`, `client_id` → novo par; o refresh antigo é revogado e marcado com `replaced_by`.
   - Reutilizar um refresh já rotacionado/revogado revoga a família inteira e os access tokens emitidos nela → `400 {"error":"invalid_grant"}`.
3. `POST /oauth/revoke` (RFC 7009, form ou JSON) com `token=…` (aliases legados: `refresh_token`, `access_token`, `code`) revoga o token e, quando é um refresh token, toda a família de refresh e os access tokens emitidos nela. Resposta idempotente `200 {"revoked":true}`.
4. Tokens são bearer; recomendável usar DPoP/device binding em versões futuras do cliente desktop.

Escopos: `account:read account:write usage:read billing:read keys:read keys:write offline_access`. `scope` vazio é rejeitado com `invalid_scope` (não há concessão implícita de todos os escopos).
Access tokens são opacos (`zyl_at_…`), armazenados só como hash, com 15 min de validade.

### 1.3 API keys de inferência

Formato `zyl_sk_<prefixo_hex>_<segredo_base64url>`. O banco guarda prefixo, hash SHA-256, últimos 4 caracteres e escopos (`["inference"]`). A chave completa só é exibida na criação e expira em 365 dias (`expiresAt` na listagem; keys expiradas deixam de autenticar). Envie em `Authorization: Bearer zyl_sk_…` ou `x-api-key`; **não** é aceita API key em query string (`?key=`/`?api_key=` são ignorados).

## 2. Conta e uso (Bearer OAuth)

| Método | Rota | Escopo | Descrição |
| --- | --- | --- | --- |
| GET | `/v1/account/me` | account:read | Perfil: `{id,email,name,emailVerified,createdAt}` |
| GET | `/v1/account/overview` | account:read | Conta + créditos + cota + `apiKeyConfigured` + `billingConfigured` |
| PATCH | `/v1/account/quota` | account:write | `{monthlyLimitMicros: int\|null, lowBalanceThresholdMicros: int\|null}` → overview |
| GET | `/v1/account/credits/ledger?beforeId=&limit=` | account:read | Movimentos: `{items:[{id,kind,amountMicros,balanceAfterMicros,referenceType,referenceId,metadata,createdAt}], nextCursor}` |
| GET | `/v1/account/usage?from=&to=&model=&provider=&status=&cursor=&limit=` | usage:read | Histórico paginado (somente metadados/tokens/custo) |
| GET | `/v1/account/usage/summary?from=&to=&model=&provider=&status=&groupBy=day\|model\|provider` | usage:read | `{totals:{requests,failedRequests,inputTokens,cacheReadTokens,cacheWriteTokens,outputTokens,costMicros}, groups:[{key,…}], groupBy, from, to}` |
| GET | `/v1/account/api-keys` | keys:read | Lista chaves ativas mascaradas (inclui `expiresAt`) |
| POST | `/v1/account/api-keys` | keys:write | `{name}` → `201 {key:{…}, secret:"zyl_sk_…"}` (segredo uma única vez; validade 365 dias) |
| DELETE | `/v1/account/api-keys/{id}` | keys:write | Revoga a chave |

`overview`:
```json
{
  "account": {"id":"…","email":"…","name":"…","emailVerified":true,"createdAt":"…"},
  "credits": {"balanceMicros":10000000,"heldMicros":0,"availableMicros":10000000,"currency":"usd","lowBalance":false,"lowBalanceThresholdMicros":2000000},
  "quota": {"monthlyLimitMicros":null,"monthlySpentMicros":200,"monthlyHeldMicros":0,"monthlyRemainingMicros":null,"periodStart":"…","periodEnd":"…"},
  "apiKeyConfigured": true,
  "billingConfigured": true
}
```
Dinheiro é sempre inteiro em `micro-USD` (1 USD = 1.000.000). Datas de filtro aceitam RFC3339, `YYYY-MM-DD` ou epoch em ms; `to` é exclusivo quando é data pura. `groupBy=day` agrupa por dia UTC. Cursor de uso é opaco (base64url).

## 3. Billing (Bearer OAuth, `account:write`)

- `GET /v1/billing/packs` (escopo `billing:read`) → `{currency:"usd", packs:[{id,name,description,amountCents,creditsMicroUsd}]}`.
- `POST /v1/billing/checkout-sessions` `{packId}` → `{purchaseId, sessionId, url, packId, amountCents, creditsMicroUsd, currency}`. Cria/reutiliza o customer Stripe, cria uma `purchase` pendente e uma Checkout Session (`mode=payment`, metadata `user_id`/`pack_id`/`purchase_id`, `client_reference_id`, `automatic_tax` configurável). Abra `url` no navegador do sistema. Exige e-mail verificado.
- `POST /v1/billing/portal-sessions` → `{url}` do Billing Portal (requer customer existente).
- `GET /billing/success?session_id=…` e `GET /billing/cancel` são páginas HTML mínimas de retorno.

### Webhook Stripe

`POST /webhooks/stripe` — corpo bruto + header `Stripe-Signature: t=…,v1=…`; HMAC-SHA256 sobre `"{t}.{payload}"`, tolerância de 300 s, comparação em tempo constante. Sem segredo configurado → `503`; assinatura inválida → `400`. O evento é reivindicado com lease em `stripe_events` (`received`/`processing`/`processed`/`failed`): duplicatas processadas retornam 200, enquanto eventos não processados ou com lease expirado são reprocessados (crash-safe). Compra, saldo, ledger e status são atualizados na mesma transação com `SELECT … FOR UPDATE`; reembolsos/disputas concorrentes são serializados e limitados ao valor original.

- `checkout.session.completed`: se `payment_status == "paid"`, credita `credits_micro_usd` no ledger (`idempotency_key = purchase:<purchaseId>`) e marca a compra como paga; caso contrário guarda o `payment_intent` e aguarda.
- `checkout.session.async_payment_succeeded`: credita; `checkout.session.async_payment_failed`: marca `failed`.
- `charge.refunded`: calcula o delta de `amount_refunded`, reverte créditos proporcionalmente (arredondamento meio-para-cima) com chave `refund:<chargeId>:<amount_refunded>`; saldo pode ficar negativo e bloqueia novas requisições.
- `charge.dispute.created`: consulta o charge no Stripe se necessário, debita proporcionalmente (`dispute:<disputeId>`), marca `disputed`; `charge.dispute.closed` com `status=won` re-credita (`dispute_won:<disputeId>`), `lost` mantém o débito.
- `stripe_events` deduplica por `event_id`; o webhook responde `200` para duplicatas e `500` para falhas temporárias (Stripe reenvia).

## 4. Modelos e inferência

### `GET /v1/models` (API key)

Retorna apenas modelos habilitados com preço sincronizado:
```json
{
  "object": "list",
  "data": [{
    "id": "claude-opus-5-5", "name": "Claude Opus 5.5", "family": "claude",
    "protocols": ["anthropic"], "reasoning": true, "reasoningOptions": [{"type":"effort","values":["low","high"]}],
    "attachment": true, "modalities": {"input":["text","image","pdf"],"output":["text"]},
    "contextWindow": 200000, "maxOutput": 64000,
    "cost": {"input": 5.0, "output": 25.0, "cache_read": 0.5, "cache_write": 6.25},
    "description": null, "tags": [], "status": "stable", "upstreamProvider": "anthropic"
  }]
}
```
Cada modelo só aceita os protocolos listados em `protocols`. O id público é o id retornado pela API; o gateway mapeia para `upstream_model` internamente. Se o catálogo nunca foi sincronizado → `503 {"error":{"code":"catalog_not_ready",…}}`.

A lista de modelos (disponibilidade) vem da API oficial de modelos de cada upstream; preços e capacidades vêm do catálogo público **models.dev** — o mesmo usado pelo app para os provedores — com fallback para `cost`/`pricing` inline da resposta oficial. Um modelo só aparece quando tem preço resolvido.

### Rotas de inferência (API key, streaming SSE e não-streaming)

| Protocolo | Rota | Observações |
| --- | --- | --- |
| `openai-chat` | `POST /v1/chat/completions` | Em streaming o gateway injeta `stream_options.include_usage=true`; corpo é repassado com `model` e limite de saída ajustados |
| `openai-responses` | `POST /v1/responses` | `max_output_tokens` limitado ao saldo; usage em `response.completed` |
| `anthropic` | `POST /v1/messages` | `max_tokens` limitado (respeitando `thinking.budget_tokens`); upstream recebe `x-api-key` + `anthropic-version` |
| `google` | `POST /v1beta/models/{model}:streamGenerateContent` e `:generateContent` | `model` vem do path; upstream recebe `x-goog-api-key`; streaming força `?alt=sse` |

O cliente envia o corpo no protocolo nativo; o gateway escolhe o upstream pelo modelo, valida o protocolo, reserva créditos e repassa o stream **sem alterar os eventos**. O uso é extraído por um tee:

- OpenAI Chat: `usage.prompt_tokens` (inclui `prompt_tokens_details.cached_tokens`/`prompt_cache_hit_tokens`), `completion_tokens`.
- Responses: `response.usage.input_tokens` / `output_tokens` / `input_tokens_details.cached_tokens`.
- Anthropic: `message_start.message.usage` (input, cache_creation, cache_read) + `message_delta.usage.output_tokens` (cumulativo).
- Google: `usageMetadata` (prompt, cached, candidates + thoughts).

Se o upstream terminar sem usage, o gateway estima (input estimado + bytes do stream / 4) e marca `usage_estimated=true`. Desconexão do cliente cancela o upstream e liquida com o uso parcial/estimado; o hold nunca fica pendurado.

### Preflight, hold e liquidação

1. `estimativa de input` conservadora (texto/3; imagem/PDF = 1.600 tokens fixos).
2. `spendable = min(balance - holds, monthly_limit - monthly_spent - monthly_holds)`.
3. `plan_request` calcula o limite de saída máximo que o saldo cobre, respeitando o mínimo (orçamento de thinking + 1 no Anthropic; `thinkingBudget` no Google). Se o mínimo não couber → `402` (`insufficient_credits` ou `quota_exceeded`).
4. Transação com lock da carteira cria o hold (`credit_holds`, TTL `HOLD_TTL_SECS`, padrão 35 min).
5. Na liquidação, o custo real é calculado pelo `price_snapshot` (tiers por contexto aplicados quando `input + cache_read + cache_write > size`), o hold é capturado, a carteira é debitada e `usage_records` + `credit_ledger` (`idempotency_key = usage:<requestId>`) são gravados na mesma transação. Repetir a liquidação não cobra duas vezes.
6. O custo é registrado em `micro-USD` com arredondamento meio-para-cima; o saldo pode ficar levemente negativo se o custo real exceder o hold (p.ex. estimativa de input menor que o real), e novas requisições ficam bloqueadas até recarregar.

### Erros

Cada rota usa o envelope do seu protocolo, sempre com um código estável:

- OpenAI: `{"error":{"message":"…","type":"<code>","code":"<code>","param":null,"details"?:…}}`
- Anthropic: `{"type":"error","error":{"type":"<code>","code":"<code>","message":"…","details"?:…}}`
- Google: `{"error":{"code":<http>,"message":"…","status":"<code>","details"?:…}}`

Códigos: `invalid_api_key` (401), `insufficient_credits` (402, `details.requiredMicros/availableMicros`), `quota_exceeded` (402, `details.resetAt`), `invalid_request`/`bad_request` (400), `protocol_not_supported` (400), `model_not_found` (404), `model_unavailable` (404/503), `catalog_not_ready` (503), `rate_limited` (429), `request_too_large` (413), `upstream_unavailable` (502/504). Erros 4xx/5xx do upstream antes do stream liberam o hold e não custam créditos.

Limites: corpo de inferência até 25 MB; rate limit compartilhado em Postgres por API key (`INFERENCE_RPM`, padrão 120/min; `/v1/models` tem limite mais folgado), limite de concorrência (`INFERENCE_CONCURRENCY`, padrão 64), timeout total de resposta não-stream (`NON_STREAMING_TIMEOUT_SECS`, padrão 120 s) e limite de 32 MB para respostas não-stream. Logs (console e `active_logs`) são estruturados e sanitizados: registram request id, método, path sem query string, status, latência, ator (`userId`/`apiKeyId`), `errorCode`, upstream/modelo e metadados de uso; IP e User-Agent só como hash. Nunca registram prompts, respostas, corpos, cookies, headers de autorização, query strings sensíveis, e-mails nem chaves; mensagens são redigidas/truncadas. `active_logs` tem retenção configurável (`ACTIVE_LOG_RETENTION_DAYS`, padrão 30 dias) e limpeza horária. Respostas sensíveis usam `Cache-Control: no-store`; páginas HTML enviam CSP, `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy: no-referrer` e HSTS sob HTTPS.

## 5. Health

`GET /healthz` — público, sem autenticação, somente leitura, sem parâmetros de entrada e sem efeitos colaterais. Retorna JSON (camelCase) com uma allowlist de dados de saúde:

```json
{
  "status": "ok",
  "service": "zylara-api",
  "version": "0.1.0",
  "environment": "production",
  "timestamp": "2026-01-01T12:00:00Z",
  "startedAt": "2026-01-01T10:00:00Z",
  "uptimeSeconds": 7200,
  "db": "ok",
  "checks": {
    "database": {"status": "ok", "latencyMs": 1, "pool": {"size": 10, "idle": 9, "max": 10}},
    "migrations": {"status": "ok"},
    "catalog": {"status": "ok", "modelsEnabled": 42, "modelsPriced": 42},
    "sync": {
      "status": "ok",
      "catalog": {"status": "ok", "lastRunStatus": "ok", "lastFinishedAt": "…", "lastSuccessAt": "…"},
      "prices": {"status": "ok", "lastRunStatus": "ok", "lastFinishedAt": "…", "lastSuccessAt": "…"}
    },
    "cleanup": {"status": "ok", "lastRunAt": "…"},
    "inference": {"status": "ok", "availableSlots": 64, "concurrencyLimit": 64}
  }
}
```

- `status` geral: `ok` ou `degraded`. HTTP `200` para `ok`/`degraded`; **HTTP `503` somente** quando `checks.database.status != "ok"` ou `checks.migrations.status != "ok"` (nesse caso `status:"degraded"` e `db:"unavailable"`).
- Checks: `database` (`ok|unavailable` + latência e pool), `migrations` (`ok|pending|unavailable`), `catalog` (`ok|not_ready|unavailable` + contagens), `sync.catalog`/`sync.prices` (`ok|failed|stale|never|unavailable`; `stale` após 36 h sem sucesso), `cleanup` (`ok|pending|degraded`; `degraded` se falhou ou está sem execução há mais de 2 h), `inference` (`ok` + slots disponíveis/limite).
- `status` geral fica `degraded` para banco/migrations fora de `ok`, catálogo `not_ready`/`unavailable`, sync `degraded`/`unavailable` ou cleanup `degraded`; `never`/`pending` são neutros (primeiro boot/sem upstreams).
- Segurança do endpoint público: ignora query string, corpo e cookies; sem autenticação; apenas checks internos read-only (sem chamadas a Stripe/Google/SMTP/upstreams); timeout total de 2 s; cache interno de 2 s; rate limit por IP (hash) `HEALTH_RPM` (padrão 120/min; `0` desativa; excedeu → `429` + `Retry-After`); `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow` e os headers de segurança globais. Nunca devolve mensagens de erro, SQL, DSN, variáveis de ambiente, segredos, URLs internas, flags de configuração ou dados de usuários — detalhes ficam somente nos logs/`active_logs`.
- Compatibilidade: mantém `status` e `db`; `status` pode ser `degraded` também por catálogo/sync/cleanup (consumidores devem usar o HTTP status + `checks`).
