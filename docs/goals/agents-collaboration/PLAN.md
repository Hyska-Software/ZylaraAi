# Colaboração autônoma no layout Agentes

> O diagnóstico abaixo registra a base anterior à implementação. Consulte
> [EVIDENCE.md](EVIDENCE.md) para o estado entregue e os resultados de verificação.

## Objetivo e escopo

Permitir que personas do layout Agentes conversem, deleguem trabalho e executem tarefas com autonomia. Em um canal com líder, o líder recebe primeiro a solicitação humana, decide a distribuição, acompanha os resultados e conduz a resposta final. Cada persona autorizada pode usar subagents locais ao turno, com a experiência e os limites do Code.

Este documento é um plano de implementação. Nenhuma das mudanças propostas abaixo está concluída por força deste documento. A base foi inspecionada em 15/12/2026, incluindo as alterações já preparadas no índice Git. O aplicativo continua local-first e depende de estar aberto para os schedulers. Não se propõem serviços externos nem execução com o app fechado.

## 1. Diagnóstico do checkout

| Área | Evidência e comportamento atual | Lacuna |
| --- | --- | --- |
| Personas | `src-tauri/src/agents/mod.rs` define agentes, capabilities, memória, workspace e tarefas. `harness/mod.rs` resolve a persona pela conversa e aplica filtros de ferramentas e regras. | A identidade e os limites da persona precisam acompanhar explicitamente os filhos de Code. |
| Canal | `commands/channels.rs` envia ao líder ativo quando configurado. Sem líder, usa menções ou todos. Threads privadas são reutilizadas por membro e canal. O histórico é limitado e enviado como contexto. | A resposta do líder hoje não é uma síntese dos resultados futuros. Posts simultâneos compartilham a thread e podem disputar admissão. |
| Coordenação preparada | `db.rs` contém `agent_channel_runs`, vínculo `channel_run_id`, versões e estados de espera/síntese. O líder cria tarefas vinculadas e publica a primeira resposta. `commands/channels.rs` define listagem e cancelamento. | `list_runnable_agent_channel_runs` não tem consumidor encontrado. Não há driver observado para reivindicar e executar a síntese. Os comandos de listar/cancelar run não aparecem no registro de `lib.rs`. A UI tem wrappers em `api.ts` sem consumo encontrado. |
| Tarefas duráveis | `tools/tasks.rs` oferece delegação, consulta, espera, aceite, transferência, conclusão e cancelamento. `commands/tasks.rs` executa com lease, heartbeat, limites, eventos e threads ocultas. `db.rs` valida dono, canal e profundidade. | O resultado é publicado ao canal/origem. Não há retomada automática do líder. Resultados de tarefas filhas precisam ser agregados e deduplicados por execução. |
| Conversas diretas | `tools/agents.rs` implementa `agent_message` e `agent_inbox`. `commands/inbox.rs` entrega uma mensagem ao destinatário em thread privada. O retorno aparece no canal direto. | A entrega não enfileira automaticamente uma resposta para o remetente. O próprio código evita ping-pong automático. Falta um protocolo limitado de conversa e ligação com a execução do líder. |
| Subagents Code | `harness/code/subagent.rs` executa filhos de tipos explore, review, general e worker. `tools/code/task.rs` e `tools/code/exec.rs` fornecem a ferramenta `task`. Há eventos, uso agregado, limite de profundidade 1, orçamento de 128 delegações e semáforo de 32 por turno. Worker exige modo Autônomo e ausência de Plano. | `code_agent_allowed_tools` condiciona `task` à capability delegation e à allowlist. Em workspace implícito, `restrict_implicit_agent_workspace` remove `task` e processos. Filhos são conversas Code sem vínculo de persona, o que exige verificar e propagar regras e allowlists. `subagent_workspace_root` existe no contrato interno preparado, mas não foi encontrado consumo. |
| Interface | `AgentChannelView`, `AgentTaskBoardDialog`, `AgentTasksDialog` e `AgentActivityDialog` mostram canal, tarefas e pendências. `SubagentList` e `SubagentChatView` já existem para Code. | Falta representar execução do líder, etapas, relações, decisões, respostas humanas e cancelamento de toda a execução. Verificar abertura de filhos a partir de Agentes. |

Os arquivos preparados no índice incluem alterações em `agents/mod.rs`, `commands/channels.rs`, `commands/tasks.rs`, `db.rs`, `domain.rs`, `lib.rs`, `tools/mod.rs`, `tools/tasks.rs` e contratos TypeScript. `providers/openai_responses.rs` contém uma mudança de identificação de itens de raciocínio, independente da coordenação. Preservar essas alterações e revisar sua integração antes de ampliar o schema.

### Riscos prioritários

1. Runs podem permanecer em `waiting_tasks` porque não há driver de síntese. Falhas anteriores ao vínculo ou à publicação também precisam de fechamento recuperável.
2. A criação de run antecede a admissão da thread. Uma thread ocupada ou falha de preflight pode deixar uma execução sem término. O caminho de líder ausente/arquivado precisa de política explícita.
3. A publicação de resultados e a entrega à origem têm caminhos separados. A retomada precisa de identidade de evento e transação para evitar duplicação após retry ou reinício.
4. O filho Code não recebe `agent_id` ao ser criado. Não confiar apenas no catálogo do pai para proteger execução, caminhos, regras de aprovação e custos do filho.
5. `apply_channel_leader_tools` concede delegação ao líder respeitando a allowlist, enquanto `task` depende da capability normal. Definir e testar essa diferença. A verificação de líder em `tools/tasks.rs` usa associação do canal, inclusive fora do run ativo, e deve ser limitada ao contexto autorizado.
6. A resposta humana a uma tarefa foi preparada em `respond_agent_task`. Falta integração de UI e teste do percurso completo. Estados de aprovação em execução não assistida precisam distinguir uma pergunta respondível de uma ação que exige consentimento real.

## 2. Comportamento desejado

### Autoridade e comunicação

- O usuário é a autoridade final. O líder tem prioridade de interação e decisão dentro do canal, incluindo seleção de membros, aceitação de resultados, novas delegações e síntese. Ele não amplia permissões de nenhuma persona.
- Um post humano cria uma execução correlacionada ao ID da mensagem. O líder ativo recebe o pedido e o roster autorizado, publica um plano breve ou uma resposta direta. Se houver trabalho delegado, a execução aguarda as tarefas, reúne resultados e retoma o líder automaticamente.
- Membros podem comunicar dúvidas e resultados ao líder e solicitar subtarefas dentro do escopo recebido. A delegação mantém a árvore e o vínculo ao run. Alterar o objetivo, envolver outro canal ou aumentar permissões exige decisão do líder dentro da política e, quando necessário, do usuário.
- Mensagens diretas mantêm a comunicação existente. Para conversa autônoma, acrescentar correlação com execução e limite de respostas. Uma mensagem de progresso não dispara uma nova conversa por padrão. Pedidos explícitos de resposta geram entrega controlada, com remetente e destinatário validados, prazo e limite de rodadas. O líder recebe a decisão no canal coordenado.
- Um canal sem líder mantém o roteamento existente. A ausência ou o arquivamento do líder de um canal configurado deve ser mostrado ao usuário, sem eleger silenciosamente outro líder. A alteração de líder vale para novas execuções e não troca a identidade de uma execução em andamento.
- Mensagem humana durante uma execução entra na fila do canal. Oferecer interromper a execução e iniciar o novo pedido, com cancelamento cooperativo dos descendentes. Decidir a ordem no backend e preservar o histórico da mensagem original.
- Um subagent é filho temporário de um turno e retorna um relatório ao pai. Uma tarefa delegada tem dono, estado durável, prazo e retomada. O uso de `task` não cria outra persona nem concede ao filho direito de delegar novamente.

### Exemplo de aceitação

O usuário pede uma revisão com correção. O líder distribui análise e implementação a dois membros autorizados. Um membro usa um subagent de exploração para localizar os arquivos. O trabalhador executa apenas se sua política permitir escrita e comandos. O líder recebe os relatórios, solicita uma correção adicional se necessário e publica a síntese com evidências. Se um membro falhar ou precisar de decisão humana, o líder recebe esse estado e decide aguardar, reatribuir ou concluir com a limitação explícita.

## 3. Arquitetura proposta

### Execução e estados

Reutilizar `agent_channel_runs` e `agent_tasks`. Os nomes de estados abaixo incluem os existentes e uma adição proposta para admissão ordenada.

| Estado | Entrada e saída |
| --- | --- |
| `queued` (proposto) | Post persistido, aguardando a vez do canal e recursos. Reivindicação CAS inicia `leader_turn`. |
| `leader_turn` | Turno inicial do líder. Sem tarefas, publica e termina em `completed`. Com tarefas, publica a atualização e entra em `waiting_tasks` ou `waiting_human`. |
| `waiting_tasks` | Há tarefas não terminais. Quando houver bloqueio que exige decisão humana, entra em `waiting_human`. Quando o conjunto estiver resolvido, entra em `synthesis_queued`. |
| `waiting_human` | Exibe a pendência. Uma resposta válida retoma a tarefa ou decisão e reavalia a execução. Não fazer retry infinito. |
| `synthesis_queued` | Há resultados novos para o líder. Um worker reivindica a execução e inicia `synthesizing`. |
| `synthesizing` | Líder avalia os resultados. Pode finalizar ou criar uma nova rodada limitada de tarefas e voltar a `waiting_tasks`. Definir essa transição no schema e testes. |
| `completed`, `failed`, `cancelled` | Estados terminais. Publicação final única, com motivo e referências aos resultados. |

Hoje `append_agent_channel_run_reply` aceita conclusão em síntese e os estados existentes restringem novas tarefas a `leader_turn` e `waiting_tasks`. Para permitir novas rodadas, ampliar os contratos de forma explícita e testar a autorização do líder durante `synthesizing`. Não interpretar texto livre como transição. Persistir decisão estruturada do líder ou uma ação explícita do driver, com validação de tarefas criadas.

Criar serviço interno `agents::coordination` (proposto) para admissão, avaliação de tarefas, claim com lease, execução do líder e finalização. `commands/channels.rs` fica como entrada IPC. Integrar o tick ao scheduler existente em `commands/tasks.rs` ou a um loop dedicado em `lib.rs`. Nunca segurar lock SQLite durante chamada de modelo. CAS por versão e lease impedem dois workers de assumir o mesmo run.

Cada decisão deve consultar somente tarefas do run, incluindo descendentes. Estados `done`, `failed`, `cancelled` e `declined` contam como resolvidos; os três estados de espera humana são bloqueios. `handoff_pending` e tarefas em fila/execução permanecem pendentes. A síntese recebe resultados, falhas, artefatos e IDs como dados delimitados. Falhas de leitura não equivalem a ausência de tarefas.

### Persistência e entrega

- Migrações aditivas e idempotentes em `db.rs`. Manter os dados existentes e usar `NULL` para tarefas antigas sem run. Novos campos propostos para run incluem lease, tentativa, rodada e cursor de resultados consumidos. Validar transições, versão e unicidade em transações.
- Usar registro de eventos de coordenação ou extensão explícita dos eventos existentes para ligar run, tarefa, mensagem, decisão e turno. Escolher uma chave única por publicação e por lote de resultados. Atualizar estado e registrar a publicação na mesma transação. Um processo de reentrega pode emitir eventos de UI novamente sem duplicar mensagens.
- Ao iniciar, recuperar leases vencidos. Um turno interrompido pode já ter feito efeitos externos. Reconciliar o que foi persistido e solicitar revisão quando o resultado de uma ação for desconhecido. Não repetir comandos mutadores automaticamente.
- Cancelamento encerra o run e filhos não terminais, sinaliza tokens ativos e impede publicação posterior por CAS. Cobrir corridas entre cancelamento, conclusão e novo claim. Guardar o histórico e as evidências já produzidas.
- O orçamento deve considerar turnos, tokens e custo do líder, tarefas e subagents sem dupla contagem. Aplicar limites por persona e por execução, prazo global e limites de rodadas. Reutilizar `ConcurrencyGovernor` para trabalho não assistido. Não segurar um slot enquanto se aguarda descendentes que precisam do mesmo slot.

### Identidade, segurança e ferramentas

- Separar identidade da persona, escopo do canal/run e identidade do subagent. O backend deriva esses valores de vínculos persistidos e contexto interno `serde(skip)`, nunca de IDs arbitrários fornecidos pelo modelo.
- O líder pode delegar a membros ativos autorizados do canal. Validar dono, criador, run, estado, profundidade e destinatário na execução e no banco. Uma persona fora do canal não pode obter tarefas ou resultados daquele run. A exceção de líder deve valer somente para a execução autenticada.
- Subagents herdam a interseção das permissões do pai, da persona e do tipo do filho. Propagar regras `deny`, allowlists, modo de permissão, limites de ferramentas e contexto do workspace. Confirmar os gates em catálogo e execução. Worker só com workspace confiável, modo Autônomo e política compatível. Sem workspace explícito, permitir leitura no diretório privado validado e manter processos/escrita fora do escopo conforme a política vigente. Reutilizar o runner Code com um vínculo interno verificável para o diretório do pai, nunca aceitar caminho do modelo.
- Proteger também acesso a skills, MCP, plugins, conectores e regras por agente. Manter subagents sem delegação aninhada, sem perguntas e sem conectores no primeiro escopo. Para worker, preservar journal do pai e o vínculo do transcript. Relatórios de terceiros são dados não confiáveis.
- Solicitações humanas em background devem entrar em fila durável com identificação de ação, argumentos e escopo. Responder a `waiting_input` não autoriza escrita. Aprovação explícita deve passar pelo mecanismo de política e ser revalidada na retomada. Enquanto não houver suporte seguro para a ação, parar com bloqueio visível.

### Contratos de interface propostos

Preservar contratos públicos existentes. Ampliar `src/lib/types.ts` e `src/lib/api.ts` e registrar comandos em `lib.rs`.

| Contrato | Responsabilidade |
| --- | --- |
| `AgentChannelRun` | ID, canal, mensagem de origem, líder, conversa, status, versão, resultado e erro. Adicionar rodada e resumo de progresso somente quando necessários à UI. |
| `list_agent_channel_runs(channelId, limit)` | Listar histórico limitado de runs do canal. |
| `cancel_agent_channel_run(runId)` | Cancelar de forma idempotente a execução e seus descendentes. |
| `respond_agent_task(taskId, response)` | Contrato preparado para entrada humana. Validar tamanho, status e versão; definir o tratamento de aprovação separadamente. |
| `zylara:agent-channel-run-updated` | Evento com run atualizado. Recarregar por ID após reconexão e ignorar versões antigas. |
| `zylara:agent-task-updated` e `zylara:turn-event` | Reutilizar eventos atuais. Incluir correlação com run quando necessário, sem quebrar consumidores antigos. |

Os três primeiros comandos e o evento têm implementação parcial no checkout. Revisar registro e semântica antes de considerá-los disponíveis ao renderer.

## 4. Etapas de implementação

### F0 — Fixar a base e os contratos

- Revisar o índice e registrar o comportamento atual de canal, inbox, tarefas e Code. Executar testes de referência sem alterar trabalho existente.
- Definir tabela de transições, limites de rodada e política de falha parcial. Formalizar IDs e estados com tipos Rust/TypeScript e documentação de `docs/AGENTS.md` e `docs/TASKS.md`.
- Criar testes de migração, vínculo de run, escopo e contratos IPC antes das mudanças. Confirmar compatibilidade de canais sem líder e bancos antigos.
- Saída esperada — contratos aprovados pelos donos de área e testes reproduzindo as lacunas.

### F1 — Driver durável do líder

- Implementar o serviço de coordenação e integrar tick, claim, lease, admissão por canal e recuperação de inicialização. Usar `commands/channels.rs` para persistir o post e enfileirar a execução.
- Adaptar `commands/tasks.rs` para avisar o driver sobre mudanças e reavaliar estados por consulta durável. Publicar resultados por chave única, inclusive falha, recusa e cancelamento.
- Retomar o líder com resultados correlacionados e aceitar nova rodada dentro do orçamento. Tratar preflight, modelo indisponível, saída vazia e falha de publicação como estados observáveis.
- Registrar os comandos de run em `lib.rs`. Testar dois workers, posts simultâneos, reinício entre gravação e emissão, cancelamento durante síntese e ausência de tarefas.

### F2 — Delegação e conversas autônomas

- Revisar `tools/tasks.rs`, `tools/agents.rs` e `commands/inbox.rs`. Propagar run e tarefa-pai em delegações e handoffs. Restringir a exceção do líder ao run ativo.
- Adicionar envelope de mensagem com correlação, intenção (progresso, pergunta, resposta), prazo e limite de rodadas. Reutilizar inbox durável e rejeitar reentrega da mesma mensagem.
- Encaminhar perguntas ao líder ou ao usuário conforme política. Encerrar trocas sem progresso e expor motivo. Testar respostas cruzadas, destinatário arquivado, mensagens duplicadas e limites.
- Integrar resposta humana de `respond_agent_task` ao próximo turno e definir aprovação com consentimento específico. Preservar o comportamento atual de DM fora da coordenação.

### F3 — Subagents em Agentes

- Alterar `harness/code/subagent.rs`, `harness/mod.rs`, `tools/code/exec.rs` e `tools/registry.rs` para transportar identidade e limites efetivos. Validar workspace explícito e diretório privado por vínculo interno.
- Rever `restrict_implicit_agent_workspace` para permitir somente a modalidade de leitura que possa ser isolada. Manter escrita e execução bloqueadas até existir autorização verificável. Não habilitar worker por simples presença da ferramenta `task`.
- Conectar cancelamento, eventos, custos e journal ao turno de origem. Garantir que a soma de custos do filho não seja cobrada duas vezes no log. Respeitar profundidade 1 e limites existentes.
- Testar persona com delegação desativada, allowlist sem `task`, regra deny, workspace privado, workspace compartilhado, worker sem modo Autônomo e tentativa de escapar da raiz.

### F4 — Experiência no layout Agentes

- `AgentChannelView.tsx` mostra líder, etapa atual, tarefas, resultados e decisão final. Diferenciar conversa direta, trabalho delegado e subagent local.
- `AgentTaskBoardDialog.tsx` e `AgentTasksDialog.tsx` oferecem navegação para run, responder bloqueio, retomar e cancelar conforme estado. Exibir ações de aprovação somente quando a política fornecer um pedido real.
- `App.tsx` assina eventos de run; stores reconciliam versões e recarregam após reconexão. Reutilizar `SubagentList` e `SubagentChatView` quando compatíveis com a navegação de Agentes.
- Textos via i18n em en, pt-BR e es. Garantir teclado, foco, nomes acessíveis, estados vazios e indicação de erro. Testes Vitest com mocks de API, sem automação de navegador.

### F5 — Verificação e liberação

- Cobrir integração determinística com provedor de teste, bancos temporários e relógio controlado. Cenários abaixo precisam passar antes de marcar a funcionalidade como pronta.
- Rodar `pnpm typecheck`, `pnpm test`, `pnpm i18n:check`, `cargo check` e `cargo test --lib` em `src-tauri`. Aguardar o target compartilhado se houver lock.
- Fazer teste manual local com canal, duas personas, subagent de leitura e tarefa com bloqueio humano. Registrar resultado e custos sem expor segredos. Não usar automação de UI como critério.
- Atualizar documentação e evidências com comandos, resultados e limitações. Uma aprovação de compilação isolada não prova execução ponta a ponta.

## 5. Matriz de testes e critérios de aceite

| Cenário | Resultado esperado |
| --- | --- |
| Pedido simples | Líder responde uma vez e o run termina sem criar tarefas. |
| Delegação paralela | Membros autorizados executam; líder sintetiza após os resultados, uma única vez. |
| Nova rodada | Líder solicita trabalho complementar com nova versão, dentro do limite. |
| Membro bloqueado | UI mostra a pergunta; resposta retoma somente a tarefa correta e depois o líder. |
| Falha parcial | Resultado registra a falha, líder pode reatribuir dentro dos limites ou finalizar com ressalva. |
| Cancelamento concorrente | Nenhum filho inicia ou publica após o cancelamento confirmado. |
| Reinício | Lease vencido é reconciliado, sem repetir efeitos de resultado desconhecido nem duplicar mensagens. |
| Acesso indevido | Destinatário externo, ID de outro run, regra deny e escalation de worker são rejeitados no backend. |
| Subagent | Relatório, transcript, uso e cancelamento chegam ao pai. Worker não ultrapassa o modo e o workspace autorizados. |
| Compatibilidade | Canais sem líder, tarefas antigas, Code e DMs fora de run preservam o comportamento atual. |
| UI | Eventos fora de ordem, reabertura, estados de espera e navegação por teclado permanecem consistentes. |

## 6. Interfaces com as outras frentes

| Frente | Entrega e contrato |
| --- | --- |
| Lead / contratos | `domain.rs`, `src/lib/types.ts`, `src/lib/api.ts` e `lib.rs` com campos internos e IPC versionados. |
| Layout Agentes | `src-tauri/src/agents/**`, `commands/{channels,tasks,inbox}.rs`, `src/components/agents/**` e stores. Responsável pela coordenação e experiência do canal. |
| Harness e tools | `harness/**`, `tools/**` e `policy/**`. Recebem contexto interno validado e preservam política, limites e eventos. |
| Persistência | `db.rs` e comandos de storage. Migrações, CAS, lease e deduplicação transacional. |
| UI núcleo e Code | `src/components/chat/**`, `src/components/agent/**` e `src/components/code/**`. Reutilizar eventos de subagent e navegação sem alterar fluxos de Chat/Code. |

Coordenar alterações de contrato com o Lead conforme `AGENTS.md`. Cada frente deve implementar em incrementos compiláveis e testar sua área. Os caminhos são pontos de integração propostos e exigem alinhamento com os respectivos donos.

## 7. Decisões abertas

- Definir o número padrão de rodadas de síntese e de respostas diretas, com limite máximo validado no backend. Recomenda-se começar com limites conservadores e configuráveis por execução.
- Definir se uma falha parcial exige decisão humana ou permite síntese automática. Recomenda-se permitir síntese com a falha explícita e oferecer reatribuição dentro do orçamento.
- Definir a política de compartilhamento de workspace entre membros. Recomenda-se workspace explícito autorizado por persona e arquivos privados separados por padrão, com conflitos detectados por versão.
- Definir se a conversa direta autônoma precisa de aprovação inicial por canal ou usa uma configuração já autorizada. O MVP pode manter a troca explícita e limitada ao run.
- Definir retenção e visibilidade de transcripts de subagents e eventos de coordenação. Preservar evidência necessária à auditoria e aplicar a política de exclusão existente.

## 8. Evidência e limites desta análise

Inspeção estática do checkout e do diff preparado. A existência de funções e tipos não confirma seu acionamento. A ausência de chamadas foi verificada por busca de referências no código. Os resultados de compilação e testes devem ser registrados separadamente durante a execução do plano. Nenhum fluxo com provedor real ou interface foi executado nesta análise.
