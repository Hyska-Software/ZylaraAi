// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ChatMessage, ToolCallRecord } from '@/lib/types';

const openExternalUrl = vi.hoisted(() => vi.fn(async () => true));
vi.mock('./external', () => ({ openExternalUrl }));

// Imported after the mocks above.
import { useAppStore, useUiStore } from '@/lib/store';
import { listenForAgentSubagentOpenRequest } from '@/components/agents/agentSubagentOpenRequest';
import { AgentSteps } from './AgentSteps';

/** Toggles the new "raciocínio recolhido por padrão" setting. */
function setThinkingCollapsedByDefault(value: boolean): void {
  useAppStore.setState({
    settings: { ...useAppStore.getState().settings, thinkingCollapsedByDefault: value },
  });
}

/** The detailed timeline is opt-in; compact is the product default. */
function setDetailedAgentSteps(value: boolean): void {
  useAppStore.setState({
    settings: { ...useAppStore.getState().settings, detailedAgentStepsEnabled: value },
  });
}

/** The Agents work timeline is its own opt-in, independent from Chat. */
function setAgentStepViewer(value: boolean): void {
  useAppStore.setState({
    settings: { ...useAppStore.getState().settings, agentStepViewerEnabled: value },
  });
}

beforeEach(() => {
  setThinkingCollapsedByDefault(false);
  // Existing detailed-view assertions run with the opt-in switch enabled.
  setDetailedAgentSteps(true);
  useUiStore.setState({ layoutMode: 'chat' });
});

afterEach(() => {
  cleanup();
  useAppStore.setState({ composioToolkits: [] });
  setThinkingCollapsedByDefault(false);
  setDetailedAgentSteps(false);
  setAgentStepViewer(false);
  useUiStore.setState({ layoutMode: 'chat' });
});

function tool(overrides: Partial<ToolCallRecord> & Pick<ToolCallRecord, 'name'>): ToolCallRecord {
  return { id: `tool-${overrides.name}`, arguments: '{}', status: 'done', result: null, ...overrides };
}

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'm1',
    conversationId: 'c1',
    role: 'assistant',
    content: 'Resposta final.',
    status: 'complete',
    toolCalls: [],
    citations: [],
    attachments: [],
    createdAt: 1,
    ...overrides,
  };
}

const SEARCH = tool({
  name: 'web_search',
  result: JSON.stringify({
    results: [
      { title: 'MIT — IA', url: 'https://www.mit.edu/ia' },
      { title: 'USP — IA', url: 'https://usp.br/ia' },
    ],
  }),
});

const FETCH = tool({
  name: 'fetch_url',
  arguments: '{"url":"https://mit.edu/ia"}',
  result: JSON.stringify({ url: 'https://mit.edu/ia', title: 'MIT — IA', content: '…' }),
});

describe('AgentSteps', () => {
  it('shows the total thinking duration and expands into the interleaved timeline', async () => {
    const user = userEvent.setup();
    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          reasoning: 'Vou pesquisar.\n\nJá tenho a resposta.',
          toolCalls: [SEARCH, FETCH],
          usage: { durationMs: 10_000 },
          trace: [
            { reasoning: 'Vou pesquisar.', toolCalls: 1 },
            { reasoning: 'Já tenho a resposta.', toolCalls: 1 },
          ],
        })}
      />,
    );

    const header = screen.getByRole('button', { name: /Pensou por 10s/ });
    // Collapsed when the answer is ready.
    expect(screen.queryByText('Vou pesquisar.')).toBeNull();

    await user.click(header);
    await user.click(screen.getAllByRole('button', { name: 'Pensou' })[0]);
    expect(screen.getByText('Vou pesquisar.')).toBeTruthy();
    expect(screen.getByText('Encontrou 2 páginas web')).toBeTruthy();
    expect(screen.getByText('Leu 1 página')).toBeTruthy();
    expect(screen.getByRole('img', { name: /Fontes: mit\.edu, usp\.br/ })).toBeTruthy();
  });

  it('opens read pages in the browser from the timeline', async () => {
    const user = userEvent.setup();
    openExternalUrl.mockClear();
    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          reasoning: 'Vou ler a página.',
          toolCalls: [FETCH],
          trace: [{ reasoning: 'Vou ler a página.', toolCalls: 1 }],
        })}
      />,
    );

    await user.click(screen.getByRole('button', { expanded: false }));
    await user.click(screen.getByRole('button', { name: 'Abrir MIT — IA no navegador' }));
    expect(openExternalUrl).toHaveBeenCalledWith('https://mit.edu/ia');
  });

  it('streams with an auto-expanded timeline while the reasoning row stays collapsed', () => {
    const { rerender } = render(
      <AgentSteps
        streaming
        phase="tool"
        startedAt={Date.now() - 2_000}
        message={message({
          status: 'streaming',
          reasoning: 'Buscando fontes.',
          toolCalls: [tool({ name: 'web_search', status: 'running' })],
          trace: [{ reasoning: 'Buscando fontes.', toolCalls: 1 }],
        })}
      />,
    );

    expect(screen.getByRole('button', { name: /Executando ferramentas/ })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Pensou', expanded: false }),
    ).toBeTruthy();
    expect(screen.queryByText('Buscando fontes.')).toBeNull();

    rerender(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          reasoning: 'Buscando fontes.',
          toolCalls: [SEARCH],
          usage: { durationMs: 4_000 },
          trace: [{ reasoning: 'Buscando fontes.', toolCalls: 1 }],
        })}
      />,
    );

    expect(screen.getByRole('button', { name: /Pensou por 4s/ })).toBeTruthy();
    expect(screen.queryByText('Buscando fontes.')).toBeNull();
  });

  it('describes tool-only turns as a number of steps', async () => {
    const user = userEvent.setup();
    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          reasoning: null,
          toolCalls: [FETCH, { ...FETCH, id: 'tool-2', result: JSON.stringify({ url: 'https://usp.br/ia', title: 'USP — IA' }) }],
          trace: [{ reasoning: null, toolCalls: 2 }],
        })}
      />,
    );

    await user.click(screen.getByRole('button', { name: /2 passos/ }));
    expect(screen.getByText('Leu 2 páginas')).toBeTruthy();
  });

  it('renders nothing for answers without reasoning or tool calls', () => {
    const { container } = render(
      <AgentSteps streaming={false} phase={null} message={message({ reasoning: null })} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('shows running, error and file rows with readable copy', async () => {
    const user = userEvent.setup();
    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          reasoning: null,
          toolCalls: [
            tool({ name: 'create_file', summary: 'relatorio.md · 1200 bytes' }),
            tool({ name: 'fetch_url', status: 'error', result: 'ERROR: HTTP 404' }),
          ],
          trace: [
            { reasoning: null, toolCalls: 1 },
            { reasoning: null, toolCalls: 1 },
          ],
        })}
      />,
    );

    await user.click(screen.getByRole('button', { name: /2 passos/ }));
    expect(screen.getByText('Criou 1 arquivo')).toBeTruthy();
    expect(screen.getByText('relatorio.md')).toBeTruthy();
    expect(screen.getByText('Não foi possível ler a página')).toBeTruthy();
    expect(screen.getByText('HTTP 404')).toBeTruthy();
  });

  it('renders code and skill rows with their tool icons', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          reasoning: null,
          toolCalls: [
            tool({ name: 'run_code', summary: 'python · 2 arquivos · 1.2s' }),
            tool({ name: 'list_skills', result: '[]' }),
            tool({ name: 'read_skill', arguments: '{"name":"office-docx"}' }),
          ],
          trace: [{ reasoning: null, toolCalls: 3 }],
        })}
      />,
    );

    await user.click(screen.getByRole('button', { name: /3 passos/ }));
    expect(screen.getByText('Executou código · python · 2 arquivos')).toBeTruthy();
    expect(screen.getByText('Consultou as skills disponíveis')).toBeTruthy();
    expect(screen.getByText('Leu a skill office-docx')).toBeTruthy();
    // run_code → SquareTerminal; list_skills/read_skill → BookOpen.
    expect(container.querySelectorAll('.lucide-square-terminal')).toHaveLength(1);
    expect(container.querySelectorAll('.lucide-book-open')).toHaveLength(2);
  });

  it('renders artifact library rows with their tool icons and file chips', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          reasoning: null,
          toolCalls: [
            tool({ name: 'list_artifacts', summary: '3 de 10 artefatos' }),
            tool({
              name: 'read_artifact',
              summary: 'relatorio-trimestral.docx · 1.200 caracteres',
            }),
          ],
          trace: [
            { reasoning: null, toolCalls: 1 },
            { reasoning: null, toolCalls: 1 },
          ],
        })}
      />,
    );

    await user.click(screen.getByRole('button', { name: /2 passos/ }));
    expect(screen.getByText('Encontrou 3 artefatos')).toBeTruthy();
    expect(screen.getByText('Leu o artefato relatorio-trimestral.docx')).toBeTruthy();
    // The read artifact name also appears as a file chip.
    expect(screen.getByText('relatorio-trimestral.docx')).toBeTruthy();
    // list_artifacts → Library; read_artifact → FileSearch.
    expect(container.querySelectorAll('.lucide-library')).toHaveLength(1);
    expect(container.querySelectorAll('.lucide-file-search')).toHaveLength(1);
  });
});

describe('AgentSteps — raciocínio recolhido por padrão', () => {
  const reasoning = 'Analisando a pergunta.';

  function stepMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
    return message({
      reasoning,
      toolCalls: [],
      trace: [{ reasoning, toolCalls: 0 }],
      ...overrides,
    });
  }

  it('starts collapsed in the Agentes layout even when the global setting is off', () => {
    setThinkingCollapsedByDefault(false);
    setAgentStepViewer(true);
    useUiStore.setState({ layoutMode: 'agent' });
    render(
      <AgentSteps
        streaming
        phase="reasoning"
        startedAt={Date.now() - 1_000}
        message={stepMessage({ status: 'streaming' })}
      />,
    );
    expect(screen.getByRole('button', { name: /Trabalhando por / })).toBeTruthy();
    expect(screen.getByRole('button', { expanded: false })).toBeTruthy();
    // The compact line previews the reasoning; its details stay closed.
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('starts closed even while streaming and does not toggle by itself', async () => {
    const user = userEvent.setup();
    setThinkingCollapsedByDefault(true);

    const { rerender } = render(
      <AgentSteps
        streaming
        phase="reasoning"
        startedAt={Date.now() - 1_000}
        message={stepMessage({ status: 'streaming' })}
      />,
    );

    // Live header is visible, but the timeline starts collapsed.
    expect(screen.getByRole('button', { name: /Pensando/ })).toBeTruthy();
    expect(screen.getByRole('button', { expanded: false })).toBeTruthy();
    expect(screen.queryByText(reasoning)).toBeNull();

    // The end of the stream must not open (nor close) the block.
    rerender(<AgentSteps streaming={false} phase={null} message={stepMessage()} />);
    expect(screen.getByRole('button', { expanded: false })).toBeTruthy();
    expect(screen.queryByText(reasoning)).toBeNull();

    // A manual expansion still works; the reasoning row has its own toggle.
    await user.click(screen.getByRole('button', { expanded: false }));
    expect(screen.getByRole('button', { expanded: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pensou', expanded: false })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Pensou' }));
    expect(screen.getByText(reasoning)).toBeTruthy();
  });

  it('keeps a manual expansion after the streaming ends', async () => {
    const user = userEvent.setup();
    setThinkingCollapsedByDefault(true);

    const { rerender } = render(
      <AgentSteps
        streaming
        phase="reasoning"
        startedAt={Date.now() - 1_000}
        message={stepMessage({ status: 'streaming' })}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Pensando/ }));
    await user.click(screen.getByRole('button', { name: 'Pensou' }));
    expect(screen.getByText(reasoning)).toBeTruthy();

    rerender(
      <AgentSteps
        streaming={false}
        phase={null}
        message={stepMessage({ usage: { durationMs: 4_000 } })}
      />,
    );

    expect(screen.getByRole('button', { name: /Pensou por 4s/, expanded: true })).toBeTruthy();
    expect(screen.getByText(reasoning)).toBeTruthy();
  });

  it('keeps the outer auto-open/auto-collapse behavior when the setting is off (default)', () => {
    const { rerender } = render(
      <AgentSteps
        streaming
        phase="reasoning"
        startedAt={Date.now() - 1_000}
        message={stepMessage({ status: 'streaming' })}
      />,
    );

    // The outer timeline opens while streaming, but the reasoning detail
    // still starts collapsed like a tool row.
    expect(screen.getByRole('button', { name: /Pensando/, expanded: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pensou', expanded: false })).toBeTruthy();
    expect(screen.queryByText(reasoning)).toBeNull();

    rerender(
      <AgentSteps
        streaming={false}
        phase={null}
        message={stepMessage({ usage: { durationMs: 4_000 } })}
      />,
    );

    expect(screen.queryByText(reasoning)).toBeNull();
  });
});

describe('AgentSteps — apresentações e tools do harness de código', () => {
  it('não renderiza cards de apresentação no transcript (decisão de UX)', () => {
    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          toolCalls: [
            tool({
              name: 'write_file',
              presentation: {
                kind: 'file_change',
                path: 'index.html',
                change: 'created',
                added: 245,
                removed: 0,
              },
            }),
            tool({
              name: 'todo_write',
              presentation: {
                kind: 'todos',
                items: [{ content: 'Rodar os testes', status: 'in_progress' }],
              },
            }),
            tool({
              name: 'submit_plan',
              presentation: { kind: 'plan', state: 'approved', markdown: '## Plano' },
            }),
            tool({
              name: 'job_output',
              presentation: {
                kind: 'job',
                job: { id: 'job-1', command: 'pnpm dev', status: 'running', startedAt: 1 },
              },
            }),
          ],
        })}
      />,
    );

    // Os cards de tool saíram do chat: o "Thinking" resume a atividade e o
    // popover do composer concentra plano/tarefas/jobs.
    expect(screen.queryByText(/Criou index\.html/)).toBeNull();
    expect(screen.queryByRole('region', { name: 'Tarefas do agente' })).toBeNull();
    expect(screen.queryByText('Plano aprovado')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Trabalhos em segundo plano' })).toBeNull();

    // O resumo do bloco de raciocínio continua visível.
    expect(screen.getByRole('button', { name: /4 passos/ })).toBeTruthy();
  });

  it('rotula as tools do harness em pt-BR (sem nomes snake_case)', async () => {
    const user = userEvent.setup();
    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          toolCalls: [
            tool({ name: 'read_file', arguments: '{"path":"src/app.ts"}' }),
            tool({ name: 'write_file', arguments: '{"path":"src/app.ts","content":"x"}' }),
            tool({ name: 'run_command', arguments: '{"command":"pnpm test"}' }),
            tool({ name: 'submit_plan', arguments: '{"plan":"## Plano"}' }),
          ],
        })}
      />,
    );

    await user.click(screen.getByRole('button', { name: /4 passos/ }));

    expect(screen.getByRole('listitem', { name: 'Leu src/app.ts' })).toBeTruthy();
    expect(screen.getByRole('listitem', { name: 'Alterou src/app.ts' })).toBeTruthy();
    expect(screen.getByRole('listitem', { name: 'Executou pnpm test' })).toBeTruthy();
    expect(screen.getByRole('listitem', { name: 'Plano proposto' })).toBeTruthy();
    expect(screen.queryByText(/Executou read file/)).toBeNull();
    expect(screen.queryByText(/Executou submit plan/)).toBeNull();
  });

  it('mostra diff e saída de comando sob demanda, com exit code claro', async () => {
    const user = userEvent.setup();
    const diff = [
      'diff --git a/src/app.ts b/src/app.ts',
      '--- a/src/app.ts',
      '+++ b/src/app.ts',
      '@@ -1 +1 @@',
      '-const a = 1;',
      '+const a = 2;',
    ].join('\n');
    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          toolCalls: [
            tool({
              name: 'edit_file',
              arguments: '{"path":"src/app.ts","old_string":"1","new_string":"2"}',
              presentation: {
                kind: 'file_change',
                path: 'src/app.ts',
                change: 'modified',
                added: 1,
                removed: 1,
                diff,
              },
            }),
            tool({
              name: 'run_command',
              arguments: '{"command":"pnpm test"}',
              status: 'error',
              result: '[exit code: 1]\nfalhou um teste\n(duração: 42 ms)',
            }),
          ],
        })}
      />,
    );

    await user.click(screen.getByRole('button', { name: /2 passos/ }));

    // Falha de comando abre a saída por padrão e mostra o exit code.
    const commandRow = screen.getByRole('listitem', { name: 'Executou pnpm test' });
    expect(within(commandRow).getByText('exit 1')).toBeTruthy();
    expect(within(commandRow).getByText('falhou um teste')).toBeTruthy();
    expect(within(commandRow).getByText('42ms')).toBeTruthy();

    // Edit começa recolhido; expandir revela o diff com syntax highlight.
    const editRow = screen.getByRole('listitem', { name: 'Alterou src/app.ts' });
    const toggle = within(editRow).getByRole('button');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await user.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(within(editRow).getByText('@@ -1 +1 @@')).toBeTruthy();
  });

  it('usa ícones específicos e rótulos de erro acessíveis para tools de código', async () => {
    const user = userEvent.setup();
    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          toolCalls: [
            tool({ name: 'run_checks', status: 'error', result: 'saiu com código 1' }),
            tool({ name: 'todo_write', arguments: '{"todos":[]}' }),
          ],
        })}
      />,
    );

    await user.click(screen.getByRole('button', { name: /2 passos/ }));

    expect(screen.getByText('As verificações falharam')).toBeTruthy();
    expect(screen.getByText('Atualizou as tarefas')).toBeTruthy();
  });

  it('mostra o Target e o rótulo do objetivo no grupo goal (docs/goals/code-goals)', async () => {
    const user = userEvent.setup();
    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          toolCalls: [
            tool({
              name: 'goal',
              arguments: '{"action":"progress","note":"3 arquivos corrigidos"}',
              presentation: {
                kind: 'goal',
                title: 'Deixar o build verde',
                objective: 'Corrigir os erros de TypeScript.',
                status: 'active',
                autoContinue: true,
                rounds: 3,
                maxRounds: 25,
                revision: 9,
                origin: 'user',
                createdAt: 1,
                updatedAt: 2,
                lastNote: '3 arquivos corrigidos',
              },
            }),
          ],
        })}
      />,
    );

    await user.click(screen.getByRole('button', { name: /1 passo/ }));

    const label = screen.getByText('Progrediu no objetivo');
    expect(label).toBeTruthy();
    // O ícone do grupo `goal` é o `Target` (lucide), não o fallback `Wrench`.
    expect(label.closest('li')?.querySelector('.lucide-target')).toBeTruthy();
    expect(label.closest('li')?.querySelector('.lucide-wrench')).toBeNull();
  });
});

describe('AgentSteps — raciocínio em Markdown', () => {
  /** Renders one completed message whose only step is `content` as reasoning. */
  function renderTimeline(content: string) {
    return render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          reasoning: content,
          toolCalls: [],
          trace: [{ reasoning: content, toolCalls: 0 }],
        })}
      />,
    );
  }

  async function expandTimeline(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button', { expanded: false }));
    await user.click(screen.getByRole('button', { name: 'Pensou' }));
  }

  it('recolhe cada bloco de raciocínio por padrão e alterna como uma tool', async () => {
    const user = userEvent.setup();
    renderTimeline('Analisando com calma.');

    await user.click(screen.getByRole('button', { expanded: false }));

    const row = screen.getByRole('button', { name: 'Pensou', expanded: false });
    expect(screen.queryByText('Analisando com calma.')).toBeNull();

    await user.click(row);
    expect(screen.getByRole('button', { name: 'Pensou', expanded: true })).toBeTruthy();
    expect(screen.getByText('Analisando com calma.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Pensou' }));
    expect(screen.queryByText('Analisando com calma.')).toBeNull();
  });

  it('renderiza blocos, inline, tabela, código e math dentro do Thinking', async () => {
    const user = userEvent.setup();
    const markdown = [
      '### Plano',
      '',
      'Vou usar **negrito** e `código`.',
      '',
      '- item um',
      '- item dois',
      '',
      '| coluna | valor |',
      '| --- | --- |',
      '| a | 1 |',
      '',
      '```ts',
      'const valor = 1;',
      '```',
      '',
      'A fórmula $x^2$ é simples.',
    ].join('\n');
    const { container } = renderTimeline(markdown);

    await expandTimeline(user);

    // Markdown vira DOM: nada do dialeto aparece literalmente.
    expect(screen.getByRole('heading', { level: 3, name: 'Plano' })).toBeTruthy();
    expect(container.querySelector('strong')?.textContent).toBe('negrito');
    expect(container.querySelector('ul li')?.textContent).toBe('item um');
    expect(container.querySelector('table th')?.textContent).toBe('coluna');
    expect(container.querySelector('.zylara-table-wrap')).toBeTruthy();
    // Código cercado vira card com header da linguagem + ação de copiar.
    expect(screen.getByText('ts')).toBeTruthy();
    expect(container.textContent).toContain('const valor = 1;');
    expect(screen.getByRole('button', { name: 'Copiar código' })).toBeTruthy();
    // Math inline renderiza pelo KaTeX.
    expect(container.querySelector('.katex')).toBeTruthy();
    // Nenhum marcador Markdown vaza como texto.
    expect(container.textContent).not.toContain('**negrito**');
    expect(container.textContent).not.toContain('### Plano');
    expect(container.textContent).not.toContain('```');
  });

  it('renderiza alerta GitHub e task list com rótulos pt-BR no raciocínio', async () => {
    const user = userEvent.setup();
    renderTimeline(
      [
        '## Verificação',
        '',
        '> [!TIP]',
        '> Use **cache** quando possível.',
        '',
        '- [ ] pendente',
        '- [x] feito',
      ].join('\n'),
    );

    await expandTimeline(user);

    const alert = screen.getByRole('note', { name: 'Dica' });
    expect(alert.textContent).toContain('cache');
    expect(alert.textContent).not.toContain('[!TIP]');

    const pending = screen.getByRole('checkbox', { name: 'Pendente' }) as HTMLInputElement;
    const done = screen.getByRole('checkbox', { name: 'Concluído' }) as HTMLInputElement;
    expect(pending.disabled).toBe(true);
    expect(pending.checked).toBe(false);
    expect(done.checked).toBe(true);
  });

  it('aplica a variante thinking ao prosa do raciocínio', async () => {
    const user = userEvent.setup();
    const { container } = renderTimeline('Raciocínio **em Markdown**.');

    await expandTimeline(user);

    const prose = container.querySelector('.zylara-prose');
    expect(prose).toBeTruthy();
    expect(prose?.classList.contains('zylara-prose--thinking')).toBe(true);
    expect(prose?.classList.contains('text-[15px]')).toBe(false);
  });

  it('abre links externos do raciocínio pelo navegador do sistema', async () => {
    const user = userEvent.setup();
    openExternalUrl.mockClear();
    renderTimeline('Veja o [site do Zylara](https://zylara.dev/docs).');

    await expandTimeline(user);

    const link = screen.getByRole('link', { name: 'site do Zylara' });
    expect(link.getAttribute('href')).toBe('https://zylara.dev/docs');
    expect(link.getAttribute('target')).toBeNull();
    await user.click(link);
    expect(openExternalUrl).toHaveBeenCalledWith('https://zylara.dev/docs');
  });

  it('mantém raciocínio em texto puro visível com o rótulo "Pensou"', async () => {
    const user = userEvent.setup();
    const { container } = renderTimeline('Analisando a pergunta com calma.');

    // Colapsado depois que a resposta chegou.
    expect(screen.queryByText('Analisando a pergunta com calma.')).toBeNull();

    await expandTimeline(user);

    expect(screen.getByText('Pensou')).toBeTruthy();
    const paragraph = screen.getByText('Analisando a pergunta com calma.');
    expect(paragraph.tagName).toBe('P');
    expect(container.querySelector('strong')).toBeNull();
  });

  it('mostra o caret de streaming só no último bloco de raciocínio', async () => {
    const user = userEvent.setup();
    const first = '**Primeiro** raciocínio.';
    const second = '### Segundo\n\n- um\n- dois';
    const { container } = render(
      <AgentSteps
        streaming
        phase="reasoning"
        startedAt={Date.now() - 1_000}
        message={message({
          status: 'streaming',
          reasoning: `${first}\n\n${second}`,
          toolCalls: [],
          trace: [
            { reasoning: first, toolCalls: 0 },
            { reasoning: second, toolCalls: 0 },
          ],
        })}
      />,
    );

    for (const row of screen.getAllByRole('button', { name: 'Pensou' })) {
      await user.click(row);
    }

    const blocks = Array.from(container.querySelectorAll<HTMLElement>('.zylara-prose'));
    expect(blocks).toHaveLength(2);
    expect(blocks[0].classList.contains('zylara-prose--streaming')).toBe(false);
    expect(blocks[1].classList.contains('zylara-prose--streaming')).toBe(true);
  });

  it('não mostra caret quando a fase não é raciocínio', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <AgentSteps
        streaming
        phase="tool"
        startedAt={Date.now() - 1_000}
        message={message({
          status: 'streaming',
          reasoning: 'Chamando as ferramentas.',
          toolCalls: [tool({ name: 'web_search', status: 'running' })],
          trace: [{ reasoning: 'Chamando as ferramentas.', toolCalls: 1 }],
        })}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Pensou' }));

    expect(container.querySelector('.zylara-prose--streaming')).toBeNull();
    expect(container.querySelector('.zylara-prose')).toBeTruthy();
  });

  it('preserva os resumos agrupados do layout Chat com raciocínio em Markdown', async () => {
    useUiStore.setState({ layoutMode: 'chat' });
    const user = userEvent.setup();
    const reasoning = 'Vou **pesquisar** e ler as páginas.';
    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          reasoning,
          toolCalls: [SEARCH, FETCH],
          trace: [{ reasoning, toolCalls: 2 }],
        })}
      />,
    );

    await user.click(screen.getByRole('button', { expanded: false }));
    await user.click(screen.getByRole('button', { name: 'Pensou' }));

    expect(screen.getByText('Encontrou 2 páginas web')).toBeTruthy();
    expect(screen.getByText('Leu 1 página')).toBeTruthy();
    expect(screen.getByRole('img', { name: /Fontes: mit\.edu, usp\.br/ })).toBeTruthy();
    expect(screen.getByText('pesquisar').tagName).toBe('STRONG');
  });

  it('preserva as linhas por chamada do layout Code com raciocínio em Markdown', async () => {
    useUiStore.setState({ layoutMode: 'code' });
    const user = userEvent.setup();
    const reasoning = 'Vou **ler** os arquivos e rodar os testes.';
    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          reasoning,
          toolCalls: [
            tool({ name: 'read_file', arguments: '{"path":"src/app.ts"}' }),
            tool({ name: 'run_command', arguments: '{"command":"pnpm test"}' }),
          ],
          trace: [{ reasoning, toolCalls: 2 }],
        })}
      />,
    );

    await user.click(screen.getByRole('button', { expanded: false }));
    await user.click(screen.getByRole('button', { name: 'Raciocínio' }));

    expect(screen.getByRole('listitem', { name: 'Leu src/app.ts' })).toBeTruthy();
    expect(screen.getByRole('listitem', { name: 'Executou pnpm test' })).toBeTruthy();
    expect(screen.queryByText(/páginas web/)).toBeNull();
    expect(screen.getByText('ler').tagName).toBe('STRONG');
  });

  it('mostra a validação de UI como linha do layout Code', async () => {
    useUiStore.setState({ layoutMode: 'code' });
    const user = userEvent.setup();
    const reasoning = 'Vou validar a interface antes de emitir.';
    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          reasoning,
          toolCalls: [
            tool({
              name: 'validate_ui',
              result: '{"ok":true,"summary":"UI válida"}',
            }),
          ],
          trace: [{ reasoning, toolCalls: 1 }],
        })}
      />,
    );

    await user.click(screen.getByRole('button', { expanded: false }));
    await user.click(screen.getByRole('button', { name: 'Raciocínio' }));

    expect(
      screen.getByRole('listitem', { name: 'Validou a interface' }),
    ).toBeTruthy();
  });

  it('neutraliza HTML e URLs perigosas no raciocínio', async () => {
    const user = userEvent.setup();
    const { container } = renderTimeline(
      '<script>alert(1)</script>\n\n[perigo](javascript:alert(1))',
    );

    await expandTimeline(user);

    expect(container.querySelector('script')).toBeNull();
    expect(screen.queryByRole('link', { name: 'perigo' })).toBeNull();
    expect(container.textContent).toContain('perigo');
    expect(container.textContent).not.toContain('<script>');
  });
});

describe('AgentSteps — título do Thinking por layout', () => {
  const reasoning = 'Analisando a pergunta.';

  function completedMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
    return message({
      reasoning,
      toolCalls: [],
      trace: [{ reasoning, toolCalls: 0 }],
      usage: { durationMs: 10_000 },
      ...overrides,
    });
  }

  function liveMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
    return message({
      status: 'streaming',
      reasoning,
      toolCalls: [],
      trace: [{ reasoning, toolCalls: 0 }],
      ...overrides,
    });
  }

  it('mostra "Pensou por 10s" no layout Chat', () => {
    useUiStore.setState({ layoutMode: 'chat' });
    render(<AgentSteps streaming={false} phase={null} message={completedMessage()} />);

    expect(screen.getByRole('button', { name: /Pensou por 10s/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Trabalhou por/ })).toBeNull();
  });

  it('mostra "Trabalhou por 10s" no layout Code', () => {
    useUiStore.setState({ layoutMode: 'code' });
    render(<AgentSteps streaming={false} phase={null} message={completedMessage()} />);

    expect(screen.getByRole('button', { name: /Trabalhou por 10s/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Pensou por/ })).toBeNull();
  });

  it('mantém o raciocínio ao vivo com o formato de cada layout', () => {
    for (const layoutMode of ['chat', 'code'] as const) {
      useUiStore.setState({ layoutMode });
      const { unmount } = render(
        <AgentSteps
          streaming
          phase="reasoning"
          startedAt={Date.now() - 1_000}
          message={liveMessage()}
        />,
      );

      expect(
        screen.getByRole('button', {
          name: layoutMode === 'chat' ? /Pensando/ : /Trabalhando por /,
        }),
      ).toBeTruthy();
      unmount();
    }
  });

  it('mostra a ferramenta ao vivo na linha compacta do layout Code', () => {
    useUiStore.setState({ layoutMode: 'code' });
    render(
      <AgentSteps
        streaming
        phase="tool"
        startedAt={Date.now() - 1_000}
        message={liveMessage({
          reasoning: 'Vou ler o arquivo.',
          toolCalls: [
            tool({ name: 'read_file', status: 'running', arguments: '{"path":"src/app.ts"}' }),
          ],
          trace: [{ reasoning: 'Vou ler o arquivo.', toolCalls: 1 }],
        })}
      />,
    );

    const header = screen.getByRole('button', { name: /Trabalhando por /, expanded: false });
    expect(header.textContent).toContain('src/app.ts');
  });

  it('resume o trabalho sem raciocínio com o rótulo de cada layout', async () => {
    for (const layoutMode of ['chat', 'code'] as const) {
      useUiStore.setState({ layoutMode });
      const user = userEvent.setup();
      const { unmount } = render(
        <AgentSteps
          streaming={false}
          phase={null}
          message={message({
            reasoning: null,
            toolCalls: [
              tool({ name: 'read_file', arguments: '{"path":"src/app.ts"}' }),
              tool({ name: 'run_command', arguments: '{"command":"pnpm test"}' }),
            ],
            trace: [{ reasoning: null, toolCalls: 2 }],
          })}
        />,
      );

      const header = screen.getByRole('button', {
        name: layoutMode === 'chat' ? /2 passos/ : /Trabalhou/,
      });
      await user.click(header);
      expect(screen.getByRole('listitem', { name: 'Leu src/app.ts' })).toBeTruthy();
      expect(screen.getByRole('listitem', { name: 'Executou pnpm test' })).toBeTruthy();
      unmount();
    }
  });
});

describe('AgentSteps — execução separada por resposta (Code e Agentes)', () => {
  const SHELL = tool({
    id: 'tool-shell',
    name: 'run_command',
    arguments: '{"command":"pnpm test"}',
    result: 'ok',
  });
  const EDIT = tool({
    id: 'tool-edit',
    name: 'edit_file',
    arguments: '{"path":"tests/validation/834.spec"}',
    presentation: {
      kind: 'file_change',
      path: 'tests/validation/834.spec',
      change: 'modified',
      added: 1,
      removed: 1,
      diff: '--- a\n+++ b\n',
    },
  });

  function segmentedMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
    return message({
      content: 'Agora a verificação final completa desta rodada.',
      reasoning:
        'Vou checar o fixture.\n\nLocalizando o duplicado.\n\nVerificação final.',
      toolCalls: [SHELL, EDIT],
      trace: [
        {
          reasoning: 'Vou checar o fixture.',
          text: 'Ambos rejeitados (exit 65).',
          durationMs: 2_000,
          toolCalls: 1,
        },
        {
          reasoning: 'Localizando o duplicado.',
          text: 'Duplicado no 834. Localizando e corrigindo:',
          durationMs: 6_000,
          toolCalls: 1,
        },
        { reasoning: 'Verificação final.', durationMs: 4_000, toolCalls: 0 },
      ],
      usage: { durationMs: 10_000 },
      ...overrides,
    });
  }

  it('mostra a narração no corpo e fecha a execução com "Trabalhou por …"', async () => {
    const user = userEvent.setup();
    useUiStore.setState({ layoutMode: 'code' });

    render(<AgentSteps streaming={false} phase={null} message={segmentedMessage()} />);

    // Narração intermediária fora de qualquer bloco recolhido.
    expect(screen.getByText('Ambos rejeitados (exit 65).')).toBeTruthy();
    expect(screen.getByText('Duplicado no 834. Localizando e corrigindo:')).toBeTruthy();
    // Linhas de execução: tempo do trecho; a última fecha com o tempo total do turno.
    expect(
      screen.getByRole('button', { name: 'Trabalhou por 2s', expanded: false }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Trabalhou por 6s', expanded: false }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Trabalhou por 10s', expanded: false }),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Usou / })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Trabalhou por 6s' }));
    expect(screen.getByRole('listitem', { name: 'Executou pnpm test' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Raciocínio 6s' })).toBeTruthy();
  });

  it('atribui o tempo do passo que só narrou à linha de execução anterior', () => {
    useUiStore.setState({ layoutMode: 'code' });

    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          content: 'Resposta final.',
          reasoning: 'Vou checar o fixture.\n\nConcluindo.',
          toolCalls: [],
          trace: [
            { reasoning: 'Vou checar o fixture.', durationMs: 2_000, toolCalls: 0 },
            {
              reasoning: null,
              text: 'Ambos rejeitados (exit 65).',
              durationMs: 9_000,
              toolCalls: 0,
            },
            { reasoning: 'Concluindo.', durationMs: 1_000, toolCalls: 0 },
          ],
          usage: { durationMs: 12_000 },
        })}
      />,
    );

    expect(screen.getByText('Ambos rejeitados (exit 65).')).toBeTruthy();
    // The 9s model request that produced the narration counts on the line
    // above it (2s reasoning + 9s), not on the work that follows the text.
    expect(
      screen.getByRole('button', { name: 'Trabalhou por 11s', expanded: false }),
    ).toBeTruthy();
  });

  it('mostra o tempo de um passo inicial que só narrou, mesmo sem linhas de detalhe', () => {
    useUiStore.setState({ layoutMode: 'code' });

    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          content: 'Resposta final.',
          reasoning: null,
          toolCalls: [
            tool({
              name: 'read_file',
              arguments: '{"path":"src/app.ts"}',
              startedAt: 0,
              finishedAt: 250,
            }),
          ],
          trace: [
            {
              reasoning: null,
              text: 'Vou começar explorando o projeto.',
              durationMs: 7_000,
              toolCalls: 1,
            },
          ],
          usage: { durationMs: 10_000 },
        })}
      />,
    );

    expect(screen.getByText('Vou começar explorando o projeto.')).toBeTruthy();
    // The model request happened before the narration, so its 7s are shown on
    // the line above the text; the tool (0.25s) runs after it.
    expect(screen.getByRole('button', { name: 'Trabalhou por 7s' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Trabalhou por 10s' })).toBeTruthy();
  });

  it('expõe a duração do raciocínio em cada linha do bloco', async () => {
    const user = userEvent.setup();
    useUiStore.setState({ layoutMode: 'code' });

    render(<AgentSteps streaming={false} phase={null} message={segmentedMessage()} />);

    await user.click(screen.getByRole('button', { name: 'Trabalhou por 2s' }));
    expect(screen.getByRole('button', { name: 'Raciocínio 2s' })).toBeTruthy();
  });

  it('conta o tempo de raciocínio no total do turno enquanto a resposta chega', async () => {
    const user = userEvent.setup();
    useUiStore.setState({ layoutMode: 'code' });

    render(
      <AgentSteps
        streaming
        phase="text"
        startedAt={Date.now() - 12_000}
        message={message({
          status: 'streaming',
          content: 'Agora a verificação final completa desta rodada.',
          reasoning: 'Vou checar o fixture.\n\nVerificação final.',
          toolCalls: [
            tool({
              id: 'tool-shell',
              name: 'run_command',
              arguments: '{"command":"pnpm test"}',
              result: 'ok',
              startedAt: 1_000,
              finishedAt: 1_400,
            }),
          ],
          trace: [
            {
              reasoning: 'Vou checar o fixture.',
              text: 'Ambos rejeitados (exit 65).',
              durationMs: 2_000,
              toolCalls: 1,
            },
            { reasoning: 'Verificação final.', durationMs: 4_000, toolCalls: 0 },
          ],
        })}
      />,
    );

    // The stretch before the narration keeps its own work time (2s of model
    // time + 0.4s of tool).
    expect(
      screen.getByRole('button', { name: 'Trabalhou por 2s', expanded: false }),
    ).toBeTruthy();
    // The closing line is the wall clock of the turn (thinking included), not
    // the 4s of its last model request nor the 1s of tool executions.
    const closing = screen.getByRole('button', { name: 'Trabalhou por 12s', expanded: false });
    expect(closing).toBeTruthy();

    await user.click(closing);
    expect(screen.getByRole('button', { name: 'Raciocínio 4s' })).toBeTruthy();
  });

  it('mantém o bloco único no layout Chat, sem separar a execução', () => {
    useUiStore.setState({ layoutMode: 'chat' });

    render(<AgentSteps streaming={false} phase={null} message={segmentedMessage()} />);

    expect(screen.getByRole('button', { name: /Pensou por 10s/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Usou / })).toBeNull();
    expect(screen.queryByRole('button', { name: /Trabalhou por/ })).toBeNull();
    expect(screen.queryByText('Ambos rejeitados (exit 65).')).toBeNull();
  });

  it('mostra a linha compacta com duração ao vivo no layout Agentes', () => {
    setAgentStepViewer(true);
    useUiStore.setState({ layoutMode: 'agent' });

    render(
      <AgentSteps
        streaming
        phase="tool"
        startedAt={Date.now() - 1_000}
        message={segmentedMessage({
          status: 'streaming',
          toolCalls: [
            tool({
              id: 'tool-shell',
              name: 'run_command',
              status: 'running',
              arguments: '{"command":"pnpm test"}',
            }),
          ],
          trace: [
            {
              reasoning: 'Vou checar o fixture.',
              text: 'Ambos rejeitados (exit 65).',
              durationMs: 2_000,
              toolCalls: 1,
            },
          ],
        })}
      />,
    );

    expect(
      screen.getByRole('button', { name: /Trabalhando por /, expanded: false }),
    ).toBeTruthy();
    expect(screen.getByText(/pnpm test/)).toBeTruthy();
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('mantém fechado o bloco da execução corrente no layout Code', async () => {
    useUiStore.setState({ layoutMode: 'code' });
    const user = userEvent.setup();

    render(
      <AgentSteps
        streaming
        phase="tool"
        startedAt={Date.now() - 1_000}
        message={segmentedMessage({
          status: 'streaming',
          toolCalls: [
            tool({
              id: 'tool-shell',
              name: 'run_command',
              status: 'running',
              arguments: '{"command":"pnpm test"}',
            }),
          ],
          trace: [
            {
              reasoning: 'Vou checar o fixture.',
              text: 'Ambos rejeitados (exit 65).',
              durationMs: 2_000,
              toolCalls: 1,
            },
          ],
        })}
      />,
    );

    // The line follows the streamed narration but stays compact, like a
    // finished stretch; its details open only on demand.
    expect(screen.getByText('Ambos rejeitados (exit 65).')).toBeTruthy();
    const header = screen.getByRole('button', {
      name: /Trabalhando por /,
      expanded: false,
    });
    expect(header.textContent).toContain('pnpm test');
    expect(screen.queryByRole('listitem')).toBeNull();

    await user.click(header);
    const details = document.getElementById(header.getAttribute('aria-controls') ?? '') as HTMLElement;
    expect(details.className).toContain('max-h-80');
    expect(details.className).toContain('overflow-y-auto');
    expect(within(details).getByRole('listitem', { name: 'Executou pnpm test' })).toBeTruthy();
  });

  it('mostra a duração do relógio ao vivo e preserva a expansão manual até o fim', async () => {
    useUiStore.setState({ layoutMode: 'code' });
    const user = userEvent.setup();
    const liveMessage = segmentedMessage({
      status: 'streaming',
      usage: null,
      toolCalls: [
        tool({
          id: 'tool-shell',
          name: 'run_command',
          status: 'running',
          arguments: '{"command":"pnpm test"}',
        }),
      ],
      trace: [
        {
          reasoning: 'Vou checar o fixture.',
          text: 'Ambos rejeitados (exit 65).',
          durationMs: 2_000,
          toolCalls: 1,
        },
      ],
    });
    const { rerender } = render(
      <AgentSteps
        streaming
        phase="tool"
        startedAt={Date.now() - 12_000}
        message={liveMessage}
      />,
    );

    const header = screen.getByRole('button', {
      name: /Trabalhando por 12s/,
      expanded: false,
    });
    await user.click(header);
    expect(screen.getByRole('listitem', { name: 'Executou pnpm test' })).toBeTruthy();

    rerender(
      <AgentSteps
        streaming={false}
        phase={null}
        message={{ ...liveMessage, status: 'complete', usage: { durationMs: 12_000 } }}
      />,
    );
    expect(
      screen.getByRole('button', { name: /Trabalhou por 12s/, expanded: true }),
    ).toBeTruthy();
    expect(screen.getByRole('listitem', { name: 'Executou pnpm test' })).toBeTruthy();
  });

  it('mostra a linha compacta com prévia do raciocínio ao vivo', () => {
    useUiStore.setState({ layoutMode: 'code' });

    render(
      <AgentSteps
        streaming
        phase="reasoning"
        startedAt={Date.now() - 1_000}
        message={segmentedMessage({
          status: 'streaming',
          toolCalls: [
            tool({
              id: 'tool-shell',
              name: 'run_command',
              status: 'done',
              arguments: '{"command":"pnpm test"}',
              result: 'ok',
            }),
          ],
          trace: [
            {
              reasoning: 'Vou checar o fixture.',
              text: 'Ambos rejeitados (exit 65).',
              durationMs: 2_000,
              toolCalls: 1,
            },
            {
              reasoning:
                'Given this is a large project, maybe I should use teammates.',
              toolCalls: 0,
            },
          ],
        })}
      />,
    );

    expect(
      screen.getByRole('button', { name: /Trabalhando por /, expanded: false }),
    ).toBeTruthy();
    expect(
      screen.getByText('Given this is a large project, maybe I should use teammates.'),
    ).toBeTruthy();
  });
});

describe('AgentSteps — visualização compacta padrão no chat', () => {
  function compactMessage(): ChatMessage {
    return message({
      reasoning: 'Vou inspecionar.',
      toolCalls: [
        tool({ id: 'cmd', name: 'run_command', arguments: '{"command":"pnpm test"}' }),
        tool({ id: 'read-a', name: 'read_file', arguments: '{"path":"src/a.ts"}' }),
        tool({ id: 'read-b', name: 'read_file', arguments: '{"path":"src/b.ts"}' }),
        tool({ id: 'search', name: 'search_text', arguments: '{"pattern":"trace"}' }),
        tool({ id: 'tasks', name: 'todo_write', arguments: '{"todos":[]}' }),
      ],
      trace: [{ reasoning: 'Vou inspecionar.', toolCalls: 5 }],
    });
  }

  it('summarizes actions and shows every call in a capped scrollable list', async () => {
    setDetailedAgentSteps(false);
    const user = userEvent.setup();
    render(<AgentSteps streaming={false} phase={null} message={compactMessage()} />);

    const header = screen.getByRole('button', {
      name: /Executou 1 comando, leu 2 arquivos, pesquisou 1 vez e usou 1 outra ferramenta/,
    });
    expect(header.getAttribute('aria-expanded')).toBe('false');

    await user.click(header);
    const region = screen.getByRole('region', { name: /Executou 1 comando/ });
    expect(region.className).toContain('max-h-80');
    expect(region.className).toContain('overflow-y-auto');
    expect(within(region).getAllByRole('listitem')).toHaveLength(6);
    expect(
      within(region).getByRole('listitem', { name: 'Executou pnpm test' }),
    ).toBeTruthy();
    expect(within(region).getByRole('listitem', { name: 'Leu src/a.ts' })).toBeTruthy();
    expect(within(region).getByRole('listitem', { name: 'Leu src/b.ts' })).toBeTruthy();
    expect(within(region).queryByText('Leu 2 arquivos')).toBeNull();
  });

  it('keeps the reasoning expandable and the height cap active while streaming', async () => {
    setDetailedAgentSteps(false);
    const user = userEvent.setup();
    render(
      <AgentSteps
        streaming
        phase="reasoning"
        startedAt={Date.now() - 1_000}
        message={message({
          reasoning: 'Analisando.',
          toolCalls: [],
          trace: [{ reasoning: 'Analisando.', toolCalls: 0 }],
          status: 'streaming',
        })}
      />,
    );

    const region = screen.getByRole('region', { name: /Pensando/ });
    expect(region.className).toContain('max-h-80');
    await user.click(screen.getByRole('button', { name: 'Pensou', expanded: false }));
    expect(screen.getByText('Analisando.')).toBeTruthy();
  });

  it('restores the detailed timeline when the setting is enabled', async () => {
    setDetailedAgentSteps(true);
    const user = userEvent.setup();
    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          reasoning: 'Vou pesquisar.',
          toolCalls: [SEARCH, FETCH],
          trace: [{ reasoning: 'Vou pesquisar.', toolCalls: 2 }],
        })}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Raciocínio' }));
    expect(screen.getByText('Encontrou 2 páginas web')).toBeTruthy();
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('keeps the detailed view in the Code layout even with the setting off', async () => {
    setDetailedAgentSteps(false);
    useUiStore.setState({ layoutMode: 'code' });
    const user = userEvent.setup();
    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          toolCalls: [SEARCH],
          trace: [{ toolCalls: 1 }],
        })}
      />,
    );

    await user.click(screen.getByRole('button', { expanded: false }));
    expect(screen.getByText('Encontrou 2 páginas web')).toBeTruthy();
  });
});

describe('AgentSteps — primeira ação compacta no Code e Agentes', () => {
  function firstActionMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
    return message({
      content: '',
      status: 'streaming',
      reasoning: 'Vou ler o arquivo.',
      toolCalls: [
        tool({
          id: 'read-app',
          name: 'read_file',
          status: 'running',
          arguments: '{"path":"src/app.ts"}',
        }),
      ],
      // No `text` in the trace: the common first turn before any narration.
      trace: [{ reasoning: 'Vou ler o arquivo.', durationMs: 2_000, toolCalls: 1 }],
      ...overrides,
    });
  }

  it('mostra a primeira ferramenta do Code em uma linha compacta fechada', async () => {
    useUiStore.setState({ layoutMode: 'code' });
    const user = userEvent.setup();

    render(
      <AgentSteps
        streaming
        phase="tool"
        startedAt={Date.now() - 1_000}
        message={firstActionMessage()}
      />,
    );

    const header = screen.getByRole('button', { name: /Trabalhando por /, expanded: false });
    expect(header.textContent).toContain('src/app.ts');
    expect(screen.queryByRole('listitem')).toBeNull();

    await user.click(header);
    expect(screen.getByRole('listitem', { name: 'Leu src/app.ts' })).toBeTruthy();
  });

  it('aplica a mesma linha compacta no primeiro turno do layout Agentes', () => {
    setAgentStepViewer(true);
    useUiStore.setState({ layoutMode: 'agent' });

    render(
      <AgentSteps
        streaming
        phase="tool"
        startedAt={Date.now() - 1_000}
        message={firstActionMessage()}
      />,
    );

    const header = screen.getByRole('button', { name: /Trabalhando por /, expanded: false });
    expect(header.textContent).toContain('src/app.ts');
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('mostra a atualização de progresso do Agente como texto normal', () => {
    setAgentStepViewer(true);
    useUiStore.setState({ layoutMode: 'agent' });

    render(
      <AgentSteps
        streaming
        phase="tool"
        startedAt={Date.now() - 1_000}
        message={firstActionMessage({
          content: 'Resposta final.',
          trace: [
            {
              text: 'Vou revisar o contexto e depois validar o resultado.',
              toolCalls: 1,
            },
          ],
        })}
      />,
    );

    expect(
      screen.getByText('Vou revisar o contexto e depois validar o resultado.'),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /Trabalhando por /, expanded: false }),
    ).toBeTruthy();
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('fecha um turno sem narração com "Trabalhou por" e detalhes sob demanda', async () => {
    useUiStore.setState({ layoutMode: 'code' });
    const user = userEvent.setup();

    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={firstActionMessage({
          status: 'complete',
          content: 'Resposta final.',
          usage: { durationMs: 5_000 },
          toolCalls: [
            tool({
              id: 'read-app',
              name: 'read_file',
              arguments: '{"path":"src/app.ts"}',
              startedAt: 1_000,
              finishedAt: 1_004,
            }),
          ],
        })}
      />,
    );

    const header = screen.getByRole('button', { name: /Trabalhou por 5s/, expanded: false });
    expect(screen.queryByRole('listitem')).toBeNull();

    await user.click(header);
    expect(screen.getByRole('listitem', { name: 'Leu src/app.ts' })).toBeTruthy();
  });

  it('mostra a linha compacta mesmo antes de haver raciocínio ou ferramentas', () => {
    useUiStore.setState({ layoutMode: 'code' });

    render(
      <AgentSteps
        streaming
        phase="reasoning"
        startedAt={Date.now() - 1_000}
        message={message({ content: '', status: 'streaming', trace: [] })}
      />,
    );

    expect(
      screen.getByRole('button', { name: /Trabalhando/, expanded: false }),
    ).toBeTruthy();
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('mostra o ícone do app conectado nos steps do Composio', async () => {
    const user = userEvent.setup();
    useAppStore.setState({
      composioToolkits: [
        { slug: 'gmail', name: 'Gmail', logoUrl: 'https://example.test/gmail.svg' },
      ],
    });

    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          reasoning: 'Vou buscar o e-mail.',
          trace: [{ reasoning: 'Vou buscar o e-mail.', toolCalls: 1 }],
          toolCalls: [
            tool({
              name: 'composio__search',
              result: JSON.stringify({
                toolkit_connection_statuses: [{ toolkit: 'gmail' }],
              }),
            }),
          ],
        })}
      />,
    );

    const header = screen.getByRole('button', { expanded: false });
    await user.click(header);

    const logo = screen.getByRole('img', { name: 'Gmail' });
    expect(logo.getAttribute('src')).toBe('https://example.test/gmail.svg');
  });
});

describe('AgentSteps — subagent no layout Agents', () => {
  it('passa a conversa pai do passo para o pedido de abertura do modal', () => {
    setAgentStepViewer(true);
    useUiStore.setState({ layoutMode: 'agent' });
    const onRequest = vi.fn();
    const stopListening = listenForAgentSubagentOpenRequest(onRequest);

    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={
          message({
            conversationId: 'agent-parent',
            toolCalls: [
              tool({
                id: 'delegate-1',
                name: 'task',
                arguments: '{"prompt":"Revise o diff"}',
                presentation: {
                  kind: 'subagent',
                  conversationId: 'child-1',
                  subagentType: 'review',
                  description: 'Revisar o diff',
                  providerId: 'opencode-go',
                  modelId: 'deepseek-v4.1-flash',
                },
              }),
            ],
            trace: [{ toolCalls: 1 }],
          })
        }
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Trabalhou/, expanded: false }));
    fireEvent.click(screen.getByRole('button', { name: /Abrir chat/i }));

    expect(onRequest).toHaveBeenCalledWith({
      parentConversationId: 'agent-parent',
      target: expect.objectContaining({
        conversationId: 'child-1',
        taskCallId: 'delegate-1',
        subagentType: 'review',
        description: 'Revisar o diff',
      }),
    });
    stopListening();
  });
});

describe('AgentSteps — o painel de execução acompanha o fim', () => {
  interface ScrollerMetrics {
    scrollHeight: number;
    clientHeight: number;
    scrollTop: number;
  }

  /**
   * jsdom has no layout: the prototype stub makes the scroller the component
   * creates on mount measure exactly what the test controls.
   */
  function stubLayout(): ScrollerMetrics {
    const metrics: ScrollerMetrics = {
      scrollHeight: 1_200,
      clientHeight: 320,
      scrollTop: 0,
    };
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
      configurable: true,
      get: () => metrics.scrollHeight,
    });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get: () => metrics.clientHeight,
    });
    Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
      configurable: true,
      get: () => metrics.scrollTop,
      set: (value: number) => {
        metrics.scrollTop = value;
      },
    });
    return metrics;
  }

  function restoreLayout(): void {
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollHeight');
    Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight');
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollTop');
  }

  const STEPS: ToolCallRecord[] = [
    tool({
      id: 'step-shell',
      name: 'run_command',
      status: 'running',
      arguments: '{"command":"pnpm test"}',
    }),
    tool({ id: 'step-read', name: 'read_file', arguments: '{"path":"src/app.ts"}' }),
    tool({ id: 'step-search', name: 'search_text', arguments: '{"pattern":"trace"}' }),
    tool({ id: 'step-list', name: 'list_dir', arguments: '{"path":"src"}' }),
  ];

  /** One execution block that grows as the model requests more tools. */
  function liveMessage(stepCount: number): ChatMessage {
    const stepTools = STEPS.slice(0, stepCount);
    return message({
      status: 'streaming',
      usage: null,
      reasoning: null,
      toolCalls: stepTools,
      trace: stepTools.map(() => ({
        reasoning: null,
        durationMs: 1_000,
        toolCalls: 1,
      })),
    });
  }

  function renderLive(stepCount: number) {
    return (
      <AgentSteps
        streaming
        phase="tool"
        startedAt={Date.now() - 12_000}
        message={liveMessage(stepCount)}
      />
    );
  }

  afterEach(() => {
    restoreLayout();
  });

  it('abre no passo mais recente, segue o streaming e para quando o usuário rola para cima', async () => {
    useUiStore.setState({ layoutMode: 'code' });
    const metrics = stubLayout();
    const user = userEvent.setup();
    const { rerender } = render(renderLive(1));

    const header = screen.getByRole('button', {
      name: /Trabalhando por/,
      expanded: false,
    });
    await user.click(header);

    const details = document.getElementById(
      header.getAttribute('aria-controls') ?? '',
    ) as HTMLElement;
    expect(details).toBeTruthy();
    // Opens on the current execution, not on the first step of the stretch.
    expect(details.scrollTop).toBe(880);

    metrics.scrollHeight = 1_600;
    rerender(renderLive(2));
    expect(details.scrollTop).toBe(1_280);

    // The user takes the scroll back: later rows must not yank the view.
    fireEvent.wheel(details, { deltaY: -140 });
    metrics.scrollHeight = 2_000;
    rerender(renderLive(3));
    expect(details.scrollTop).toBe(1_280);

    // Back at the end, the panel resumes following the agent.
    metrics.scrollTop = metrics.scrollHeight - metrics.clientHeight;
    fireEvent.scroll(details);
    metrics.scrollHeight = 2_400;
    rerender(renderLive(4));
    expect(details.scrollTop).toBe(2_080);
  });
});

describe('AgentSteps — spinner circular no Reasoning ativo', () => {
  function liveReasoningMessage(): ChatMessage {
    return message({
      status: 'streaming',
      content: '',
      usage: null,
      reasoning: 'Analisando o pedido.',
      toolCalls: [],
      trace: [{ reasoning: 'Analisando o pedido.', toolCalls: 0 }],
    });
  }

  it('mostra o spinner no Reasoning ao vivo no layout Chat', () => {
    useUiStore.setState({ layoutMode: 'chat' });
    setDetailedAgentSteps(false);
    render(
      <AgentSteps
        streaming
        phase="reasoning"
        startedAt={Date.now() - 1_000}
        message={liveReasoningMessage()}
      />,
    );

    const reasoning = screen.getByRole('button', { name: /Pensou/ });
    expect(reasoning.querySelector('svg.animate-spin')).not.toBeNull();
    expect(reasoning.getAttribute('data-live')).toBe('true');
  });

  it('mostra o spinner no Reasoning ao vivo no layout Code', async () => {
    useUiStore.setState({ layoutMode: 'code' });
    const user = userEvent.setup();
    render(
      <AgentSteps
        streaming
        phase="reasoning"
        startedAt={Date.now() - 1_000}
        message={liveReasoningMessage()}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Trabalhando por/ }));
    const reasoning = screen.getByRole('button', { name: /^Raciocínio/ });
    expect(reasoning.querySelector('svg.animate-spin')).not.toBeNull();
    expect(reasoning.getAttribute('data-live')).toBe('true');
  });
});

describe('AgentSteps — MCP tool row', () => {
  it('renderiza a chamada MCP como linha detalhada com saída expansível', async () => {
    const user = userEvent.setup();
    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          toolCalls: [
            tool({
              id: 'mcp-1',
              name: 'mcp__fs__read_file',
              arguments: '{"path":"README.md"}',
              result: 'conteudo MCP',
              presentation: { kind: 'mcp', server: 'fs', tool: 'read_file' },
            }),
          ],
        })}
      />,
    );

    await user.click(screen.getByRole('button', { name: /1 passo/ }));

    const row = screen.getByRole('listitem', { name: 'MCP fs · read_file' });
    expect(within(row).getByText('MCP')).toBeTruthy();
    expect(within(row).getByText('fs · read_file')).toBeTruthy();

    await user.click(within(row).getByRole('button'));
    expect(within(row).getByText('conteudo MCP')).toBeTruthy();
  });
});

describe('AgentSteps — modo silencioso padrão no layout Agentes', () => {
  const READ = tool({
    id: 'quiet-read',
    name: 'read_file',
    arguments: '{"path":"src/app.ts"}',
    result: 'ok',
  });

  beforeEach(() => {
    useUiStore.setState({ layoutMode: 'agent' });
    setAgentStepViewer(false);
    // The legacy Chat detailed-steps preference must not leak into Agents.
    setDetailedAgentSteps(true);
  });

  function quietMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
    return message({
      content: 'Resposta final.',
      toolCalls: [READ],
      trace: [
        {
          reasoning: 'Vou ler o arquivo.',
          text: 'Vou revisar o contexto antes de concluir.',
          durationMs: 2_000,
          toolCalls: 1,
        },
      ],
      ...overrides,
    });
  }

  it('mostra a narração normalmente e nenhum bloco de trabalho quando concluído', () => {
    render(<AgentSteps streaming={false} phase={null} message={quietMessage()} />);

    expect(screen.getByText('Vou revisar o contexto antes de concluir.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Trabalhou/ })).toBeNull();
    expect(screen.queryByRole('button', { expanded: false })).toBeNull();
    expect(screen.queryByRole('listitem')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('mostra apenas a animação de três pontos enquanto o agente trabalha', () => {
    const { container } = render(
      <AgentSteps
        streaming
        phase="tool"
        startedAt={Date.now() - 1_000}
        message={quietMessage({
          status: 'streaming',
          content: '',
          toolCalls: [{ ...READ, status: 'running', result: null }],
        })}
      />,
    );

    expect(screen.getByText('Vou revisar o contexto antes de concluir.')).toBeTruthy();
    const status = screen.getByRole('status', { name: 'Trabalhando…' });
    expect(status.querySelectorAll('.agent-activity-dot')).toHaveLength(3);
    expect(container.querySelector('.agent-activity-dots[data-size="md"]')).not.toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('listitem')).toBeNull();
    expect(screen.queryByText(/Trabalhando por/)).toBeNull();
  });

  it('mostra somente a animação quando ainda não há narração nem conteúdo', () => {
    render(
      <AgentSteps
        streaming
        phase="reasoning"
        startedAt={Date.now() - 1_000}
        message={message({
          status: 'streaming',
          content: '',
          reasoning: 'Analisando o pedido.',
          toolCalls: [],
          trace: [{ reasoning: 'Analisando o pedido.', toolCalls: 0 }],
        })}
      />,
    );

    expect(screen.getByRole('status', { name: 'Trabalhando…' })).toBeTruthy();
    expect(screen.queryByText('Analisando o pedido.')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('remove a animação quando a resposta final começa a chegar', () => {
    render(
      <AgentSteps
        streaming
        phase="text"
        startedAt={Date.now() - 1_000}
        message={quietMessage({ status: 'streaming', content: 'Resposta em andamento.' })}
      />,
    );

    expect(screen.getByText('Vou revisar o contexto antes de concluir.')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByText('Resposta em andamento.')).toBeNull();
  });

  it('restaura o mostrador de passos quando a configuração do Agents é ativada', async () => {
    setAgentStepViewer(true);
    const user = userEvent.setup();
    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          content: 'Resposta final.',
          reasoning: 'Vou ler o arquivo.',
          toolCalls: [READ],
          trace: [{ reasoning: 'Vou ler o arquivo.', durationMs: 2_000, toolCalls: 1 }],
        })}
      />,
    );

    const header = screen.getByRole('button', {
      name: 'Trabalhou por 2s',
      expanded: false,
    });
    await user.click(header);
    expect(screen.getByRole('listitem', { name: 'Leu src/app.ts' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Raciocínio 2s' })).toBeTruthy();
  });

  it('mostra a atualização de progresso persistida sem transformar em tool ou trabalho', () => {
    const progress = tool({
      id: 'progress-quiet',
      name: 'progress_update',
      arguments: JSON.stringify({ message: 'Vou revisar os testes antes de concluir.' }),
    });
    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          content: 'Resposta final.',
          toolCalls: [progress, READ],
          trace: [{ durationMs: 2_000, toolCalls: 2 }],
        })}
      />,
    );

    const feed = screen.getByRole('list', { name: 'Atualizações de progresso do agente' });
    expect(within(feed).getByText('Vou revisar os testes antes de concluir.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Trabalhou/ })).toBeNull();
    expect(screen.getAllByRole('listitem').filter((item) => !feed.contains(item))).toHaveLength(0);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('exibe atualização, dots e a atividade da tool em execução ao lado', () => {
    const progress = tool({
      id: 'progress-live',
      name: 'progress_update',
      arguments: JSON.stringify({ message: 'Vou ler o componente principal.' }),
    });
    const runningRead = tool({
      id: 'read-running',
      name: 'read_file',
      arguments: '{"path":"src/app.ts"}',
      status: 'running',
      result: null,
    });
    render(
      <AgentSteps
        streaming
        phase="tool"
        startedAt={Date.now() - 1_000}
        message={message({
          status: 'streaming',
          content: '',
          toolCalls: [progress, runningRead],
          trace: [{ durationMs: 2_000, toolCalls: 2 }],
        })}
      />,
    );

    const feed = screen.getByRole('list', { name: 'Atualizações de progresso do agente' });
    expect(within(feed).getByText('Vou ler o componente principal.')).toBeTruthy();
    expect(screen.getByRole('status', { name: 'Trabalhando…' })).toBeTruthy();
    expect(screen.getByText('Lendo arquivos · src/app.ts')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getAllByRole('listitem').filter((item) => !feed.contains(item))).toHaveLength(0);
  });

  it('mantém o feed e oculta o progress_update na timeline quando o mostrador está ativado', async () => {
    setAgentStepViewer(true);
    const user = userEvent.setup();
    const progress = tool({
      id: 'progress-detailed',
      name: 'progress_update',
      arguments: JSON.stringify({ message: 'Vou ler o arquivo.' }),
    });
    render(
      <AgentSteps
        streaming={false}
        phase={null}
        message={message({
          content: 'Resposta final.',
          toolCalls: [progress, READ],
          trace: [{ durationMs: 2_000, toolCalls: 2 }],
        })}
      />,
    );

    const feed = screen.getByRole('list', { name: 'Atualizações de progresso do agente' });
    expect(within(feed).getByText('Vou ler o arquivo.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Trabalhou por 2s', expanded: false }));
    expect(screen.getByRole('listitem', { name: 'Leu src/app.ts' })).toBeTruthy();
    expect(screen.getAllByRole('listitem').filter((item) => !feed.contains(item))).toHaveLength(1);
  });
});
