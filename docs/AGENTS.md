# Agentes — contrato do layout, memória, workspace e colaboração

> Este documento descreve o layout **Agentes** (v1.14): personas persistentes,
> memória durável, workspace opcional, fila, rotinas, canais, templates e
> import/export. Ele complementa `docs/ARCHITECTURE.md` (visão técnica),
> `docs/DESIGN.md` (UI/UX) e `docs/goals/code-harness/` (harness de código).

## 1. Layout

O aplicativo tem três layouts, persistidos em `uiStore.layoutMode`:

| Layout | Sessões | Sidebar | Centro |
| --- | --- | --- | --- |
| `chat` | `conversations.mode = 'chat'` | conversas, Biblioteca, Skills | `ChatView` |
| `code` | `mode = 'code'` + sessões do Chat com `code_linked` | workspaces/sessões | workbench de código |
| `agent` | `mode = 'agent'` de uma persona | agentes, Trabalho, canais, threads | visão **Trabalho**, home/thread do agente ou canal + `AgentPanel` à direita |

Uma sessão nasce em um layout e não vaza para os outros. A única exceção é
`code_linked` (sessão do Chat adicionada ao Code). Threads de canal têm
`channel_id` e são **ocultas** das listas de agente; elas pertencem ao canal.

A visão **Trabalho** (`AgentView='work'`) é a superfície inicial orientada a
tarefas: aprovações/perguntas, tarefas que aguardam decisão, turnos locais e de
background, mensagens enfileiradas e conclusões recentes. Ela e o diálogo
**Atividade** compartilham `src/lib/agentActivity.ts`; a navegação de host
`work` está em `src/lib/plugins/ui/nav.ts`.

A visão **Visão Geral** (`AgentView='overview'`) é o painel somente leitura do dia:
data/hora local, tokens e custo do dia, rotinas e tarefas com prazo agendadas para
hoje, agentes executados recentemente e trabalho que precisa de atenção. Ela reusa
as APIs existentes de uso, rotinas e tarefas — não adiciona comandos nem estado
persistido, e o view inicial continua sendo `team`.

Arquivos principais:

- `src-tauri/src/acp/**` — runtime de agentes ACP externos (Registry + subprocesso JSON-RPC);
  uma persona aponta para um agente ACP escolhendo `provider_id = 'acp__<registry-id>'` no
  seletor normal, e a thread registra `conversations.agent_kind = 'acp:<registry-id>'`. O modelo
  do agente é escolhido no **mesmo** seletor do composer — não existe seletor ACP separado
  (detalhes em `docs/goals/acp-providers/PLAN.md` D13).
- `src/components/agents/**` — sidebar, home, visão Trabalho, editor, memória,
  rotinas, canais, templates e construtor por IA.
- `src/lib/agentActivity.ts` — fonte compartilhada (turnos, tasks, atenção) do
  diálogo Atividade e da visão Trabalho.
- `src/lib/store/agentStore.ts` — catálogo de personas.
- `src/lib/store/messageQueueStore.ts` — fila FIFO de mensagens por conversa
  (localStorage), compartilhada por Chat, Code e Agentes.
- `src-tauri/src/agents/mod.rs` — domínio, validação, prompt, memória, rotinas,
  canais e documento de export.
- `src-tauri/src/commands/agents.rs`, `routines.rs`, `channels.rs` — comandos.
- `src-tauri/src/harness/mod.rs` — composição de prompt/tools, memória volátil,
  runtime de ferramentas de agentes com workspace explícito ou interno.
- `src-tauri/src/tools/memory.rs` — ferramenta `memory` (Chat e Code).
- `src-tauri/src/tools/registry.rs` + `harness/code/tools.rs` — execução das
  tools do perfil Code e fronteira de execução.

## 2. Modelo de dados

### `agents`

Identidade (`name`, `role`, `description`, `avatar_json`, `department`), modelo
(`provider_id`, `model_id`, `reasoning_json`), modelo de reserva opcional
(`fallback_provider_id`, `fallback_model_id`), instruções, `prompt_version`,
starters, `capabilities_json`, `memory_enabled`, `workspace_id`,
`permission_mode`, `docker_image`, pin/ordem e arquivamento.

- `avatar_json` guarda o avatar da persona em três origens: `mascot` (sprite
  pixel-art 12×12 sem moldura, com corpo, expressão e cor definidos em
  `src/lib/agentAvatar.ts`; a cor pode ser uma das 12 predefinidas ou um hex
  personalizado em `colorCustom`, e olhos/boca usam automaticamente a cor de
  maior contraste com o corpo, sem pupila), `image` (data URL normalizada) e
  `emoji` (avatares legados). O formato é
  `mascot | circle | rounded | square`; para o avatar `mascot`, o formato
  salvo é sempre `mascot` e não há moldura. O diálogo "Avatar" (clique no avatar da
  home ou menu da sidebar) persiste na hora; a aba Avatar do editor persiste no
  Salvar. Trocar o avatar **não** sobe `prompt_version`.
- Imagens: PNG/JPEG são centro-cortados e redimensionados para 256×256; GIF/WebP
  animados até 512 KB preservam a animação; a entrada aceita até 10 MB.

- `prompt_version` sobe quando um campo que muda o prompt muda (nome, papel,
  descrição, instruções, memória). A snapshot key do Chat/Code inclui
  `agent.id` + `prompt_version`, então editar o prompt causa **exatamente um**
  cache miss e nunca reutiliza o prompt de outra persona.
- `workspace_id` é opcional; sem ele cada conversa usa uma pasta interna própria.
- `permission_mode` é herdado pela conversa criada e pode ser trocado na sessão
  pelo chip do Code. Na home do agente (sem thread ativa) os controles da sessão
  também aparecem: o chip grava o padrão da persona e o modo Plano fica armado
  num rascunho (`agent-draft:<id>`) adotado pela primeira thread criada
  (`ensureConversation`/`startNewConversation`).
- O seletor de modelo do composer do layout Agentes usa a rota da conversa
  ativa e mantém o raciocínio configurado na persona. Em uma conversa vazia,
  escolher um provedor/modelo atualiza a rota padrão da persona e sincroniza a
  thread. Depois da primeira mensagem, a troca altera somente a rota daquela
  conversa; threads novas continuam usando o modelo padrão da persona. O
  segmento ✦ continua ajustando o raciocínio da persona.

### `conversations` — conversa principal

Cada agente tem exatamente uma conversa principal (`conversations.is_main = 1`,
índice único parcial por `agent_id`), criada na mesma transação do agente e
recriada pelo backfill para bancos antigos e pelo `reset`. Ela nasce com
`pinned = 1` e título **Conversa principal**, aparece acima de qualquer thread
fixada no histórico do agente e é o destino de todas as execuções de rotina.
A principal não pode ser desafixada nem excluída isoladamente; é removida junto
com o agente quando não há outras conversas. Cliques no agente continuam abrindo
a home, que oferece um botão dedicado **Conversa principal**. Editar a persona
sincroniza rota/workspace/permissão da principal enquanto ela está vazia; depois
da primeira mensagem vale o congelamento normal de thread. `list_agent_threads`
continua por recência; Sidebar/Home aplicam a ordem principal-first.

### `agent_memories`

Uma linha por memória: `kind` (`fact`/`preference`/`procedure`/`note`),
`content`, origem (`source_conversation_id`), `pinned`, timestamps. Limites:
4 KiB por memória e 200 memórias por agente.

### `agent_routines`

`title`, `prompt`, `schedule_kind` (`interval`/`daily`), `interval_minutes`,
`hour`/`minute`, `enabled`, `conversation_id` (id da conversa principal do
agente), `next_run_at`, `last_run_at`, `last_status` (`queued` incluso),
`last_error`. Execuções aguardam em `agent_routine_queue` (FIFO persistente por
conversa principal, com `source` schedule/event/manual, `scheduled_for`,
`status` pending/running e `error` de recuperação).

### `agent_channels` / `agent_channel_members` / `agent_channel_messages`

Um canal tem nome, membros (até 6), estado `pinned` e ordem manual
(`sort_order`); canais fixados aparecem primeiro, mantendo a ordem manual dentro
de cada grupo. O histórico é cronológico `user`/`agent`; cada mensagem guarda
`attachments` (JSON `[]` nas antigas). Cada membro tem uma thread privada oculta
(`conversations.channel_id`) usada para o turno real.

## 3. Capabilities — aplicadas no backend

`AgentCapabilities` só **remove** acesso:

- `webSearch` → gate de `web_search`;
- `fileAccess` → gate de `create_file`;
- `codeExecution` → gate de `run_code` (além do gate global);
- `delegation` → gate de `delegate_task`/`handoff_task`/`send_message`; as tools
  de dono (`task_list`, `task_get`, `task_wait`, `task_cancel`, `accept_task`,
  `decline_task`, `update_task`, `finish_task`) ficam disponíveis para qualquer
  agente concluir ou encerrar trabalho atribuído;
- `automation` → gate de `routine_list`/`routine_create`/`routine_update`/
  `routine_delete`; `agent_directory` e `agent_usage` são somente leitura e
  ficam disponíveis a qualquer agente;
- `computerUse`/`screenCapture` → gate das tools de computer use;
- `dockerExecution` → permite `agents.docker_image` como override de imagem;
- `skills: null` herda todas; `Some([...])` é allowlist (`Some([])` nega todas);
- `tools: null` herda todas; `Some([...])` é allowlist;
- `mcpServers: null` herda todos os servidores MCP; `Some([...])` é allowlist.

### Fronteiras por agente

Além das capabilities (que só removem acesso), cada persona pode ter regras
de ação persistentes em `approval_rules` com `scope = agent` e
`scope_id = agent.id`. A aba **Fronteiras** do editor cria e exclui regras
`allow`/`deny` por ferramenta (`*` casa todas), com comparador `exact`,
`prefix` ou `glob`. A ausência de regra mantém a política de confirmação
normal. As regras viajam com a persona entre sessões/workspaces e são
carregadas pelo harness, pelos gates ACP e pelo caminho MCP; nunca são
confiadas ao renderer. `deny` vence `allow`, e uma regra de agente nunca se
aplica a outra persona.

A aplicação acontece em três camadas:

1. **Catálogo**: `tools::definitions` (Chat) e `code_tool_definitions_with_mcp`
   (Code) são filtrados antes do wire e do prompt.
2. **Execução**: `tools::execute` recusa tools fora da allowlist; o Code usa
   `ToolCtx::is_tool_enabled` como fronteira de execução.
3. **Conteúdo**: `list_skills`/`read_skill` escondem skills não autorizadas;
   o catálogo de skills do prompt é filtrado; tools MCP de servidores não
   autorizados não entram no catálogo.

### Tools exclusivas do layout Agentes

Elas não entram no catálogo de uma sessão normal do Chat/Code; o harness resolve
a persona pela conversa, nunca pelo modelo:

- `agent_directory` — roster ativo (id, nome, papel, modelo, capabilities,
  workspace, threads) e canais dos quais o chamador participa. Instruções e
  memórias de outros agentes não são expostas.
- `agent_usage` — uso all-time, uso do dia local, limite diário e saldo.
- `routine_list`/`routine_create`/`routine_update`/`routine_delete` — somente
  com `automation`; o agente só enxerga/altera as próprias rotinas e o backend
  limita 50 rotinas por agente.
- `update_agent` — edita o perfil completo de outro agente (nome, avatar, papel,
  descrição, modelo, fallback, raciocínio, instruções, starters, capabilities,
  memória, permissão, workspace, Docker e ambiente) com as mesmas validações do
  comando `update_agent` da UI. Exige `createAgents` e a tool na allowlist
  `capabilities.tools`. O `patch` é parcial: chaves ausentes são preservadas;
  `capabilities` e os traços do avatar mascot (`body`, `expression`, `color`,
  `colorCustom`, `face`) mesclam com o estado atual; escolher `color` sem
  `colorCustom` (ou `colorCustom: null`) limpa a cor personalizada. O alvo
  é resolvido por id via `agent_directory`; agentes arquivados são recusados. Em
  modo Plano a chamada é negada; no perfil Code ela passa por `policy_check` com
  risco de escrita. Um evento `zylara:agent-updated` atualiza o catálogo da UI.
  A edição vale para os próximos turnos do alvo, não para a conversa corrente.

As tools de tarefa (`task_wait`, `task_cancel`) são compartilhadas com o layout
Code e descritas em `docs/TASKS.md`.

O renderer nunca envia a allowlist: o harness resolve as capabilities da
persona vinculada à conversa. `TurnOptions` carrega esses campos com
`#[serde(skip)]`.

## 4. Memória durável

- Ativada por `agents.memory_enabled`.
- A ferramenta `memory` (`list`/`save`/`update`/`forget`) grava em
  `agent_memories`. Ela existe no Chat e no Code-profile de agentes; no Code ela
  resolve o agente pela conversa e falha fechado se a memória estiver desligada.
- No início do turno, o harness carrega as memórias e injeta um bloco
  `surface_item kind="memory"` na **cauda volátil** do histórico. Nunca entra no
  system prompt congelado.
- O bloco leva uma revisão monotônica (`agents.memory_revision`) gerada por
  qualquer create/update/delete/clear; uma mudança no conjunto gera um novo
  item mesmo quando a memória apagada era a mais recente. Apenas o item de
  memória mais recente é renderizado (`load_surface_items`), então fatos
  apagados não sobrevivem em blocos antigos. Desligar a memória remove os
  `surface_items` antigos das threads do agente.
- Orçamento de contexto: 8 KiB (5 KiB privadas + 3 KiB compartilhadas); memórias
  fixadas primeiro, depois as mais relevantes para a mensagem atual (palavras
  em comum), empatadas por recência; duplicatas com o mesmo conteúdo normalizado
  aparecem uma única vez. A revisão do bloco continua estável quando o conjunto
  não muda, e a ordenação por relevância vale somente para a cauda volátil.
  O agente é instruído a não guardar segredos, credenciais, estado transitório
  ou transcripts. A UI da memória permite buscar e filtrar por tipo; memórias
  com origem conhecida mostram o prefixo da conversa de origem.

## 5. Workspace e perfil Code

Threads de agentes usam o runtime de ferramentas do **Code**, inclusive quando
o renderer envia o perfil Chat e a conversa não tem pasta selecionada:

- Sem workspace explícito, o backend cria e reutiliza
  `<app-data>/agent-workspaces/<sha256 do id da conversa>`, sem registrar essa
  pasta como workspace visível no Code. Conversas diferentes usam pastas
  distintas. O prompt identifica a pasta como **Pasta do agente**, informa que
  ela persiste entre turnos e não imprime mais “No workspace is open”.
- Sem uma **pasta de projeto** selecionada, as tools somente leitura
  (`read_file`, `list_dir`, `search_files`, `search_text`) aceitam caminhos
  absolutos em qualquer lugar do PC; o diretório interno serve de base para
  caminhos relativos. Escritas/edições continuam confinadas a essa pasta. Ao
  selecionar um workspace explícito, todas as tools voltam a ficar confinadas
  ao projeto.
- O editor do agente e o cabeçalho da conversa permitem escolher uma pasta sem
  abrir o Code; uma pasta externa precisa estar marcada como confiável. A troca
  da pasta da conversa é recusada enquanto qualquer turno dela estiver ativo.
- A conversa mantém o workspace com que foi criada: mudar o workspace padrão
  da persona depois não altera threads existentes. Selecionar a pasta interna
  novamente não move nem apaga arquivos.
- A conversa herda `workspace_id` e `permission_mode` do agente na criação.
- O prompt do Code recebe o bloco `# Agent profile` (identidade/instruções/
  memória) e a snapshot key inclui `agent.id` + `prompt_version`.
- Em conversas diretas de Agentes — inclusive a conversa principal usada por
  rotinas — o prompt pede uma atualização curta antes do primeiro uso de
  ferramentas em trabalho relevante e em marcos ou bloqueios. A atualização é
  texto normal da mesma resposta, persistido em `TraceStep.text`; pedidos
  simples podem receber resposta direta. Canais, tarefas internas e subagentes
  mantêm seus próprios fluxos.
- As instruções globais de Configurações e as regras do repositório confiável
  também chegam às threads e aos canais: precedência base → projeto → persona →
  instruções globais. Mudá-las gera uma nova snapshot; a persona continua sendo
  configuração, não autorização.
- O layout Agentes usa o perfil Code; a seção de UI generativa do prompt do Code
  vale para threads e canais, e os blocos `ui` renderizam inline. O agente deve
  preferir um bloco `ui` sempre que julgar viável e a resposta tiver dados
  estruturados.
- Com pasta explícita, tools de FS/shell/git/jobs/plano/objetivo/subagente,
  política de aprovação, journal/diff e jobs seguem o Code.
- O layout Agentes mostra o painel Arquivos/Alterações e as abas centrais de
  diff/arquivo/plano/commits/objetivo; aprovações continuam inline.
- A pasta interna não concede `run_command`, `run_checks`, `task` ou MCP.
  Artefatos e `run_code` do Chat continuam disponíveis conforme suas opções e
  capabilities; `run_code` continua sujeito ao opt-in global e não é sandbox.
  Navegador e desktop dependem de suas próprias capabilities e aprovações.

**Computer use local**: o agente pode usar o computador do usuário quando a
capability `computerUse`/`screenCapture` está ligada: screenshot, clique,
teclado, janelas, foco e UI tree, com aprovação por ação fora do Autônomo e auditoria. O
detalhamento (backend Windows/Docker, denylist, rate limit e imagens para
modelos com visão) está em `docs/COMPUTER.md`.

**Execução em Docker**: `Settings.executionEnvironment` (`local` | `docker`)
escolhe onde `run_command`/`run_checks`/jobs, `run_code` e o terminal interativo
rodam. No modo Docker o workspace é montado em `/workspace`, a rede fica
desligada por padrão (`--network none`) e a imagem vem de `dockerImage`
(padrão `node:22-bookworm`) ou de `agents.docker_image` quando a capability
`dockerExecution` está ligada. Limites de CPU/memória/pids/rootfs são
configuráveis. O detalhamento está em `docs/DOCKER.md`.

Permissões: `read_only`, `review`, `edit`, `autonomous`. O chip do composer
troca o modo da sessão; toda mutação passa por `policy::decide`. No Autônomo não
há confirmação de comandos/edições/segredos/computador/MCP; regras explícitas de
negação e o modo Plano continuam valendo.

**Modelo de reserva** (opcional): quando a rota principal não resolve
(provedor/modelo indisponível) ou não tem credencial utilizável, o harness tenta
a rota de reserva antes de persistir o turno. A conversa continua a mesma e o
modo de raciocínio vai como `Auto`, porque o esforço do modelo principal pode
não existir na reserva. O harness emite `TurnEvent::ModelFallback`; o renderer
mostra uma nota de sistema na thread (`chat:system.fallback`), sem duplicatas.
Falhas de quota no meio do stream ainda encerram o turno com erro — o fallback é
de rota, não um retry infinito.

## 6. Concorrência e fila (FIFO por thread)

- `chatStore.streamsByConversation` guarda **um stream por conversa** (turno
  ativo). `streaming` é só a fatia visível de `activeId`; trocar de thread
  reata o stream daquela conversa e nunca apaga o de outra. Enquanto existe
  stream local, as mensagens em memória são a fonte da verdade ao reabrir a
  thread: o checkpoint do banco pode estar defasado (ou ser ainda o placeholder
  vazio), então `openConversation` não relê `get_conversation` nesse caso — os
  detalhes de execução (raciocínio/passos/ferramentas) não desaparecem ao trocar
  de conversa.
- Várias threads de agente rodam ao mesmo tempo. O backend aceita **um turno
  por conversa** (`register_if_idle`); o renderer enfileira só a thread ocupada.
- `messageQueueStore` persiste a fila em `localStorage` (`zylara.agent-queue.v1`,
  chave legada) e cada item carrega texto, anexos, rota e `turnOptions`/`goalRequest`.
  O composer oferece **Enfileirar mensagem** (padrão do Enter) em **todos os
  layouts** enquanto há streaming; **Enviar agora** (botão ⚡ e ação do toast)
  enfileira e interrompe o turno atual. O item só sai da fila quando o novo turno
  começa; `settleTurn` reconcilia o snapshot do Code, entrega a preempção, drena
  o FIFO e só então decide a autocontinuação do Goal (`processQueue` antes de
  `maybeContinueGoal`). `cancelled` pausa a fila apenas no Stop (sem preempção).
  As filas persistidas são sanitizadas ao reidratar e retomadas depois do
  `reattachTurns` (`drainMessageQueues`, em qualquer layout).
- Interromper uma rodada do Goal com **Enviar agora** retoma o objetivo depois
  da nova mensagem (a rodada cancelada continua contada). Cancelar um gate
  `submit_plan`/pergunta resolve o gate como cancelado: o plano volta a
  `planning` com o feedback de revisão cancelada e a nova mensagem roda no modo
  Plano. `waitForIdleTurn` espera o backend liberar a conversa antes de iniciar
  o próximo turno (a `cancelled` chega antes do `finish_turn`).
- A sidebar mostra o contador da fila e um spinner por thread/agente que está
  respondendo (lido do mapa, não do stream visível); threads com aprovação
  pendente, pergunta pendente ou último turno com erro exibem um ícone de
  atenção no lugar do horário.
- Ao concluir um turno de agente enquanto o usuário está em outro layout ou
  thread, um toast in-app avisa (respeita `notificationsEnabled`).
- O erro visível (`error`/`errorCode`/`errorHint`) é da thread ativa: uma falha
  em segundo plano não pinta o banner por cima de outra conversa.
- **Sessões paralelas.** Turnos interativos (envio, regenerar, retomar e rodada de
  objetivo via `run_turn`) **não têm limite de slots**: qualquer número de
  conversas roda ao mesmo tempo no mesmo workspace, inclusive várias threads da
  mesma persona. A única barreira é por conversa: `register_turn_if_idle` recusa
  um segundo turno na mesma thread com `TURN_BUSY`, e a fila de mensagens é FIFO
  por conversa. O backend emite `accepted` (e não `queued`) na admissão, então a
  UI nunca mostra espera por slot em turno interativo.
- Escritas concorrentes no mesmo workspace são coordenadas **por operação**
  (`src-tauri/src/workspace/access.rs`): `write_file`/`edit_file` seguram o lock
  da raiz apenas durante ler → validar → gravar → journal, e o mesmo lock cobre
  revert e as mutações de Git (stage/commit/discard). A versão observada de cada
  arquivo é **por conversa**, então duas sessões não autorizam a escrita uma da
  outra: quem chega depois recebe `FS_STALE_VERSION` e relê.
- O backend aplica `ConcurrencyGovernor` apenas nas **execuções não assistidas**:
  `maxConcurrentTurns` global (padrão 10, faixa 1–32) e
  `maxConcurrentTurnsPerAgent` por agente (padrão 1, faixa 1–4) em tarefas,
  canais, inbox e rotinas. Execuções além do limite aguardam com o token de
  cancelamento (Stop/Cancelar libera); conversas não passam por esse gate.
- `agentDailyCostLimitUsd` é aplicado no harness por **dia local** (todas as
  threads do agente) e bloqueia novos turnos com `BUDGET_EXCEEDED`; canais e
  rotinas passam pelo mesmo gate.
- Sidebar tem Stop por thread; o diálogo **Atividade** lista os streams do
  renderer **e** turnos de task/rotina/canal registrados no backend, além de
  aprovações/perguntas e tarefas aguardando o usuário, e oferece “Parar tudo”
  (com `cancel_all_turns`).
- Aprovação/pergunta em thread de fundo gera toast + notificação do SO via
  `notify_desktop`; conclusão/falha de thread não ativa também notifica. O toast
  tem ação **Abrir** e há dedupe de 5 s por conversa/categoria.
- `notificationsApprovals`, `notificationsQuestions`, `notificationsCompletions`,
  `notificationsTasks` e `notificationsDnd` controlam as categorias; DND mantém
  os avisos apenas no diálogo Atividade.
- Cada evento de turno é persistido em `turn_events` com `seq` e espelhado em
  `zylara:turn-event`. Ao recarregar o webview, `reattachTurns()` reconstrói o
  stream ativo sem duplicar mensagens; turnos de outra instância são aplicados
  pelo barramento global. Um turno admitido que ainda não persistiu mensagem
  aparece como `accepted`: não cria bolha nem stream fantasma, mas mantém a
  conversa ocupada (envio enfileira, Stop cancela por id).

## 7. Rotinas

- Página central `AgentRoutinesView` (rodapé da sidebar → **Rotinas** e menu do
  agente → **Rotinas**): calendário **Dia/Semana/Mês** com a agenda prevista
  (passado e futuro), filtro por agente, **Hoje**, seletor de mês/ano e a lista
  **Todas as rotinas**. O menu do agente abre a página já filtrada por ele.
- CRUD no `AgentRoutineEditorDialog` compartilhado (página, aba **Rotinas** do
  painel direito e editor do painel); excluir preserva a conversa principal do
  agente. **Execuções** lista `agent_routine_runs` em diálogo próprio.
- `list_all_agent_routines` alimenta a página; a lista é recarregada no mount,
  no evento `zylara:agent-routine-run`, no foco da janela e no botão de
  recarregar.
- Com a capability `automation`, o próprio agente pode listar, criar, editar e
  excluir rotinas pelas tools `routine_*`; cada agente tem no máximo 50 rotinas
  e só acessa as próprias.
- O agendador roda no Rust enquanto o app está aberto (tick de 30 s). Ele não é
  um serviço de nuvem nem promete execução com o app fechado. Ao reabrir, slots
  perdidos são enfileirados com o `scheduledFor` original, limitados a 3 por
  rotina (`AGENT_ROUTINE_MAX_CATCH_UP`); o `next_run_at` avança a partir de agora
  para não repetir a fila. Rotinas com falha transitória são reenfileiradas até
  2 vezes (`AGENT_ROUTINE_MAX_RETRIES`) com espera de 30 s e 60 s; erros de
  validação, orçamento e cancelamento não são repetidos. O histórico guarda
  `attempt` e `scheduledFor`, e o evento `zylara:agent-routine-run` usa o status
  `retry` quando uma nova tentativa entra na fila.
- Cada rotina executa um turno normal na **conversa principal** do agente, com o
  modelo, instruções, memória e workspace dele. O resultado aparece nela. Quando
  a principal já tem um turno ativo, a execução fica `queued` em
  `agent_routine_queue` e um worker a inicia quando a conversa fica livre (FIFO
  por conversa; itens de agentes diferentes podem rodar em paralelo).
- Frequência: intervalo mínimo de 5 min (máx. 7 dias) ou horário diário local.
  Rotinas diárias têm `days_of_week` (bitmask segunda=1 … domingo=64; padrão
  127 = todos os dias); intervalos são contínuos. As tools `routine_create`/
  `routine_update` aceitam `daysOfWeek`.
- Status/erro ficam na rotina; o evento `zylara:agent-routine-run` atualiza a
  lista de conversas e mostra um toast.
- Cada execução grava uma linha em `agent_routine_runs` (status, início/fim,
  erro, conversa); o painel do agente lista esse histórico em **Rotinas →
  Registros de execução**.
- Execuções não assistidas não têm card de aprovação/pergunta: tools que exigem
  interação falham fechado imediatamente (sem esperar o timeout).

## 8. Canais (agentes no mesmo thread)

- Criados na sidebar (Canais → +) com até 6 agentes, ou por **template** (Canais
  → ícone de estrelas): `src/lib/channelTemplates.ts` define 4 equipes prontas
  (lançamento, revisão de código, suporte e briefing de dados), cada uma com 3 a
  5 papéis e um líder. Escolher um template cria novos agentes a partir dos
  perfis de papel, cria o canal com esses membros e abre a conversa; agentes
  existentes nunca são reaproveitados. `src/lib/channelTemplateApply.ts` usa o
  provedor/modelo atuais e desfaz os agentes criados se a criação do canal
  falhar. As personas do canal recebem as ferramentas de tarefas/delegação na
  allowlist e o líder usa modo `edit` para poder delegar. A linha do canal mostra
  os avatares dos membros (dois visíveis + chip `+N`) no lugar do ícone `#`.
- Líder opcional (`agent_channels.leader_agent_id`): com líder ativo, **somente
  ele** responde ao post do usuário, sempre primeiro. O líder pode criar tarefas
  para outros membros com `delegate_task` mesmo sem a capability `delegation`
  (o papel concede apenas essa tool, respeitando a allowlist da persona). A
  resposta dele é publicada e as tarefas delegadas rodam depois: o scheduler
  mantém tarefas cuja thread de origem é a do líder em `queued` enquanto o turno
  dele estiver ativo. `task_wait` não entra no catálogo do líder nesse turno.
  Menções `@nome` viram dicas para o líder; sem líder, o roteamento antigo
  (menções ou todos) continua. Arquivar/excluir o líder limpa o campo.
- O schema `agent_channel_messages` guarda `attachments` (JSON com os metadados
  de `AttachmentInfo`; coluna aditiva, mensagens antigas têm `[]`).
- A view do canal espelha o chat padrão dos agentes (mesma coluna, mensagens,
  rolagem inteligente e shell do composer), **sem seletor de modelos**: cada
  membro já tem a própria rota. O header mostra a pilha de avatares dos membros,
  a contagem e os nomes do grupo; `@` navega os membros por teclado e o envio
  segue a preferência `sendKey` do chat. O composer aceita **anexos** pelo botão
  `+`, por `Ctrl+V` (clipboard) e por drag & drop roteado pelo `App.tsx`
  (`zylara:channel-drop`): os chips mostram tipo/tamanho, miniatura de imagens e
  prévia ao clicar; remover o chip apaga o arquivo importado.
- Publicar uma mensagem: Grava a mensagem `user` (texto pode ser vazio quando há
  anexos), e cada membro **mencionado** (ou todos, quando não há
  `@nome`/`@everyone`) executa um turno em sua thread privada oculta. Os anexos
  do post entram no payload do turno (`attachment_ids`): o texto extraído é
  sempre injetado e imagens são enviadas quando o modelo do membro tem visão. O
  histórico compartilhado entra como `surface_item` `kind="channel"` (volátil,
  últimas 24 mensagens/12 KiB, delimitado e marcado como não confiável, com os
  nomes dos anexos de cada mensagem), não como mensagem `user` duplicada. A
  resposta é publicada no canal e um evento `zylara:agent-channel-updated`
  atualiza a view; como os turnos são sequenciais, o segundo agente vê a resposta
  do primeiro.
- Threads de canal são ocultas das listas/paleta (`channelId`), mas preservadas
  ao sair do canal; excluir o canal remove as threads derivadas. A criação da
  thread do membro é serializada para não duplicar histórico em posts
  concorrentes.
- Erros de um agente não derrubam os demais: vêm em `errors` e aparecem no
  painel do canal. Respostas de canal são não assistidas: aprovações/perguntas
  falham fechado em vez de bloquear o canal.
- Uma menção explícita que não corresponde a nenhum membro não aciona todos: o
  backend publica uma dica `system` no canal e nenhum turno é iniciado. O evento
  `zylara:agent-channel-updated` carrega `messageId`, e a view recarrega por
  evento (com recarga lenta somente enquanto um post está em andamento), sem
  polling de 3 s. `@everyone` continua sendo uma transmissão explícita. Canais
  são estáveis: não dependem mais da flag experimental `agentChannels`.

## 9. Templates, construtor e portabilidade

- `src/lib/agentTemplates.ts` contém 8 templates locais (assistente,
  pesquisador, engenheiro, revisor, redator, operações, analista, suporte).
  Cada um é um **perfil de papel**: instruções e starters alinhados a uma lista
  explícita de ferramentas (`TEMPLATE_TOOLS`), capabilities reduzidas ao mínimo
  do papel (sem computer use, delegação, criação de agentes ou Docker) e um modo
  de permissão próprio (`read_only` para pesquisa, revisão, análise e suporte;
  `edit` para assistente, engenheiro, redação e operações). Memória durável é
  ativada nos papéis que dependem de contexto entre conversas.
- `src/lib/channelTemplates.ts` reúne os 4 templates de canal: cada um referencia
  papéis de `AGENT_TEMPLATES` e um líder. A galeria
  (`AgentChannelTemplateDialog`) chama `createChannelFromTemplate` para criar a
  equipe e o canal em uma ação (detalhes na §8).
- A mesma galeria (`AgentTemplateGallery`) é a primeira aba — **Templates** — do
  editor em modo criação: escolher um card preenche identidade, instruções,
  starters, capabilities, modo de permissão e memória, e volta para a aba
  Identidade. Modelo, reserva, workspace e Docker continuam com o usuário. O
  modal continua nos atalhos da Equipe, onde o template cria o agente direto.
- “Criar com IA” (`suggest_agent`) usa o modelo selecionado para devolver um
  rascunho JSON; o editor abre com o draft e **nada é salvo sem revisão**.
- “Editar com IA” (`revise_agent`) recebe um pedido em linguagem natural,
  devolve um patch JSON, normaliza/valida no backend e abre um diálogo com o
  **diff campo a campo** (antes/depois). Só `name`, `role`, `description`,
  `department`, `instructions`, `starters` e `memoryEnabled` são revisáveis;
  avatar, rota, reserva, workspace, permissões e capabilities continuam no
  editor estruturado. Aplicar chama o mesmo `update_agent` do editor.
- Duplicar agente copia configuração (não conversas nem memórias), incluindo o
  avatar.
- Uso por agente: `get_agent_usage`/`list_agent_usage` agregam `usage_log` por
  `conversations.agent_id` (turnos, tokens de entrada/saída/raciocínio, total,
  custo e última atividade). A Equipe e a home do agente mostram esses números;
  threads de rotina/canal entram no mesmo agregado.
- Exportar gera um documento `zylara-agent` **versão 2** (JSON) com configuração
  + memórias; a importação ainda lê documentos versão 1 convertendo o `emoji`
  antigo em avatar. Importar valida versão, modelo/workspace e recria o agente.
- Arquivar/restaurar/excluir ficam na **Equipe** (página central): cada card
  ativo arquiva; a seção **Arquivados** restaura ou exclui. Excluir um agente
  ativo exige que ele não tenha outras conversas (arquivar preserva o
  histórico); excluir um agente **arquivado** remove permanentemente a persona,
  a conversa principal e todas as demais conversas, com aviso explícito no
  diálogo.
- Skills/tools/MCP e workspace são escolhidos no editor; permissões continuam
  limitadas pelo backend.

## 9.1 Delegação agente↔agente

Contrato completo: `docs/TASKS.md`.

- `agent_tasks` + `agent_task_events`; dono único, brief, aceite, orçamento,
  deadline, lease/version, `origin_conversation_id` e profundidade máxima 2.
- Tools de criação/transferência (capability `delegation`): `delegate_task`,
  `handoff_task`, `send_message`. Tools de dono, sempre disponíveis:
  `task_list`, `task_get`, `task_wait`, `task_cancel`, `accept_task`,
  `decline_task`, `update_task`, `finish_task` (escopo por dono/criador/canal).
- O scheduler Rust roda tarefas a cada 5 s em paralelo sob o governador,
  recupera leases expirados, aplica deadline, cria/reusa thread oculta com
  `task_id`, roda múltiplos turnos com orçamento e publica o resultado no canal.
- Handoff é **imediato**: muda o dono, zera `conversation_id` (o novo dono ganha
  thread própria; a antiga é desvinculada) e o destino pode recusar no primeiro
  turno com `decline_task`. Ao terminar, o resultado é entregue como mensagem
  `system` na conversa de origem; não inicia um turno automático.
- `waiting_input`/`waiting_approval`/`review` param o runner; **Retomar**
  (`resume_agent_task`) devolve a tarefa para a fila. `run_agent_task_now` inicia
  em background e retorna sem bloquear; `cancel_agent_task` encerra o turno real.
- UI: menu do agente → **Tarefas**; botão **Quadro de tarefas** na sidebar com
  colunas (incluindo encerradas), retomar, reatribuir e cancelar; diálogo
  **Atividade** centraliza pendências e turnos de fundo.

### Coordenação do líder e subagentes

Cada post em um canal com líder cria um `agent_channel_runs` em `queued`.
O scheduler admite uma execução por canal e publica a primeira resposta do
líder antes de iniciar o trabalho delegado. Tarefas e trocas diretas ficam
vinculadas ao run. Quando terminam, o líder recebe os resultados e decide
se conclui ou solicita outra rodada. A interface mostra a execução e permite
cancelar seus descendentes.

Quando os trabalhos restantes estão bloqueados, o líder recebe os motivos
para decidir se aguarda a pessoa ou cancela e delega uma substituição.
O backend registra as versões revisadas e só retoma a decisão quando o
estado das tarefas muda. O líder pode cancelar descendentes do próprio run.

O backend limita a quatro rodadas de síntese, 32 tarefas, 64 mensagens diretas
iniciadas no run e 24 horas de duração. O orçamento agregado usa os tokens e
custos reportados pelos provedores, com limites de 2 milhões de tokens,
US$ 10 e 64 turnos. Turnos já em andamento podem ultrapassar o limite antes
de reportar uso. Mensagens diretas aceitam até quatro respostas adicionais.
Trocas vinculadas ao canal validam os membros e são entregues depois da
resposta do líder. A conversa direta fora de um run mantém o comportamento
anterior quando `replyTurns` é omitido.

O claim do líder usa versão e lease renovável. Ao reiniciar o aplicativo,
turnos interrompidos são encerrados com erro para revisão de possíveis
efeitos já realizados. Execuções em fila ou aguardando tarefas podem continuar.
O cancelamento impede novas publicações do run.

Agentes com delegação e a ferramenta `task` autorizadas podem chamar os
subagentes do Code. Os filhos herdam a lista de ferramentas e as regras da
persona. O diretório privado permite exploração de leitura. Workers com
escrita exigem workspace explícito confiável, modo Autônomo e Plano inativo.
Os transcripts ficam disponíveis no diálogo de subagentes do layout.

As solicitações de aprovação e perguntas de tarefas coordenadas aparecem em
Atividade. Uma resposta a `waiting_input` é enviada pelo formulário da tarefa.
Tarefas sem run continuam sem canal interativo de aprovação.

## 9.2 Computer use

Contrato completo: `docs/COMPUTER.md`.

- Capabilities `computerUse`, `screenCapture`, `browserUse`.
- Windows local: screenshot, clique, teclado, janelas, foco e árvore de
  acessibilidade; Docker gráfico via `docker/computer/` (Xvfb + noVNC).
- `browserUse` usa o navegador local controlado por CDP (abas, endereço,
  snapshot com refs, click/type, wait, extract e download) em um perfil isolado
  por conversa; apenas http/https. O Chromium/Edge roda headless e a página é
  exibida dentro do painel Navegador, sem janela externa do sistema.
- `RiskClass::Computer` pede aprovação fora do Autônomo; o card
  mostra screenshot/alvo e só oferece permitir uma vez/negar; sem canal de
  aprovação a tool falha fechada.
- Toda ação tem sessão/registro em `computer_sessions`/`computer_actions`, sem
  texto digitado ou bytes de screenshot; rate limit por turno/hora.
- `computer_screenshot` vira imagem para modelos com visão (máx. 2/turno,
  1280 px) e texto/UI tree para modelos sem visão.
- macOS/Linux local ainda não implementados; a denylist de apps sensíveis está
  ativa. O navegador CDP desta fase é local (Windows); no Docker o navegador
  gráfico continua via screenshot/xdotool.

## 9.3 Docker de produção

Contrato completo: `docs/DOCKER.md`.

- `executionEnvironment` local/docker; imagem, rede, CPU, memória, pids e
  rootfs configuráveis; override de imagem por agente com `dockerExecution`.
- `run_command`/`run_checks`/jobs usam `docker run` com workspace em
  `/workspace`, non-root, cap-drop, no-new-privileges, read-only, tmpfs,
  limites e rede off.
- `run_code` e o terminal interativo também rodam em Docker, com cleanup de
  container no timeout/cancelamento/fechamento da aba e label
  `zylara.owner=zylara` para limpeza no boot.
- `docker_status`, `docker_pull_image`, `docker_validate_image`,
  `docker_cleanup`; imagem do computer use é separada.
- Perfil por workspace, compose/devcontainer e containers gráficos por sessão
  ainda não implementados.

## 9.4 Painel direito do agente

- Configurações → **Agentes** reúne as preferências globais do layout:
  concorrência/fila, orçamento diário, notificações de threads, política de
  navegador, apps do desktop e imagem/limites do Desktop privado. Modelo,
  instruções, workspace, permissões e capabilities continuam por persona no
  editor do agente; o composer também oferece a troca rápida de modelo e
  raciocínio (a mesma rota do editor). O chip de cache do composer do Chat e o
  segmento de cache do medidor de contexto não aparecem no layout Agentes, mas
  o **medidor de contexto** aparece no header de toda thread (o perfil Code é
  sempre usado, inclusive com workspace interno).
- `AgentPanel` é a sidebar direita do layout Agentes, com abas **Tela**,
  **Rotinas**, **Navegador** e **Dados**. Docked acima de 1120 px; overlay com
  backdrop/Escape abaixo disso. Com um canal ativo, o painel mostra o canal real
  (nome, avatares dos membros e líder) obtido por `list_agent_channels`, em vez
  de um objeto de fallback; as abas Tela/Rotinas/Navegador continuam disponíveis
  somente na thread de um membro.
- O `CodePanel` (Arquivos/Alterações/Terminal) continua **separado**: os botões
  do header alternam qual painel ocupa o dock; não há aba "Código" dentro do
  `AgentPanel`.
- Reabertura: o toggle `PanelRight` da sidebar esquerda, do header da thread e do
  canal, e o botão flutuante (`AgentPanelOpener`) das superfícies sem header
  (home e agente arquivado) trazem o painel de volta; recolhê-lo nunca deixa a
  tela sem um controle para reabri-lo.
- Estado em `uiStore` (`agentPanelOpen`, `agentPanelTab`, `agentRightPanel`) e
  largura em `sidePanelWidth`.
- Tela: desktop privado integrado por RFB com modo somente leitura e controle;
  captura local contínua no Windows; `computer_preview` é captura inicial sem
  modelo/DB. `computer_take_control`/`release_computer_control` serializam a
  transferência e a pausa bloqueia tools no backend (`COMPUTER_PAUSED`).
- Toda ação grava `computer_actions` como `pending` antes de executar e fecha em
  `ok`/`error`; boot marca pendentes como `interrupted`.
- Container gráfico por conversa (não global), sem porta gráfica publicada;
  a ponte local usa token de uso único e `docker exec`, inclusive sem rede no
  container. Cleanup no Stop/boot.
- Ações CUA: drag, scroll, move, wait e clipboard read/write.
- Política de apps (`computerAllowedApps`/`BlockedApps`) e hosts
  (`browserAllowedDomains`/`BlockedDomains`, private hosts e metadata).
- Navegador: clique/digitação reais via `Input.dispatchMouseEvent`/
  `Input.insertText`, scroll/hover/select/upload e takeover interativo no
  preview (clique + teclado quando o humano assume).
- `computerAllowUnattendedBrowser` permite navegador em rotinas sem card;
  desktop continua fail-closed.
- Rotinas/Tarefas: execuções em `agent_routine_runs`; navegador não assistido é
  opt-in e continua sujeito à política de hosts.
- Ambiente por agente em `agents.computer_environment` (`auto`,
  `private_desktop`, `this_computer`, `browser`, `off`). “Desktop na nuvem” fica
  desabilitado como **Em breve**.
- Navegador: sessão CDP local, abas/endereço/voltar/avançar/reload, frame ao
  vivo, “Assumir o controle” e encerramento. Downloads vão para
  `<workspace>/downloads` (ou pasta do app).
- Dados: identidade/modelo/capabilities, uso, memória, tarefas, fila, conversa e
  auditoria recente de computer use.

## 9.5 Sidebar esquerda do agente

- `AgentSidebar` (`src/components/agents/**`) compõe, de cima para baixo:
  `SidebarChromeRow` (quando o rail compacto não assume o chrome), masthead com
  título **Agentes**, contador de personas e cluster de ações (quadro de tarefas,
  novo agente), botão **Nova conversa** (desabilitado sem persona ativa), slot
  `agent.sidebar.header`, acionador da pesquisa integrada, faixa de atividade (`accent-soft`)
  exibida só com streams e o rodapé com as páginas do host
  (Equipe/Rotinas/Plugins), as páginas contribuídas por plugins, Configurações e
  o seletor de layout. O botão de recolher/abrir o painel direito **não** mora
  aqui: fica na chrome row do layout (`AgentTopBar`), presente em toda superfície
  (thread, home, equipe, rotinas, estatísticas e canal) e único ponto de toggle.
- Seções na ordem **Fixados → departamentos → Canais**; cada cabeçalho tem
  11 px, rótulo sentence case, contador e uma única ação (`+` dos canais).
  Departamentos são disclosure (`aria-expanded`/`aria-controls`) e permanecem
  recolhíveis durante a pesquisa. A pesquisa é feita no modal integrado; ela não
  filtra a sidebar nem altera reordenação, canais ou expansão.
  Os grupos de departamentos também são reordenáveis pelo arrasto no cabeçalho
  (e Alt+↑/↓), com a ordem persistida em `uiStore.agentDepartmentOrder`; grupos
  novos entram na posição alfabética natural.
- A linha do agente tem duas linhas (avatar, nome, papel, capacidades e total de
  conversas) e ações no hover (**+** nova conversa e **…** menu). A thread
  aninhada (28 px) mantém horário/status, contador de fila e Stop no menu.
- Reordenar por arrasto e Alt+↑/↓ continua em agentes, threads e canais; os slots
  `agent.sidebar.header`, `agent.thread.row.frame`, `agent.channel.row.frame`,
  `agent.sidebar.footer` e `sidebar.nav.before|after` são preservados.
- Com `CompactRail` ativo (`legacyLayoutEnabled: false`) os controles de chrome e
  do rodapé saem da sidebar: o rail assume as páginas do host, o seletor de
  layout e Configurações, e o rodapé fica apenas com as páginas de plugins.
- A busca integrada usa o modal `CommandPalette`: a sidebar clássica mostra um
  acionador e `Ctrl+K`/`⌘K` permanece disponível em todos os layouts. No layout
  Agentes, “Chats” reúne personas e resultados de threads/mensagens de todas as
  personas; threads privadas de canais e tarefas são excluídas. Abrir uma thread
  define primeiro a persona proprietária.
- O rail assume as ações do masthead: `action:agent-search` abre o mesmo modal por
  `commandPaletteOpen`, sem expandir a sidebar; `action:agent-task-board`
  (`agentTaskBoardOpen`) abre o quadro global com ícone kanban, e `action:agent-new`
  abre o editor de persona. O masthead mantém só título e contador, e **Nova
  conversa** continua na sidebar. As três ações são reordenáveis e persistidas
  em `railOrder.agent` como os demais ícones do rail. O **Overview**
  (`host:overview-agent`) nasce como primeiro ícone móvel, logo após marca e
  toggle da sidebar, e continua reordenável por arrasto.
- O toggle do painel direito é exclusivo da chrome row do layout (`AgentTopBar` →
  `AgentPanelButton`): não aparece no rail, nem no masthead, nem no header da
  thread/canal, nem como atalho flutuante — uma ação, um controle.

### Playbooks, sugestões e compartilhamento de arquivos

- **Playbooks** (`agent_playbooks`/`agent_playbook_runs`, `commands/playbooks.rs`)
  são fluxos reutilizáveis: cada etapa vira uma `AgentTask` encadeada e roda no
  scheduler/governor existente. Uma etapa prefixada com `!` na UI vira um gate
  `waiting_approval`, retomável pela visão **Trabalho**. Sem paralelismo, loops
  ou mutação de etapas pelo agente. A página Rotinas hospeda a edição e a
  execução; `zylara:agent-playbook-run` atualiza a UI.
- **Sugestões** são opt-in (`agent_suggestions_enabled`, default off). Regras
  determinísticas no harness emitem `TurnEvent::Suggestion` **antes** de
  `Done` (eventos após o terminal são descartados pelo renderer). A linha
  `agent_suggestions` guarda o estado; `accept`/`dismiss` são explícitos.
  Aceitar apenas prepara o prompt no composer — nunca cria rotina, memória ou
  tarefa sem outra confirmação. O card aparece na thread e na visão Trabalho.
- **Compartilhamento de arquivos** é humano e local: `share_agent_artifact`
  recebe ids e um caminho relativo, reresolve as duas conversas no backend,
  exige workspace confiável, segura a gate da conversa de destino, confina o
  destino com `safe_path` e registra `artifact_shares`. O arquivo copiado vira
  um artefato app-owned novo; apagá-lo nunca remove um arquivo do workspace.

## 10. Cache e segurança

- O prompt do agente é congelado por sessão; a memória e o estado de rotina/
  canal entram como `surface_items` voláteis.
- Mudanças de capabilities alteram o catálogo de tools e, portanto, o
  `tools_hash`/snapshot key.
- Instruções do agente são configuração, não autorização; o prompt base de
  segurança vem antes.
- A allowlist de tools/skills/MCP é aplicada no backend; o renderer não é
  autoridade.
- `update_agent` reaplica as validações do editor, mas não as restrições de um
  template de plugin: a origem do template não é persistida no `Agent`, então a
  tool pode ampliar capabilities de um persona criado a partir de template.
- Segredos nunca entram na memória ou no workspace do agente. O agente de Code
  continua sujeito ao confinamento de path, journal e aprovação.

## 11. Verificação

- `pnpm typecheck`
- `pnpm test`
- `cd src-tauri && cargo test --lib` (ou filtros `agent`, `memory`)
- `cd src-tauri && cargo check`

Testes específicos deste contrato:

- `src/lib/store/__tests__/messageQueueStore.test.ts`
- `src/components/chat/MessageQueueBar.test.tsx`
- `src/lib/__tests__/chatStore.test.ts` (streams simultâneos, fila em segundo
  plano, Enviar agora e notificações)
- `src/components/agents/AgentSidebar.test.tsx`
- `src/components/agents/AgentWorkView.test.tsx`
- `src/lib/__tests__/agentFallbackNote.test.ts`
- `src/components/agents/AgentMemoryPanel.test.tsx`
- `src/components/agents/AgentRevisionDialog.test.tsx`
- `src/components/agents/TeamView.test.tsx`
- `src-tauri/src/agents/mod.rs` (prompt, memória, rotinas, capabilities,
  export, fallback e revisão)
- `src-tauri/src/db.rs` (CRUD de agente, threads, canais, rotinas)
- `src-tauri/src/tools/memory.rs` e `src-tauri/src/tools/mod.rs` (allowlist)
- `src-tauri/src/workspace/exec.rs` (argv/hardening do Docker)
- `src/components/settings/ToolsTab.test.tsx` (ambiente Docker)
- `src-tauri/src/concurrency.rs` (governador global/por agente)
- `src-tauri/src/tools/tasks.rs` (delegação/ownership/handoff pendente)
- `src-tauri/src/db.rs` (conversa principal/backfill, fila de rotinas; tarefas:
  claim/transições/handoff/lease; auditoria de computer use; `turn_events`)
- `src-tauri/src/commands/tasks.rs` (runner multi-turno/cancelamento/heartbeat)
- `src-tauri/src/commands/turn.rs` (eventos persistidos/reattach)
- `src-tauri/src/computer/mod.rs` (backend local/Docker e ambiente por agente)
- `src-tauri/src/computer/browser.rs` (CDP local, URL policy, perfil/refs)
- `src-tauri/src/commands/routines.rs` (runs/logs de rotina)
- `src-tauri/src/tools/code/computer.rs` (browser tools/auditoria)
- `src-tauri/src/tools/code_exec.rs` (`run_code` Docker, teste `#[ignore]`)
- `src-tauri/src/terminal/mod.rs` (terminal Docker hardening)
- `src-tauri/src/harness/mod.rs` (imagens de tool para modelos com visão)
- `src/lib/__tests__/chatStore.test.ts` (reattach e notificações)
- `src/components/agents/AgentPanel.test.tsx` (Tela/Navegador)
- `src/components/agents/AgentHome.test.tsx` (conversa principal)
- `src/components/composer/Composer.agent.test.tsx` (controles da sessão na
  home do agente, rascunho do modo Plano e chip de permissão da persona)
- `src/components/settings/AgentsTab.test.tsx` (concorrência, notificações, navegador e computer use)
- `src/components/agents/AgentTaskBoardDialog.test.tsx`
- `src/components/agents/AgentActivityDialog.test.tsx`
- `src-tauri/src/commands/routines.rs` (erros repetíveis, backoff) e
  `src-tauri/src/db.rs` (fila com `attempt`, histórico com `scheduledFor`)
- `src-tauri/src/agents/mod.rs` (`routine_missed_slots`, recall de memória por
  relevância e deduplicação)
- `src-tauri/src/commands/channels.rs` (`channel_targets`, payload do evento)
- `src/components/agents/AgentChannelView.test.tsx` (recarga por evento),
  `AgentPanel.test.tsx` (canal real), `AgentMemoryPanel.test.tsx` (filtro) e
  `agentUtils.test.ts`
- `docs/TASKS.md`, `docs/COMPUTER.md`, `docs/DOCKER.md`
