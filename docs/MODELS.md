# Models & Providers

Supported providers: **OpenCode Go** (subscription), **OpenCode Zen** (pay-as-you-go
from the OpenCode Console), **OpenAI** (ChatGPT plan via "Sign in with ChatGPT" or a
platform API key), **Anthropic** (official API, API key) and external agents via
**ACP** (Agent Client Protocol). Go/Zen expose the same
gateway with different bases:

| Provider | Base URL | Authentication |
| --- | --- | --- |
| OpenCode Go | `https://opencode.ai/inference/go` | Console API key with a Go/Go Plus subscription |
| OpenCode Zen | `https://opencode.ai/inference` | Console API key with credits |
| OpenAI | `https://api.openai.com/v1` | OAuth "Sign in with ChatGPT" (plan) **or** API key `sk-…` |
| Anthropic | `https://api.anthropic.com/v1` | `sk-ant-…` API key from the Claude Console (pay-as-you-go) |

### ACP agents — Registry and manual addition

`Settings › Providers › ACP agents` shows the official catalog
`https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json`. Installing a binary
verifies the `sha256` before extracting and requires explicit command/args/env;
`npx`/`uvx` distributions use the local manager and ask for consent before the first
launch. Installed agents and manually added agents are trusted from the start,
with **File access**, **Terminal access** and **Interactive requests** enabled;
the agent panel lets you disable any option.

ACP agents appear in the **same selector** as the other providers. Their models are
discovered in `session/new` via `configOptions` with `category: "model"` and cached in
`acp_models`; before each prompt the adapter sends `session/set_config_option` with the
chosen model. If the agent exposes no options, it contributes an "Agent default"
entry. Authentication belongs to the agent (`authMethods`: `agent` or `terminal`),
and no ACP login token is sent to the renderer. Identity: `acp__<registry-id>`.
Details in `docs/goals/acp-providers/PLAN.md` and in the
[official Registry documentation](https://agentclientprotocol.com/get-started/registry).

Required/recommended headers (Go/Zen):

```
Authorization: Bearer <OPENCODE_API_KEY>
Content-Type: application/json
User-Agent: Zylara/<versão>
x-opencode-session: <id estável da conversa>
```

`x-opencode-session` is sent **only** to OpenCode providers; the OpenAI provider
does not receive internal ChatGPT/Codex headers. A provider's static headers
(without a credential) live in `ProviderInfo.headers` in the catalog and are
sent on every request (inference, model listing and validation).

## OpenAI — "ChatGPT plan usage" (Sign in with ChatGPT)

Official path for open-source/local apps
(`https://developers.openai.com/siwc/token-sharing-open-source/`). The app is a
public client: dynamic registration (`client_id=dynamic_agent_client`) + stable
host id (`ext_agent_host_id`), PKCE S256, `state` and `nonce`.

| Item | Value |
| --- | --- |
| Authorize | `https://auth.openai.com/api/accounts/authorize` |
| Token/refresh/revoke | `https://auth.openai.com/api/accounts/oauth/{token,revoke}` (form) |
| Discovery/JWKS | `https://auth.openai.com/.well-known/openid-configuration`, `…/jwks.json` |
| Scopes | `openid profile email offline_access resource.invoke chatgpt.tokens.use.direct` |
| `resource` | `https://api.openai.com/v1` |
| Callback | `http://127.0.0.1:<porta>/auth/callback` (only the port varies) |
| Inference | `POST https://api.openai.com/v1/responses` |
| Models | `GET https://api.openai.com/v1/models` (per-account list, `visibility:"list"`) |

Lifecycle: 1 h access token; 30-day **rotating** refresh token (single-flight
refresh, persisted atomically). The ID token is verified via JWKS
(iss/aud/exp/nonce) and the `sub` is the identity; on reauthorization the `sub` and
`client_id` must match the saved registration. Sign-out revokes the refresh token
(keeping the account/`client_id` mapping for the next login). No token crosses
the IPC; the renderer receives only email, masked ids, scopes and expiration.

Plan request profile (`RequestProfile::ChatgptPlan`): `store:false`,
`stream:true`, no `max_output_tokens`, `temperature`, `top_p`, `metadata`,
`previous_response_id`, etc.; Zylara tools are client function tools;
`include:["reasoning.encrypted_content"]` allows reasoning replay. The
`Standard` profile (API key) keeps the full body.

**System prompt as a developer message (GPT-6.2+).** Both profiles send the
stable system prompt as the first `role:"developer"` item of `input` (history
`system` messages become developer items in place); top-level `instructions`
is not sent. Per the official prompt-caching guide, models starting with GPT-6.2
(Astra and Sol) append top-level `instructions` after `input`, beyond eligible
cache breakpoints, and bill those tokens at the uncached input rate on every
request. In the initial developer block the prompt is covered by implicit
caching (cache read 0.05× on GPT-6.3 Astra). `prompt_cache_key` is not needed
on GPT-5.6+ (routing is automatic); the plan route does not send it.

**Reasoning defaults.** `Settings.reasoning_default` defaults to `max` (the
factory default; `auto` remains a valid preference and lets the provider decide
— GPT-6.3 Astra then uses `medium` when `reasoning.effort` is omitted).
`reasoning.summary: "detailed"` is opt-in (`Settings.reasoning_summary`,
default `auto` omits the field): the summary is billed output and is replayed
as input. Compaction summaries never inherit the turn's effort (`Off` when the
model lists `none`, otherwise `low`).

In **Settings › Providers › OpenAI (ChatGPT)**, the **ChatGPT plan context window**
preference sets 248k (default) or 512k. It only affects the local effective window
for turns with the `ChatgptPlan` profile, used by history budgeting, the meter and
automatic compaction; API key and other providers keep the catalog context. The
effective window is capped by the catalog window, and an unset/`null` value resolves
to 248k: the catalog window for GPT-6.3 Astra is 1.05M, but requests above 272k pay
the long-context price tier and the official model guide documents 272k as the
default context in Codex (up to 872k via config). The choice is not sent in the
request and neither changes nor guarantees the model's real capacity on the server.
If the account/model remote limit is lower, the provider can still reject the request
and the existing overflow handling still applies.

Plan errors come in `error.code` (`subscription_sharing_usage_limit_exceeded`,
`…_user_not_eligible`, `…_unsupported_capability`, …) and are mapped to
`TurnEvent::Error.code`/`hint`, with a "Manage usage" CTA
(`https://chatgpt.com/settings/usage`). The 5 h limit is shared across apps
(Plus); Pro does not have that window; app-specific limits may also apply —
which is why the UI never invents a percentage/reset.

> Do not use the Codex CLI internal OAuth/backend (`chatgpt.com/backend-api`): it is not
> documented for third parties and contradicts the official docs/ToS. See
> `docs/research/openai-oauth.md`.

## Anthropic — official direct API (API key)

The supported path for third-party apps. There is **no** subscription OAuth: the
Claude Code login is internal to Anthropic and the Agent SDK docs forbid offering
claude.ai login/plan limits in third-party apps without prior approval. Zylara
uses the official API billed per token on the user's account:

| Item | Value |
| --- | --- |
| Base URL | `https://api.anthropic.com/v1` |
| Messages | `POST /v1/messages` (SSE with `stream: true`) |
| Models | `GET /v1/models` (account list; `after_id`/`has_more`/`last_id` pagination) |
| Auth | `Authorization: Bearer <ANTHROPIC_API_KEY>` (`x-api-key` is Anthropic's legacy fallback, not used) |
| Version | `anthropic-version: 2026-10-21` (required; catalog static header) |
| Key | `ANTHROPIC_API_KEY` (env) or pasted in Settings → Providers (`sk-ant-…`) |
| Console | `https://platform.claude.com/settings/keys` |

Catalog configuration (`data/catalog.json`, provider `anthropic`):
`endpoints: { "anthropic": "/messages", "models": "/models" }`, implicit `auth`
`api-key` (`standard` profile) and `headers: { "anthropic-version": "2026-10-21" }`.
The same header applies to inference, listing and "Test connection"; changing the
version is just a matter of editing the JSON (no recompiling). **When you save the
API key, the app fetches the account list automatically** (`refresh_provider_models`
→ `GET /v1/models`), so the account's models and metadata appear in the selector
without manual action; the embedded catalog remains available as an offline
fallback. "Test connection" only validates the credential; the **Settings ›
Providers › Refresh catalog** action (also in the command palette) repeats the fetch
for all configured providers and swaps the selector list immediately.

The same section offers **Refresh on app open** (`catalogAutoRefresh`, on by
default). With the option active, the renderer calls `refresh_catalog_if_due` ~3 s
after boot; the backend returns the catalog without network when the preference is
off or when there has already been an automatic attempt in the last 10 minutes
(`CATALOG_AUTO_REFRESH_INTERVAL_MS`). The attempt timestamp lives in
`models-cache.json` (`lastAutoRefreshAt`), so opening the app twice within 5
minutes refreshes only once — even when the attempt fails. Manual and automatic
refresh share a lock and never run in parallel.

Model seed (dateless IDs from the 4.6+ generation, Claude line): Fable 5/5.1,
Opus 4.5–5.5, Sonnet 4.5–5.5, Haiku 4.5/5.5. Prices and limits come from models.dev
(e.g. Sonnet 5.5 at $2/$10 per MTok, 1M context). Dated snapshots
(`claude-…-20251001`) do not enter the seed: when the account lists them, they appear
as `estimated` with capabilities read from `/v1/models` (`max_input_tokens`,
`max_tokens`, `capabilities.effort/thinking/image_input/pdf_input`). `retired` models
are filtered out; `deprecated` ones remain listed.

Request behavior: the profile is `standard`, with no beta headers. `temperature`
is not sent for the Claude family (the harness already omits it; the 2026-10-21 API
removed the parameter). Reasoning follows the `anthropic` protocol table below
(`adaptive` + `output_config.effort` for models with effort; `enabled` +
`budget_tokens` ≥1024 for those with budget only).

## Additional providers (API key, "See more providers")

In addition to the curated providers (Go, Zen, ZylaraAI, OpenAI, Anthropic, Gemini and
xAI), the catalog embeds 20 API key providers that speak the `openai-chat` protocol
with Bearer. They do not appear under **Popular providers**: they live in
**Settings › Providers › See more providers**, grouped by the catalog `category`
(`lab`, `aggregator`, `host`) and filterable via the modal search. None of them
requires new transport code — all reuse the `openai-chat` adapter.

xAI (Grok) uses the same API-key contract (`https://api.x.ai/v1`, `XAI_API_KEY`,
`openai-chat` + `/models`) but is curated like Gemini: it lives under **Popular
providers**, is always offered by the model selector, and carries no `category` in
the catalog.

| Provider | Base URL | `env` | Group |
| --- | --- | --- | --- |
| DeepSeek | `https://api.deepseek.com` | `DEEPSEEK_API_KEY` | lab |
| Mistral | `https://api.mistral.ai/v1` | `MISTRAL_API_KEY` | lab |
| Moonshot (Kimi) | `https://api.moonshot.ai/v1` | `MOONSHOT_API_KEY` | lab |
| Z.AI (GLM) | `https://api.z.ai/api/coding/paas/v4` | `ZAI_API_KEY` | lab |
| MiniMax | `https://api.minimax.io/v1` | `MINIMAX_API_KEY` | lab |
| Inception (Mercury) | `https://api.inceptionlabs.ai/v1` | `INCEPTION_API_KEY` | lab |
| StepFun | `https://api.stepfun.ai/v1` | `STEPFUN_API_KEY` | lab |
| OpenRouter | `https://openrouter.ai/api/v1` | `OPENROUTER_API_KEY` | aggregator |
| Vercel AI Gateway | `https://ai-gateway.vercel.sh/v1` | `AI_GATEWAY_API_KEY` | aggregator |
| Groq | `https://api.groq.com/openai/v1` | `GROQ_API_KEY` | host |
| Together AI | `https://api.together.xyz/v1` | `TOGETHER_API_KEY` | host |
| Fireworks AI | `https://api.fireworks.ai/inference/v1` | `FIREWORKS_API_KEY` | host |
| Cerebras | `https://api.cerebras.ai/v1` | `CEREBRAS_API_KEY` | host |
| NVIDIA NIM | `https://integrate.api.nvidia.com/v1` | `NVIDIA_API_KEY` | host |
| DeepInfra | `https://api.deepinfra.com/v1/openai` | `DEEPINFRA_API_KEY` | host |
| SiliconFlow | `https://api.siliconflow.com/v1` | `SILICONFLOW_API_KEY` | host |
| SambaNova | `https://api.sambanova.ai/v1` | `SAMBANOVA_API_KEY` | host |
| Scaleway | `https://api.scaleway.ai/v1` | `SCW_SECRET_KEY` | host |
| Novita AI | `https://api.novita.ai/openai/v1` | `NOVITA_API_KEY` | host |
| Venice AI | `https://api.venice.ai/api/v1` | `VENICE_API_KEY` | host |

Contract for each entry (`data/catalog.json`):

- `endpoints`: `openai-chat: "/chat/completions"` + `models: "/models"`. The second
  is what **Test connection** (`validate_provider`) and **Refresh models**
  (`refresh_catalog`) use — a provider without `models` is skipped in the refresh
  (`commands/models.rs`).
- `models`: seed generated from the models.dev bucket (max. 20 per provider, text
  output only); `defaultModelId` is the latest stable model with a price.
- `cache: null`: prompt cache capabilities unknown until
  `node scripts/probe-cache.mjs` runs (the request does not send unsupported
  directives).
- `category`: modal group (`lab`/`aggregator`/`host`); curated, custom and plugin
  providers have no category and never enter this list.

To add another API key provider:

1. Add the entry in `scripts/provider-seeds.mjs` (`id`, `baseUrl`,
   `consoleUrl`, `docsUrl`, `authEnv`, `mdProviderId`, `category` — or
   `curated: true` and no `category` to pin it under **Popular providers**).
2. `node scripts/build-catalog.mjs` (or `--provider <id>` to regenerate only it)
   and check the model count printed at the end.
3. Add `providers.description.<id>` to the three locales
   (`src/locales/{en,pt-BR,es}/settings.json`) and, if there is a mark on LobeHub, the
   glyph in `src/lib/providerIcons.ts` + `providerIconAssets.ts`.
4. `pnpm test:scripts`, `pnpm test`, `cargo test --lib`.

Outside this set are the providers that require OAuth/subscription
(Copilot, Cursor, Kimi Code, Codex, Gemini CLI, Z.AI coding plan…), a new
transport (Bedrock Converse, Vertex ADC, hosted agents) and the local engines
(Ollama, LM Studio, vLLM), which need a "no credential" path in the UI.

## Switching model/provider mid-conversation (Code and Agents)

**Code layout** sessions (native or shared from Chat) and **Agents** layout
conversations can switch model/provider between turns. Chat keeps the lock after
the first send. Rules:

- The switch applies **between turns**: during streaming the selector is locked
  (the model is resolved at the start of the turn) and the backend refuses the
  change with an active turn (`MODEL_LOCKED`).
- In an **already started Code session**, the pair is persisted on the conversation
  (`set_conversation_model`) without changing `Settings.defaultProvider/defaultModel`;
  the next turn, goal rounds and reopening use the new route. In an **already started
  Agent conversation**, the pair is also persisted only in that conversation and does
  not change the persona's default model; new threads always use the route configured
  on the agent, regardless of the global selection or other conversations. In an empty
  agent thread, choosing the model still updates the persona and syncs the empty
  thread. For a new/empty Code session, the choice keeps the previous behavior and
  updates the default for the next conversations.
- Each response stores the model that produced it. When assembling the history for a
  turn with another model/provider, older assistant messages fall back to the
  **neutral fallback** (text + tool calls + tool results), with no raw replay of
  `provider_state` from another route — the verbatim payload of another protocol is
  invalid. No content is lost; reasoning signed by another model is no longer
  resent.
- **Cache cost**: the route is part of the cache domain, so the switch resets the
  cacheable prefix of that turn (new epoch in `harness/cache/epoch.rs`, reason
  `model_switch`). The context meter shows "Model or provider changed"; the hit
  rate climbs again in the following turns.
- The transcript marks the switch point with a "Model changed to …" divider; each
  response footer still shows the name of the model that generated it.
- Settings › Model and context never changes an already started session — it edits
  only the default for the next Chat/Code conversations. A persona's default model
  is edited by the selector of an empty thread or by the agent editor.

## Prompt cache

Cache is measured per wire request and shown in real time in the context
meter (Code: context ring + `cache NN%` badge; Chat: cache-first chip in the
composer). The definition is `cache_read / (cache_read + cache_write + uncached)`
from the `usage` reported by the provider; without a report, it shows `—`. The full
plan (phases, 98–99% SLO, diagnosis and evidence) is in
**`docs/goals/prompt-cache/PLAN.md`**; the per-provider research (minimums, TTL,
breakpoints, OpenCode and DeepSeek Harness) in
**`docs/research/prompt-caching.md`**.

| Protocol | Mechanism | Implementation in Zylara |
| --- | --- | --- |
| `anthropic` | explicit (`cache_control` on tools/system/messages, up to 4 breakpoints, TTL 5m/1h) | `system` in blocks + 3 breakpoints and 1h TTL (`Settings.cache.anthropicTtl`); reads `cache_creation_input_tokens` |
| `openai-responses` / `openai-chat` | automatic by prefix + `prompt_cache_key` (≤64), retention/TTL | stable hash key per conversation/route/model/prompt version; retention when the route supports it (ChatGPT-plan profile only after probe) |
| OpenCode gateways | routing/cache by `x-opencode-session` + `usage.opencode.tokens` block | stable session id per conversation; reads `cache_read`/`cache_write_5m`/`cache_write_1h` |
| `google` | implicit (and explicit only if supported) | stable prefix, reads `cachedContentTokenCount`, "provider policy" class for the Gemini 4 2,050-token rule |
| hybrids via openai-chat | automatic; DeepSeek on disk | reads `prompt_cache_hit_tokens`/`prompt_cache_miss_tokens` |

## Protocols per model (Go — verified on 2026-10-23)

| Model | Primary protocol | Alternatives |
| --- | --- | --- |
| deepseek-v4.1-flash, deepseek-v4-pro | openai-chat | — |
| glm-5.1 / 5.2 / 5.3 / 5.3-flash | openai-chat | — |
| kimi-k2.6, kimi-k2.7-code | openai-chat | — |
| kimi-k3, kimi-k3.1-pro | anthropic | openai-chat |
| minimax-m2.5 / m2.7 / m3 / m3.1-flash | anthropic | openai-chat |
| qwen3.6-plus, qwen3.7-max, qwen3.7-plus, qwen3.8-max, qwen3.8-flash | openai-chat | — (qwen3.8-max also accepts anthropic) |
| mimo-v2.5, mimo-v2.6-flash, mimo-v2.6-pro | openai-chat | — |
| longcat-2.0, step-5-preview, hy3, hy4-preview, omen-alpha, beam-free | openai-chat | — |
| gpt-5.6-luna, gpt-6-luna | openai-responses | — |
| grok-4.6, grok-4.7, muse-spark-1.2/1.3-contributor | openai-responses | — |
| claude-haiku-5-5 | anthropic | — |
| gemini-4-argon-contributor | google | — |
| mimo-v2.5-pro | — | unavailable on the gateway ("Unsupported model") |

The catalog (`data/catalog.json`) is generated with this data; new models enter by
family heuristic until a new probe.

## Thinking mode

The UI shows controls only if the model's `reasoningOptions` contains `toggle`,
`effort` or `budget_tokens`.

### openai-chat
| Action | Parameter | Notes |
| --- | --- | --- |
| effort | `reasoning_effort: "low" \| "high" \| "max"` | GLM, DeepSeek, Qwen, Kimi accept it |
| turn off | `thinking: {"type":"disabled"}` | GLM 5.x is thinking-only → 400; the adapter resends without the parameter |
| turn on (toggle) | `thinking: {"type":"enabled"}` | Kimi accepts it, but reasoning is not exposed in the stream |

#### `reasoning_content` replay (documented contract)

The adapter resends reasoning **per family**, not per provider; `reasoning: Off`
disables the replay. Official sources:

| Family | Rule | Source |
| --- | --- | --- |
| deepseek | With `tools`, `reasoning_content` in **all** assistant turns (empty string when there was no CoT); without `tools`, only when present | https://api-docs.deepseek.com/guides/thinking_mode/ |
| kimi | Resend the complete assistant message, including `reasoning_content` | https://platform.kimi.ai/docs/guide/use-thinking-models |
| glm | Preserved Thinking: `reasoning_content` + `thinking: {type:"enabled", clear_thinking:false}`; Interleaved Thinking preserves the blocks along with the tool results | https://docs.z.ai/guides/capabilities/thinking-mode |
| qwen | `reasoning_content` + `preserve_thinking: true` for multi-turn; return the CoT together with the tool results | https://docs.qwencloud.com/developer-guides/text-generation/thinking · https://docs.qwencloud.com/developer-guides/tool-calling/function-calling |
| minimax | Resend the complete response (including `reasoning_content`) to keep Interleaved Thinking | https://platform.minimax.io/docs/guides/text-m3-function-call |
| mimo | Keep all previous `reasoning_content` in the message array | https://mimo.mi.com/docs/en-US/quick-start/faq/api-integration |
| hy (Hunyuan) | `reasoning_content` filled back in as it came in multi-turn | https://intl.cloud.tencent.com/document/product/1300/82345 |

Without a documented `reasoning_content`, the field is **not** sent: official OpenAI
Chat, Mistral (reasoning in `content`/`ThinkChunk`), StepFun (`reasoning` field;
no replay contract), LongCat (response field, no replay contract), Nemotron and
gateway models without docs. Anthropic, Responses and Google keep native replay via
`provider_state`.

### openai-responses
| Action | Parameter |
| --- | --- |
| effort | `reasoning: { "effort": "low"…"max", "summary": "detailed" }` |
| turn off | `reasoning: { "effort": "none" }` (only models that list `none`) |

`summary: "detailed"` is required for GPT/Grok/Muse to expose reasoning text; with
`auto`, GPT usually returns an empty summary (only `encrypted_content`).

### anthropic
| Action | Parameter | Notes |
| --- | --- | --- |
| effort | `thinking: {"type":"adaptive"}` + `output_config: {"effort":"high"}` | Claude 5.x **refuses** `thinking.type=enabled` |
| turn off | `thinking: {"type":"disabled"}` | |
| budget | `thinking: {"type":"enabled","budget_tokens": N}` | Claude 5.x rejects it; use only on models that list budget |

Kimi/MiniMax/Qwen on the Anthropic protocol return `thinking` blocks (captured via
`provider_state` and the `signature_delta` stream).

### google
| Action | Parameter |
| --- | --- |
| effort | `generationConfig.thinkingConfig` with `thinkingLevel` |
| turn off | `thinkingBudget: 0` |

The gateway does not expose separate thought parts for Gemini 4 Argon; reasoning
appears in the text itself. The UI does not show a reasoning block for this model.

## Streaming (observed formats)

- `openai-chat`: `data: {choices:[{delta:{content, reasoning_content, tool_calls}}]}` + final chunk with `usage` + `data: [DONE]`.
- `openai-responses`: named SSE events; `response.output_text.delta`, `response.reasoning_summary_text.delta`, `response.function_call_arguments.delta`, `response.completed` (contains the complete `response.output` → used as `provider_state`).
- `anthropic`: `message_start`, `content_block_start/delta/stop` (`text_delta`, `thinking_delta`, `signature_delta`, `input_json_delta`), `message_delta` (usage + stop_reason), `message_stop`.
- `google`: `:streamGenerateContent?alt=sse`; chunks with `candidates[0].content.parts` (`text`, `functionCall` with `args` already as an object, `thoughtSignature`).

## Errors, timeouts and retry

Each protocol is only considered complete when the provider's **terminal signal**
arrives:

| Protocol | Terminal signal |
| --- | --- |
| `openai-chat` | non-null `choices[].finish_reason` **or** `data: [DONE]` |
| `openai-responses` | `response.completed` or `response.incomplete` |
| `anthropic` | `message_stop` |
| `google` | chunk with a non-empty `finishReason` |

EOF before the signal becomes `ProviderError::StreamInterrupted` (never a truncated
response marked as complete). Errors inside the stream use the same HTTP
classification (`from_stream_error`), including `overloaded_error`,
`RESOURCE_EXHAUSTED`, `UNAVAILABLE`, `server_error` and `rate_limit_exceeded`.

Per-request timeouts (settings `provider*`): headers 120 s, first event 180 s, idle 120 s
and a 30 min total ceiling (0 disables). `connect_timeout` remains 20 s on the
shared client.

Global retry (all providers): up to 3 extra attempts with exponential backoff and
jitter (800 ms base, 20 s ceiling, 90 s total budget), honoring
`Retry-After`/`retry-after-ms`/`x-ratelimit-reset-*` up to 60 s. It only retries when
the attempt **emitted no text, reasoning or tool calls**; a retry after partial
output would duplicate the stream and bill the input again. 401 with bearer renews
the OAuth once outside the budget. Permanent errors (contract 400, plan quota,
ineligibility, unsupported route) never repeat.

Terminal failures are stored in `messages.error` (code, hint, `retryable`,
`attempts`, `retryAfterMs`) and survive a reload; failures before the first request
(credential/model/protocol) persist the user message and the error bubble on new
turns.

## Usage

- chat: `usage.completion_tokens_details.reasoning_tokens`.
- anthropic: `usage.output_tokens_details.thinking_tokens`.
- responses: usage in `response.completed.response.usage` (includes `output_tokens_details.reasoning_tokens`).
- google: `usageMetadata.candidatesTokenCount` / `thoughtsTokenCount`.

## Limits & privacy

- Go: monthly limits per model; free models (`longcat-2.5-preview-free`, `beam-free`, …) with regional restrictions.
- "contributor" models (Gemini 4 Argon, Muse Spark Contributor) may train on the data.
- Keys are stored locally in the app (`secrets.json`); it is also possible to detect the existing OpenCode CLI key (`~/.local/share/opencode/auth.json`) and `OPENCODE_API_KEY`.

## Regenerating the catalog

The catalog is updated automatically before every build:

```bash
pnpm build        # renderer (tsc + vite)
pnpm build:fast   # used by the beforeBuildCommand of `tauri build`
pnpm app:build    # installer; syncs before typecheck/tests
```

`scripts/sync-catalog.mjs` downloads the public sources that require no credential —
the official Go/Zen tables, the live `GET /v1/models` lists of both gateways and
the models.dev catalog (OpenAI/Anthropic) —, rewrites the inputs in `.research/` and
calls `scripts/build-catalog.mjs`, which rebuilds **every possible provider**.
Without network, or if parsing fails, the script keeps the existing inputs and
`data/catalog.json` and the build continues; `--strict` turns the failure into an
error.

To update manually (or regenerate without network):

```bash
pnpm catalog:sync                         # downloads + regenerates
node scripts/sync-catalog.mjs --offline   # regenerates with the local inputs
pnpm catalog                              # only build-catalog.mjs
node scripts/probe-models.mjs             # optional: validates protocols with the local key
node scripts/build-catalog.mjs --provider anthropic
```

The generated `data/catalog.json` is committed because it is also the offline
fallback. The script does not rewrite the file when only `generatedAt` would change,
so repeated builds do not dirty the tree.

The catalog is monotonic for the gateways: Go/Zen models already in the catalog are
preserved even when they leave the official tables or the live list, because those
providers have no live-list refresh at runtime. New models enter from the public
`GET /v1/models` list (only chat models with a supported protocol) or from the
official table; OpenAI and Anthropic follow models.dev in the seed and keep
merging the account list (`GET /v1/models`) at runtime, because it depends on the
user's credential.
