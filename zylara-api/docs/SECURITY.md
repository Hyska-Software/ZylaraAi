# Segurança operacional do zylara-api

Este documento complementa `docs/API.md` e `README.md` com o modelo de retenção,
rotação de chaves, resposta a incidentes e checklist de produção.

## 1. Dados armazenados e criptografia

- **Cifrados com AES-256-GCM**: `users.email_enc`, `users.name_enc`,
  `users.stripe_customer_id_enc`, `user_identities.email_enc`,
  `oauth_login_states.code_verifier_enc`.
- **Blind index HMAC-SHA-256** (não reversível): `users.email_hash`,
  `user_identities.subject_hash`, `users.stripe_customer_hash`,
  `purchases.stripe_checkout_session_hash`,
  `purchases.stripe_payment_intent_hash`.
- **Somente hash**: senhas (Argon2id), tokens de sessão/OAuth/e-mail (SHA-256),
  API keys (SHA-256 + prefixo + últimos 4).
- **Nunca persistidos**: prompts, respostas de inferência, streams, cabeçalhos
  de autorização, chaves de API em texto plano, dados de cartão (Stripe Checkout
  hospedado).
- **Logs operacionais (`active_logs`)**: o console e o Postgres recebem eventos
  estruturados sanitizados (request id, método, path sem query, status, latência,
  ator, `error_code`, upstream/modelo e metadados de uso). Nunca são persistidos
  prompts, respostas, corpos, cookies, headers de autorização, query strings,
  e-mails, tokens ou API keys; IP e User-Agent só como hash e segredos
  conhecidos são redigidos/truncados antes de console e banco.
- **Metadados**: uso guarda modelo, tokens, custo, latência e status; ledger
  guarda valores, referências e metadados operacionais sem IDs Stripe em claro.

O keyring aceita múltiplas chaves (`DATA_ENCRYPTION_KEYS`) e uma chave ativa
(`DATA_ENCRYPTION_ACTIVE_KEY_ID`). Valores antigos continuam legíveis pelas
chaves anteriores; rotação = adicionar nova chave, trocar a ativa, re-encryptar
os campos (ou aguardar reescrita) e remover a chave antiga só depois de
confirmar que não há ciphertexts usando-a (prefixo `v1:<key_id>:`).

## 2. Retenção

| Dado | Vida útil | Limpeza |
| --- | --- | --- |
| `browser_sessions` | 30 dias absolutos, 7 dias de inatividade | `cleanup_security_tables` (1×/h) após expiração + 7 dias |
| `oauth_login_states` | 10 minutos | diária, após expiração + 1 dia |
| `oauth_codes` | 5 minutos | diária, após expiração + 1 dia |
| `email_tokens` | verificação 24 h; reset 1 h | após expiração + 7 dias |
| `rate_limit_buckets` | janela corrente | a cada hora |
| `oauth_access_tokens` | 15 minutos | expiração lógica; linha permanece para auditoria |
| `oauth_refresh_tokens` | 30 dias deslizantes por rotação | revogação lógica; família revogada em reuso/revoke/reset |
| `api_keys` | 365 dias | revogação lógica; `expires_at` impede uso |
| `usage_records`, `credit_ledger` | obrigação financeira/contratual | não apagar automaticamente; anonimizar apenas se exigido legalmente |
| `security_audit_log` | 1 ano (recomendado) | política do operador; IP/User-Agent apenas como hash |
| `active_logs` | `ACTIVE_LOG_RETENTION_DAYS` (padrão 30 dias) | `cleanup_active_logs` horário por `occurred_at`; sem corpos/segredos, IP/UA como hash |
| `stripe_events` | 180 dias (recomendado) | após processado; nunca apagar eventos `processing`/`failed` sem investigação |

Não há endpoint de exclusão/exportação de conta nesta versão; solicitações LGPD
devem ser tratadas pelo operador com backup e trilha de auditoria.

## 3. Produção: checklist de cutover

1. Backup verificado do Postgres (e teste de restauração).
2. `APP_ENV=production`; URLs públicas/Google/Stripe/upstreams/models.dev em
   HTTPS; `DATABASE_URL` com `sslmode=verify-full`; SMTP `starttls`/`tls`.
3. `DATA_ENCRYPTION_KEYS`, `DATA_ENCRYPTION_ACTIVE_KEY_ID` e `BLIND_INDEX_KEY`
   injetados por KMS/secret manager (nunca no banco ou no Git).
4. `TRUSTED_PROXY_CIDRS` apenas com os proxies reversos reais; proxy configurado
   para redigir query strings (`token`, `code`, `key`, `api_key`).
5. Deploy: migrations `0004_security.sql` e `0005_api_key_expiry.sql` rodam no
   boot. Executar `cargo run --bin backfill-encryption`, depois
   `cargo run --bin backfill-encryption -- --verify` e confirmar zero pendências.
6. Aplicar manualmente `migrations-manual/0006_drop_plaintext.sql` e confirmar
   que login, webhook, checkout, ledger e inferência continuam funcionando.
7. Configurar alertas para: picos de `401`/`429`, falhas de webhook,
   `status='failed'` em `stripe_events`, preços anômalos no sync, erros de
   decriptação e crescimento de `security_audit_log`.
8. Remover chaves de desenvolvimento e credenciais padrão do ambiente.
9. `GET /healthz` é público por design: monitore status HTTP/`checks`, mantenha
   `HEALTH_RPM` (padrão 120/min por IP) e não coloque segredos em respostas;
   detalhes de falha ficam nos logs e em `active_logs` (retenção padrão 30 dias).

## 4. Rotação de segredos

- **Chaves de campo**: adicionar novo `key_id` ao keyring, definir
  `DATA_ENCRYPTION_ACTIVE_KEY_ID`, re-encryptar os campos sob demanda, verificar
  ausência de `v1:<old_key_id>:` e remover a chave antiga.
- **BLIND_INDEX_KEY**: trocar exige recalcular os índices cegos e migrar as
  buscas em janela de manutenção; não rotacionar sem plano de reindexação.
- **Stripe/Google/upstream/SMTP**: rotacionar no provedor e no secret manager,
  reiniciar a API e revogar credenciais antigas.
- **Tokens de sessão/OAuth/API keys**: revogar via reset de senha, família OAuth
  ou exclusão de API key; após incidente, revogar todas as chaves e sessões do
  usuário.

## 5. Resposta a incidentes

1. Isolar a instância comprometida e preservar logs/auditoria.
2. Rotacionar segredos de infraestrutura e chaves de criptografia se houver
   suspeita de acesso ao banco/backup.
3. Revogar sessões/refresh families/API keys afetados; forçar reset de senha.
4. Avaliar exposição de dados (campos cifrados vs. metadados) e notificar
   conforme LGPD/contratos.
5. Corrigir a causa, adicionar teste de regressão e revisar o checklist acima.

## 6. Itens fora do escopo desta versão

- DPoP/device binding para tokens do cliente desktop (bearer continua sendo o
  padrão; documentado como evolução recomendada).
- MFA/passkeys e gerenciamento de sessões/consentimentos pelo usuário final.
- Endpoints de exportação/exclusão de conta.
