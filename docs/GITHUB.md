# GitHub — pull requests e issues no Zylara

Superfície majoritariamente de leitura + ações explícitas sobre o repositório do
workspace ativo. Este documento é o contrato dos módulos que referenciam
`docs/GITHUB.md` no código: `src-tauri/src/github/**`,
`src-tauri/src/commands/github.rs` e `src/components/code/github/**`.

## 1. Escopo

- A lista de pull requests e issues, o detalhe de cada item e as ações do dia a dia
  (merge, revisão, comentários, labels, assignees, reviewers, draft/ready,
  update branch, checkout).
- O repositório é sempre o do workspace ativo, resolvido a partir do remote
  `git`; não existe seletor de repositório.
- O token nunca chega ao renderer: o backend resolve, usa e descarta.

Fora de escopo por enquanto: auto-merge, review comments inline, timeline do PR
(a timeline de issues está coberta na seção 6), notificações em background e
re-execução de checks.

## 2. Credenciais e repositório

`resolve_token` (`commands/github.rs`) usa, nesta ordem:

1. `secrets.json` (token salvo pelo diálogo de conexão);
2. variável de ambiente (`GITHUB_TOKEN`/`GH_TOKEN`);
3. `gh auth token`.

O probe do `gh` é cacheado por 60 s (`GH_CLI_CACHE_TTL`) e nunca é executado
quando há uma fonte barata — abrir um menu não deve spawnar processo nem abrir
console no Windows.

`resolve_repo` lê o remote do workspace (`workspace::git::remote_url`) e aceita
HTTPS, SSH (`ssh://` e `git@host:owner/repo`) e GHES em qualquer hostname fora
da lista de forges conhecidos (`remote.rs`). `github.com` usa `api.github.com` e
GraphQL; qualquer outro host usa `https://{host}/api/v3` e **não** tem GraphQL
(`GitHubRepoRef::graphql_available`).

## 3. Comandos IPC

Todos devolvem `Result<T, String>` com mensagem localizada (`github.errors.*`).
Nomes em `snake_case` no Rust, argumentos `camelCase` no renderer (`api.ts`).

| Grupo | Comandos |
| --- | --- |
| Conta | `github_account`, `github_set_token`, `github_clear_token` |
| Conexão | `github_connection` |
| Listas | `github_list_pull_requests`, `github_list_issues` |
| Detalhes | `github_pull_request`, `github_pull_request_files`, `github_pull_request_commits`, `github_issue`, `github_issue_timeline` |
| Metadados | `github_labels`, `github_assignable_users`, `github_milestones`, `github_branches` |
| PR | `github_create_pull_request`, `github_update_pull_request`, `github_merge_pull_request`, `github_request_reviewers`, `github_mark_pull_request_ready`, `github_convert_pull_request_to_draft`, `github_update_pull_request_branch`, `github_submit_review`, `github_checkout_pull_request` |
| Issue | `github_create_issue`, `github_update_issue`, `github_set_issue_locked` |
| Comuns | `github_add_comment`, `github_update_comment`, `github_delete_comment`, `github_set_labels`, `github_set_assignees` |

## 4. Listas

`filters::pull_requests`/`filters::issues` produzem um `ListRequest` com path,
query ordenada, página e `search`.

- Caso simples: `/repos/{owner}/{repo}/pulls` ou `/issues`.
- Qualquer combinação de `search`, `label`, `author`, `assignee`, `stateReason`
  (issues) e `reviewRequested` (PRs) usa `/search/issues` com qualificadores
  (`is:pr`/`is:issue`, `state:`, `label:"…"`, `author:`, `assignee:`,
  `review-requested:`, `reason:"…"`, `head:`, `base:`, `milestone:"…"`).
- `stateReason` (`completed`/`not_planned`) sempre consulta o caminho de search
  com `state:closed` + `reason:completed` ou `reason:"not planned"`, mesmo que o
  filtro de estado esteja em `all`.
- `head` no REST leva `owner:`; no search vai apenas a branch.
- `state` desconhecido cai em `open`; `per_page` é limitado a 100 e `page` a 1000.
- O envelope de resposta é lido com o header `Link` (`hasNext`).

Limitação conhecida: linhas vindas do `/search/issues` não têm refs nem
estatísticas de diff (`headRef`/`baseRef` vazios, `additions`/`deletions` 0).

## 5. Detalhe do pull request

`github_pull_request` agrega, em paralelo quando possível:

- `GET /pulls/{n}` → `GitHubPullRequestDetail.summary` + corpo + mergeabilidade;
- `GET /commits/{sha}/check-runs` e `GET /commits/{sha}/status` →
  `checks` (contadores), `checkRuns` (nome, status, conclusão, links) e
  `statuses` (contextos legados);
- `GET /pulls/{n}/reviews` → `reviews` + `reviewDecision`;
- `GET /issues/{n}/comments` → `comments`.

Coleções de reviews/comentários são paginadas até 10 páginas (100 por página).
Falha nas chamadas de checks é silenciosa: o PR continua abrindo com `state: "none"`.

### 5.1 `reviewDecision` (heurística REST)

Calculado em `map::review_decision`, não é o `reviewDecision` do GraphQL:

1. a última review não-`COMMENTED`/`PENDING` de cada autor vence (`DISMISSED`
   limpa uma aprovação anterior);
2. qualquer `CHANGES_REQUESTED` → `changes_requested`;
3. senão, qualquer `APPROVED` → `approved`;
4. senão, se há reviewers pendentes → `review_required`;
5. senão `null`.

`approvedCount`/`changesRequestedCount` acompanham o detalhe. Regras de branch
protection continuam sendo do GitHub no momento do merge.

### 5.2 Checks

`checkRuns` mapeia `WireCheckRun` (inclui `detailsUrl`/`htmlUrl` e timestamps);
`statuses` mapeia `WireCombinedStatus.statuses`. O renderer deriva o estado de
cada linha: `success|neutral|skipped` → ok, conclusão ausente → em andamento,
qualquer outra → falha.

## 6. Issues

`github_issue` devolve `GitHubIssueDetail` (summary, corpo, `locked`, `closedAt`,
milestone e comentários paginados até 10 páginas). `github_issue_timeline`
agrega `GET /issues/{n}/timeline` em até 5 páginas (100 eventos cada):

- `map::issue_timeline` normaliza `labeled`/`unlabeled`, `assigned`/`unassigned`,
  `milestoned`/`demilestoned`, `closed`/`reopened`, `renamed`, `referenced`,
  `cross-referenced`, `locked`/`unlocked` e `pinned`/`unpinned`;
- `commented` é descartado (a conversa já renderiza os comentários) e eventos
  desconhecidos são ignorados, então um evento novo do GitHub não quebra a aba;
- `cross-referenced` preenche `reference` e alimenta `linkedPulls` (deduplicado
  por número, com `sameRepository` decidindo entre aba interna e navegador);
- `truncated` avisa quando o limite de páginas cortou eventos.

Ações específicas:

- **Lock/unlock**: `github_set_issue_locked` usa `POST`/`DELETE
  /issues/{n}/lock` (204; `post_ok` ignora o corpo). A UI mostra o item pelo
  estado `locked` do detalhe.
- **Milestone**: picker no cabeçalho via `github_update_issue` com
  `milestone`/`clearMilestone`; o diálogo de criação também envia `milestone`
  para `github_create_issue`.
- **Filtros da lista**: `assignee` (atribuídas a mim), `sort`
  (`created`/`updated`/`comments`) e `stateReason`; o motivo força
  `/search/issues` com `state:closed` + `reason:completed` ou
  `reason:"not planned"`.

## 7. Mutações e regras

- **Merge**: `PUT /pulls/{n}/merge` com método, `sha` (proteção contra head
  movido) e `deleteBranch`; a branch só é apagada quando o head pertence ao
  repositório. O resultado traz `branchDeleted: true|false|null` para o toast.
- **Reviewers**: o backend calcula o delta (add/remove) contra o PR atual.
- **Draft/ready**: somente GraphQL (`markPullRequestReadyForReview`,
  `convertPullRequestToDraft`) e somente em `github.com`; em GHES a ação é
  escondida no renderer e rejeitada por `github.errors.graphqlUnavailable`.
- **Update branch**: `PUT /pulls/{n}/update-branch` com `expectedHeadSha`
  opcional; a resposta pode ser 202/204, então o cliente usa `put_ok` (só o
  status importa). Indisponível para a API é reportado como conflito/validação.
- **Checkout**: `fetch refs/pull/{n}/head` + branch local `pr-{n}`
  (`workspace::git::fetch_pull_request`). O renderer dispara
  `zylara:code-workspace-refresh` para o CodePanel recarregar árvore e branch.
- **Comentários**: qualquer usuário autenticado; edição/exclusão só do autor é
  validada pelo GitHub.

## 8. Cache do renderer (`githubStore`)

| Cache | Chave | Invalidação |
| --- | --- | --- |
| `connections` | `workspaceId` | `loadConnection(refresh)` |
| `pullRequests` / `issues` | `gitHubListKey(workspaceId, filter)` | `invalidateLists(workspaceId)` após mutação |
| `pullRequestDetails` / `pullRequestFiles` / `pullRequestCommits` | `gitHubItemKey(workspaceId, number)` | `load*({ refresh: true })` |
| `issueDetails` / `issueTimelines` | idem | `loadIssue`/`loadIssueTimeline({ refresh: true })` |
| `metas` | `workspaceId` | `loadMeta({ refresh: true })` |
| `labels` | `workspaceId` | `loadLabels({ refresh: true })` |
| `account` | — | TTL de 60 s (`GITHUB_ACCOUNT_TTL_MS`) |

`connect`/`disconnect` zera os caches e incrementa `cacheEpoch` (os efeitos dos
views dependem dele para recarregar). O detalhe é atualizado silenciosamente
quando a janela ganha foco (`useGitHubFocusRefresh`, mínimo de 30 s) e a
mergeabilidade (`mergeable: null`) é reconsultada até 3 vezes.

## 9. UI

- `GitHubPullRequestsView`: abas centrais da lista (`openCodePullRequests`),
  filtros de estado/busca/meus/review pedida/label/ordenação, paginação,
  refresh, criação.
- `GitHubPullRequestView`: seções Conversa/Arquivos/Commits/Checks, merge box,
  labels/assignees/reviewers, ações (abrir no GitHub, checkout, update branch,
  ready/draft, editar, fechar/reabrir) e revisão.
- `GitHubIssuesView`: filtros de estado/busca/autor/atribuído/label/milestone/
  motivo do fechamento/ordenação, paginação, criação com milestone.
- `GitHubIssueView`: seções Conversa/Atividade, PRs vinculados, lock/unlock,
  labels/assignees/milestone, edição, fechamento com motivo e comentários.
- `GitHubShared`: estados de erro/vazio/loading, badges, pickers, diálogo de
  conexão e hooks compartilhados.

Toda cópia vem de `code:github.*` em `src/locales/{en,pt-BR,es}`.

## 10. Erros e limites

`GitHubError` classifica `network`, `timeout`, `unauthorized`, `forbidden`,
`rateLimited` (com reset em ms), `notFound`, `conflict`, `validation`, `server`
e `unsupported`; a mensagem já sai localizada do backend. Leituras têm timeout de
30 s e mutações de 60 s. O renderer não faz polling agressivo: refresh de foco é
limitado a 30 s e a sondagem de mergeabilidade para em 3 tentativas.

## 11. Como estender

Ao adicionar um comando:

1. tipo de domínio em `src-tauri/src/domain.rs` (`#[serde(rename_all = "camelCase")]`);
2. wire shape em `src-tauri/src/github/wire.rs` (campos `#[serde(default)]`);
3. mapeamento puro + teste em `src-tauri/src/github/map.rs`;
4. comando em `src-tauri/src/commands/github.rs` e registro em `src-tauri/src/lib.rs`;
5. binding em `src/lib/api.ts` e tipo em `src/lib/types.ts`;
6. loader no `githubStore` (com `refresh` e invalidação) quando for leitura;
7. UI em `src/components/code/github` + chaves em `src/locales/{en,pt-BR,es}`;
8. `cargo test --lib github`, `npm run typecheck`, `npx vitest run src/components/code/github`, `node scripts/check-i18n.mjs`.

Regras: nunca logar o token, nunca montar URL com input do usuário sem clamp,
sempre devolver mensagens localizadas e manter mutações como gesto explícito do
usuário (o modelo não chama comandos GitHub).
