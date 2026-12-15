# Evidências da colaboração entre agentes

## Implementação

- Fila por canal, claim por versão, lease renovável e retomada do líder.
- Tarefas e mensagens diretas vinculadas ao run, com publicação idempotente.
- Subagents do Code com identidade da persona, limites de ferramentas e workspace privado validado.
- Interface de execução, respostas a bloqueios, aprovações e transcripts de subagents.
- Recuperação de turnos interrompidos com erro explícito para revisão dos efeitos anteriores.
- Revisão de bloqueios pelo líder antes da espera, com versões das tarefas para evitar revisões repetidas.
- Consulta e cancelamento de tarefas restritos à execução, incluindo descendentes autorizados pelo líder.

## Verificação local

Os testes automatizados usam bancos temporários e provedores de teste para exercitar o harness real, incluindo delegação, leitura de arquivo por subagent e síntese. A suíte do renderer usa Vitest.

| Verificação | Resultado |
| --- | --- |
| `cargo test --lib` | 1.957 passaram, 27 ignorados. |
| `cargo check` | Concluído com warnings. |
| `pnpm test` | 4.129 testes passaram em 299 arquivos. |
| Vitest de coordenação e formulário | 4 testes passaram nos dois arquivos, incluindo resposta a bloqueio e evento fora de ordem. |
| `pnpm typecheck` | Passou. |
| `pnpm i18n:check` | Passou. |
| `pnpm build` | Passou, com aviso sobre o tamanho de alguns chunks. O catálogo gerado pelo build foi restaurado ao estado anterior. |
| `git diff --check` | Passou, com avisos de conversão CRLF/LF do Git. |

O teste `channel_worker_executes_a_subagent_and_returns_to_the_leader`
executa o harness com duas personas, resposta humana a um bloqueio,
subagent lendo um arquivo temporário e síntese final. O teste
`child_cannot_read_a_path_denied_in_the_parent_session` verifica a herança
de uma regra de negação. Os testes de banco cobrem fila, lease, nova rodada,
cancelamento e publicação única. A revisão de bloqueios e o escopo de tarefas
também têm testes de regressão.

## Teste com modelo real

Em 15/12/2026, o teste local `live_openai_channel_leader_worker_and_subagent`
passou com OpenAI e `gpt-5.6-luna`, usando a sessão ChatGPT vigente do
aplicativo. A execução criou duas personas e um canal temporários, delegou
uma tarefa, solicitou entrada humana, retomou a tarefa, leu um arquivo por
subagent e obteve a síntese do líder. A resposta humana foi fornecida pelo
teste. O teste acessou o token vigente somente para leitura e não gravou
credenciais.

Comando executado em `src-tauri`

```powershell
cargo test --lib harness::agent_loop_tests::live_openai_channel_leader_worker_and_subagent -- --ignored --exact --nocapture
```

Tokens reportados nas quatro etapas, incluindo subagents quando agregados
pelo harness, respectivamente **39.753**, **39.457**, **45.206** e **20.188**.
O provedor não informou custo em dólares nessas respostas. O teste não
estima cobrança da assinatura.

As tentativas com OpenCode Go, OpenRouter e OpenCode Zen foram recusadas por
assinatura encerrada, chave expirada e limite gratuito atingido. Os testes
ignorados dessas rotas permanecem disponíveis para uma conta válida.

A sessão visual do aplicativo não foi verificada manualmente. A interface
foi verificada por testes de componentes, tipos e build. O teste real acima
exercita o harness e a persistência pela linha de comando.
