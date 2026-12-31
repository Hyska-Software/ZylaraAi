// @vitest-environment jsdom
/**
 * Transcript — origem `goal_round` (docs/goals/code-goals/PLAN.md §10.5).
 *
 * A mensagem de abertura de uma rodada automática do objetivo não é do usuário:
 * vira um divisor "Continuação do objetivo" (separator acessível), sem bolha,
 * sem copiar/editar e sem regenerar. Mensagens normais continuam idênticas.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { DEFAULT_AGENT_AVATAR } from '@/lib/agentAvatar';
import type { Agent, AgentAvatar, ChatMessage, Conversation } from '@/lib/types';
import { useAgentStore, useAppStore, useChatStore, useUiStore, type StreamingState } from '@/lib/store';
import { MessageItem } from './MessageItem';

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'm-1',
    conversationId: 'conv-code',
    role: 'user',
    content: 'Ajuste os arquivos.',
    status: 'complete',
    toolCalls: [],
    citations: [],
    attachments: [],
    createdAt: Date.now(),
    ...overrides,
  };
}

function goalRoundMessage(): ChatMessage {
  return message({ id: 'm-goal', role: 'user', content: '', origin: 'goal_round' });
}

function streaming(overrides: Partial<StreamingState> = {}): StreamingState {
  return {
    turnId: 'turn-2',
    conversationId: 'conv-code',
    assistantId: 'assistant-2',
    userMessageId: 'm-goal',
    phase: 'tool',
    step: 1,
    startedAt: Date.now(),
    turnKind: 'goal_round',
    ...overrides,
  };
}

function renderMessage(entry: ChatMessage, isStreaming = false) {
  return render(<MessageItem message={entry} isStreaming={isStreaming} isGroupStart />);
}

function setAgentBubbleFormat(value: boolean): void {
  useAppStore.setState({
    settings: { ...useAppStore.getState().settings, agentBubbleMessagesEnabled: value },
  });
}

afterEach(() => {
  cleanup();
  useChatStore.setState({ streaming: null });
  useUiStore.setState({ layoutMode: 'chat' });
  setAgentBubbleFormat(true);
});

describe('MessageItem — avatar do agente', () => {
  it('usa o ícone do agente no layout Agentes em vez do logo do app no formato atual', () => {
    setAgentBubbleFormat(false);
    useUiStore.setState({ layoutMode: 'agent' });
    useChatStore.setState({
      conversations: [
        {
          id: 'conv-agent',
          agentId: 'agent-1',
        } as Conversation,
      ],
    });
    useAgentStore.setState({
      agentsById: {
        'agent-1': {
          id: 'agent-1',
          avatar: { kind: 'emoji', value: '🔎', shape: 'rounded' },
        } as Agent,
      },
    });

    const { container } = render(
      <MessageItem
        message={message({
          id: 'a-agent',
          conversationId: 'conv-agent',
          role: 'assistant',
          content: 'Notícias analisadas.',
        })}
        isStreaming={false}
        isGroupStart
      />,
    );

    expect(screen.getByText('🔎')).toBeTruthy();
    expect(container.querySelector('img[src*="zylara-mark"]')).toBeNull();
  });

  it('oculta o avatar no formato em bolhas e renderiza Markdown na bolha limitada', () => {
    useUiStore.setState({ layoutMode: 'agent' });
    useChatStore.setState({
      conversations: [
        { id: 'conv-agent', agentId: 'agent-1' } as Conversation,
      ],
    });
    useAgentStore.setState({
      agentsById: {
        'agent-1': {
          id: 'agent-1',
          avatar: { kind: 'emoji', value: '🔎', shape: 'rounded' },
        } as Agent,
      },
    });

    const { container } = render(
      <MessageItem
        message={message({
          id: 'a-agent-bubble',
          conversationId: 'conv-agent',
          role: 'assistant',
          content: '**Pronto.** Resposta em Markdown.',
        })}
        isStreaming={false}
        isGroupStart
      />,
    );

    expect(screen.queryByText('🔎')).toBeNull();
    const bubble = container.querySelector('[data-agent-bubble-kind="answer"]');
    expect(bubble?.className).toContain('ui-agent-message-bubble');
    expect(bubble?.className).toContain('max-w-[80%]');
    expect(bubble?.querySelector('strong')?.textContent).toBe('Pronto.');
  });

  it('anima o avatar do agente enquanto a mensagem está em streaming no formato atual', () => {
    setAgentBubbleFormat(false);
    useUiStore.setState({ layoutMode: 'agent' });
    useChatStore.setState({
      conversations: [{ id: 'conv-agent', agentId: 'agent-1' } as Conversation],
    });
    useAgentStore.setState({
      agentsById: {
        'agent-1': {
          id: 'agent-1',
          avatar: { kind: 'emoji', value: '🔎', shape: 'rounded' },
        } as Agent,
      },
    });

    const entry = message({
      id: 'a-agent',
      conversationId: 'conv-agent',
      role: 'assistant',
      content: 'Analisando…',
    });
    const { container, rerender } = render(
      <MessageItem message={entry} isStreaming isGroupStart />,
    );
    expect(container.querySelector('[data-activity="running"]')).not.toBeNull();

    rerender(<MessageItem message={entry} isStreaming={false} isGroupStart />);
    expect(container.querySelector('[data-activity="idle"]')).not.toBeNull();
  });
});

describe('MessageItem — bolha com a cor do avatar do agente', () => {
  function seedAgentBubble(
    avatar: AgentAvatar,
    conversation: Partial<Conversation> = {},
  ): void {
    useChatStore.setState({
      conversations: [
        {
          id: 'conv-tint',
          mode: 'agent',
          agentId: 'agent-tint',
          channelId: null,
          ...conversation,
        } as Conversation,
      ],
    });
    useAgentStore.setState({
      agentsById: {
        'agent-tint': { id: 'agent-tint', avatar } as Agent,
      },
    });
  }

  afterEach(() => {
    useChatStore.setState({ conversations: [] });
    useAgentStore.setState({ agentsById: {} });
  });

  it('colore a bolha com a cor do mascote e tinta contrastante', () => {
    seedAgentBubble({ ...DEFAULT_AGENT_AVATAR, color: 'blue' });
    renderMessage(message({ conversationId: 'conv-tint' }));

    const bubble = screen.getByText('Ajuste os arquivos.');
    expect(bubble.getAttribute('data-agent-tint')).toBe('true');
    expect(bubble.className).toContain('ui-agent-bubble');
    expect(bubble.style.backgroundColor).toBe('rgb(88, 101, 242)');
    expect(bubble.style.color).toBe('rgb(255, 255, 255)');
  });

  it('usa texto branco na bolha rosa do agente para manter a leitura', () => {
    seedAgentBubble({ ...DEFAULT_AGENT_AVATAR, color: 'pink' });
    renderMessage(message({ conversationId: 'conv-tint' }));

    const bubble = screen.getByText('Ajuste os arquivos.');
    expect(bubble.getAttribute('data-agent-tint')).toBe('true');
    expect(bubble.className).toContain('ui-agent-bubble');
    expect(bubble.style.backgroundColor).toBe('rgb(235, 69, 158)');
    expect(bubble.style.color).toBe('rgb(255, 255, 255)');
  });

  it('reflete a cor personalizada e a atualização ao vivo do avatar', () => {
    seedAgentBubble({
      ...DEFAULT_AGENT_AVATAR,
      color: 'pink',
      colorCustom: '#12ab34',
    });
    renderMessage(message({ conversationId: 'conv-tint' }));

    const bubble = screen.getByText('Ajuste os arquivos.');
    expect(bubble.style.backgroundColor).toBe('rgb(18, 171, 52)');

    act(() => {
      useAgentStore.setState({
        agentsById: {
          'agent-tint': {
            id: 'agent-tint',
            avatar: { ...DEFAULT_AGENT_AVATAR, color: 'red' },
          } as Agent,
        },
      });
    });
    expect(bubble.style.backgroundColor).toBe('rgb(237, 66, 69)');
  });

  it('mantém a cor padrão em conversa comum e em thread de canal', () => {
    seedAgentBubble(
      { ...DEFAULT_AGENT_AVATAR, color: 'blue' },
      { mode: 'chat', agentId: null },
    );
    renderMessage(message({ conversationId: 'conv-tint' }));
    let bubble = screen.getByText('Ajuste os arquivos.');
    expect(bubble.getAttribute('data-agent-tint')).toBeNull();
    expect(bubble.className).not.toContain('ui-agent-bubble');
    expect(bubble.style.backgroundColor).toBe('');
    cleanup();

    seedAgentBubble(
      { ...DEFAULT_AGENT_AVATAR, color: 'blue' },
      { channelId: 'channel-1' },
    );
    renderMessage(message({ conversationId: 'conv-tint' }));
    bubble = screen.getByText('Ajuste os arquivos.');
    expect(bubble.getAttribute('data-agent-tint')).toBeNull();
    expect(bubble.className).not.toContain('ui-agent-bubble');
    expect(bubble.style.backgroundColor).toBe('');
  });

  it('mantém a cor padrão para avatares de imagem ou emoji', () => {
    const avatars: AgentAvatar[] = [
      { kind: 'emoji', value: '🤖', shape: 'rounded' },
      { kind: 'image', dataUrl: 'data:image/png;base64,AAAA', shape: 'circle' },
    ];
    for (const avatar of avatars) {
      seedAgentBubble(avatar);
      renderMessage(message({ conversationId: 'conv-tint' }));
      const bubble = screen.getByText('Ajuste os arquivos.');
      expect(bubble.getAttribute('data-agent-tint')).toBeNull();
      expect(bubble.className).not.toContain('ui-agent-bubble');
      expect(bubble.style.backgroundColor).toBe('');
      cleanup();
    }
  });
});

describe('MessageItem — readOnly', () => {
  it('esconde edição, regeneração e feedback, preservando cópia', () => {
    const { rerender } = render(
      <MessageItem message={message()} isStreaming={false} isGroupStart readOnly />,
    );
    expect(screen.queryByRole('button', { name: 'Editar mensagem' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Copiar mensagem' })).toBeTruthy();

    const assistant = message({
      id: 'a-1',
      role: 'assistant',
      content: 'Resposta do subagente.',
    });
    rerender(
      <MessageItem message={assistant} isStreaming={false} isGroupStart readOnly />,
    );
    expect(screen.queryByRole('button', { name: 'Regenerar resposta' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resposta útil' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resposta não útil' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Copiar resposta' })).toBeTruthy();
  });
});

describe('MessageItem — origem goal_round', () => {
  it('renderiza um divisor acessível em vez da bolha do usuário', () => {
    renderMessage(goalRoundMessage());

    const divider = screen.getByRole('separator');
    expect(divider.getAttribute('aria-label')).toContain('Continuação do objetivo');
    expect(screen.getByText('Continuação do objetivo')).toBeTruthy();
    // Sem bolha, sem editar/copiar/regenerar.
    expect(screen.queryByText('Ajuste os arquivos.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar mensagem' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copiar mensagem' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Regenerar resposta' })).toBeNull();
  });

  it('mostra o spinner/estado de andamento enquanto a rodada roda', () => {
    useChatStore.setState({ streaming: streaming() });
    renderMessage(goalRoundMessage());

    expect(screen.getByRole('separator').getAttribute('aria-label')).toBe(
      'Continuação do objetivo — rodada em andamento',
    );
    // O spinner do divisor é decorativo (o anúncio vem do aria-label).
    expect(document.querySelectorAll('.animate-spin').length).toBeGreaterThan(0);
  });

  it('não anima por streaming de outra conversa ou de turno do usuário', () => {
    useChatStore.setState({ streaming: streaming({ conversationId: 'outra' }) });
    renderMessage(goalRoundMessage());
    expect(screen.getByRole('separator').getAttribute('aria-label')).not.toContain(
      'em andamento',
    );
    cleanup();

    useChatStore.setState({ streaming: streaming({ turnKind: 'user' }) });
    renderMessage(goalRoundMessage());
    expect(screen.getByRole('separator').getAttribute('aria-label')).not.toContain(
      'em andamento',
    );
  });
});

describe('MessageItem — mensagem normal do usuário (regressão)', () => {
  it('mantém a bolha e as ações de copiar/editar', () => {
    renderMessage(message());

    expect(screen.getByText('Ajuste os arquivos.')).toBeTruthy();
    expect(screen.getByText('Ajuste os arquivos.').className).toContain('ui-user-bubble');
    expect(screen.getByRole('button', { name: 'Copiar mensagem' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Editar mensagem' })).toBeTruthy();
    expect(screen.queryByRole('separator')).toBeNull();
  });

  it('não edita enquanto um turno está em streaming', () => {
    renderMessage(message(), true);

    const edit = screen.getByRole('button', { name: 'Editar mensagem' }) as HTMLButtonElement;
    expect(edit.disabled).toBe(true);
  });

  it('quebra palavras longas sem estourar a bolha nem a coluna', () => {
    const longWord = 'a'.repeat(400);
    renderMessage(message({ content: longWord }));

    const bubble = screen.getByText(longWord);
    expect(bubble.className).toContain('wrap-anywhere');
    expect(bubble.className).not.toContain('break-words');
    expect(bubble.className).toContain('max-w-full');
    expect(bubble.parentElement?.className).toContain('max-w-[80%]');
    expect(bubble.parentElement?.className).toContain('min-w-0');
  });
});

describe('MessageItem — reações do agente', () => {
  it('mostra o selo de reação na bolha do usuário com o nome do agente', () => {
    useAgentStore.setState({
      agentsById: { 'agent-1': { id: 'agent-1', name: 'Ana' } as Agent },
    });
    useChatStore.setState({
      conversations: [{ id: 'conv-agent', mode: 'agent', agentId: 'agent-1' } as Conversation],
    });

    const { container } = render(
      <MessageItem
        message={message({
          id: 'm-reaction',
          conversationId: 'conv-agent',
          reactions: [{ emoji: '😻', agentId: 'agent-1', createdAt: 100 }],
        })}
        isStreaming={false}
        isGroupStart
      />,
    );

    expect(screen.getByText('Ajuste os arquivos.')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Ana reagiu com 😻' })).toBeTruthy();
    expect(container.querySelector('[data-agent-reactions]')).not.toBeNull();
  });

  it('não mostra selo quando a mensagem não tem reações', () => {
    const { container } = renderMessage(message());
    expect(container.querySelector('[data-agent-reactions]')).toBeNull();
  });
});

describe('MessageItem — diferenças do layout Code', () => {
  const cited = message({
    id: 'a-cited',
    role: 'assistant',
    content: 'Resposta com fontes.',
    citations: [
      { id: 'cit-1', title: 'Tauri', url: 'https://tauri.app/', siteName: 'tauri.app' },
    ],
  });

  it('omite o avatar do app e os chips de fontes no layout Code', () => {
    useUiStore.setState({ layoutMode: 'code' });

    const { container } = renderMessage(cited);

    expect(screen.getByText('Resposta com fontes.')).toBeTruthy();
    expect(container.querySelector('img[src*="zylara-mark"]')).toBeNull();
    expect(screen.queryByText('tauri.app')).toBeNull();
  });

  it('mantém o avatar e os chips de fontes no layout Chat', () => {
    useUiStore.setState({ layoutMode: 'chat' });

    const { container } = renderMessage(cited);

    expect(container.querySelector('img[src*="zylara-mark"]')).not.toBeNull();
    expect(screen.getByText('tauri.app')).toBeTruthy();
  });

  it.each([true, false])(
    'omite os chips de fontes no layout Agentes (bolhas: %s)',
    (bubbles) => {
      setAgentBubbleFormat(bubbles);
      useUiStore.setState({ layoutMode: 'agent' });

      renderMessage(cited);

      expect(screen.getByText('Resposta com fontes.')).toBeTruthy();
      expect(screen.queryByText('tauri.app')).toBeNull();
    },
  );
});

describe('MessageItem — execução separada por resposta', () => {
  function segmentedAssistant(overrides: Partial<ChatMessage> = {}): ChatMessage {
    return message({
      id: 'a-segmented',
      role: 'assistant',
      content: 'Agora a verificação final completa desta rodada.',
      toolCalls: [
        {
          id: 'tool-read',
          name: 'read_file',
          arguments: '{"path":"tests/validation/834.spec"}',
          status: 'done',
          result: 'ok',
        },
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
      ...overrides,
    });
  }

  it('mostra a narração intermediária e a resposta final no layout Code', () => {
    useUiStore.setState({ layoutMode: 'code' });

    renderMessage(segmentedAssistant());

    expect(screen.getByText('Ambos rejeitados (exit 65).')).toBeTruthy();
    expect(
      screen.getByText('Agora a verificação final completa desta rodada.'),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Trabalhou por 4s' }),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Usou / })).toBeNull();
  });

  it('não renderiza a narração intermediária no layout Chat', () => {
    useUiStore.setState({ layoutMode: 'chat' });

    renderMessage(segmentedAssistant());

    expect(screen.queryByText('Ambos rejeitados (exit 65).')).toBeNull();
    expect(
      screen.getByText('Agora a verificação final completa desta rodada.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Usou / })).toBeNull();
    expect(screen.queryByRole('button', { name: /Trabalhou por/ })).toBeNull();
  });
});

describe('MessageItem — modo silencioso no layout Agentes', () => {
  function setAgentStepViewer(value: boolean): void {
    useAppStore.setState({
      settings: { ...useAppStore.getState().settings, agentStepViewerEnabled: value },
    });
  }

  function setChatDetailedSteps(value: boolean): void {
    useAppStore.setState({
      settings: { ...useAppStore.getState().settings, detailedAgentStepsEnabled: value },
    });
  }

  function quietAssistant(overrides: Partial<ChatMessage> = {}): ChatMessage {
    return message({
      id: 'a-quiet',
      conversationId: 'conv-quiet',
      role: 'assistant',
      content: '',
      status: 'streaming',
      ...overrides,
    });
  }

  beforeEach(() => {
    useUiStore.setState({ layoutMode: 'agent' });
    setAgentStepViewer(false);
    setChatDetailedSteps(false);
  });

  afterEach(() => {
    setAgentStepViewer(false);
    setChatDetailedSteps(false);
    useUiStore.setState({ layoutMode: 'chat' });
  });

  it('mostra apenas a animação ao aguardar a primeira resposta', () => {
    render(
      <MessageItem
        message={quietAssistant()}
        isStreaming
        isGroupStart
        streamPhase="starting"
        streamStartedAt={Date.now()}
      />,
    );

    const status = screen.getByRole('status', { name: 'Trabalhando…' });
    expect(status.querySelectorAll('.agent-activity-dot')).toHaveLength(3);
    expect(screen.queryByText('Gerando resposta…')).toBeNull();
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('mostra apenas a animação durante ferramentas, sem raciocínio nem bloco de trabalho', () => {
    render(
      <MessageItem
        message={quietAssistant({
          reasoning: 'Analisando o pedido.',
          toolCalls: [
            {
              id: 'read-quiet',
              name: 'read_file',
              arguments: '{"path":"src/app.ts"}',
              status: 'running',
              result: null,
            },
          ],
          trace: [{ reasoning: 'Analisando o pedido.', toolCalls: 1 }],
        })}
        isStreaming
        isGroupStart
        streamPhase="tool"
        streamStartedAt={Date.now()}
      />,
    );

    expect(screen.getByRole('status', { name: 'Trabalhando…' })).toBeTruthy();
    expect(screen.queryByText('Analisando o pedido.')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('listitem')).toBeNull();
  });

  it('exibe narração e resposta final sem animação quando o texto começa a chegar', () => {
    render(
      <MessageItem
        message={quietAssistant({
          content: 'Resposta final em andamento.',
          toolCalls: [
            {
              id: 'read-quiet',
              name: 'read_file',
              arguments: '{"path":"src/app.ts"}',
              status: 'done',
              result: 'ok',
            },
          ],
          trace: [
            {
              reasoning: null,
              text: 'Vou revisar o contexto.',
              durationMs: 2_000,
              toolCalls: 1,
            },
          ],
        })}
        isStreaming
        isGroupStart
        streamPhase="text"
        streamStartedAt={Date.now()}
      />,
    );

    expect(screen.getByText('Vou revisar o contexto.')).toBeTruthy();
    expect(screen.getByText('Resposta final em andamento.')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('troca a cápsula de retry pela animação no modo silencioso', () => {
    render(
      <MessageItem
        message={quietAssistant()}
        isStreaming
        isGroupStart
        streamPhase="retrying"
        streamStartedAt={Date.now()}
      />,
    );

    expect(screen.getByRole('status', { name: 'Trabalhando…' })).toBeTruthy();
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('mantém o feedback do agente como bolha própria antes da resposta final, sem mostrador de trabalho', () => {
    const { container } = render(
      <MessageItem
        message={quietAssistant({
          content: 'Resposta final.',
          status: 'complete',
          toolCalls: [
            {
              id: 'progress-quiet',
              name: 'progress_update',
              arguments: JSON.stringify({ message: 'Vou revisar os testes antes de concluir.' }),
              status: 'done',
              result: 'ok',
            },
            {
              id: 'read-quiet',
              name: 'read_file',
              arguments: '{"path":"src/app.ts"}',
              status: 'done',
              result: 'ok',
            },
          ],
          trace: [{ durationMs: 2_000, toolCalls: 2 }],
        })}
        isStreaming={false}
        isGroupStart
      />,
    );

    const progress = container.querySelector('[data-agent-bubble-kind="progress"]');
    const answer = container.querySelector('[data-agent-bubble-kind="answer"]');
    expect(progress?.textContent).toContain('Vou revisar os testes antes de concluir.');
    expect(answer?.textContent).toContain('Resposta final.');
    expect(screen.queryByRole('list', { name: 'Atualizações de progresso do agente' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Trabalhou/ })).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('não mostra o bloco de trabalho quando só os passos detalhados do Chat estão ligados', () => {
    setChatDetailedSteps(true);
    const { container } = render(
      <MessageItem
        message={quietAssistant({
          content: 'Resposta final.',
          status: 'complete',
          reasoning: 'Vou ler o arquivo.',
          toolCalls: [
            {
              id: 'read-quiet',
              name: 'read_file',
              arguments: '{"path":"src/app.ts"}',
              status: 'done',
              result: 'ok',
            },
          ],
          trace: [{ reasoning: 'Vou ler o arquivo.', durationMs: 2_000, toolCalls: 1 }],
        })}
        isStreaming={false}
        isGroupStart
      />,
    );

    expect(container.querySelector('[data-agent-bubble-kind="answer"]')?.textContent).toContain(
      'Resposta final.',
    );
    expect(screen.queryByRole('button', { name: /Trabalhou/ })).toBeNull();
    expect(screen.queryByText(/Trabalhou por/)).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('separa a pílula de trabalho da última bolha no formato em bolhas', () => {
    setAgentBubbleFormat(true);
    const { container, unmount } = render(
      <MessageItem
        message={quietAssistant({
          content: '',
          toolCalls: [
            {
              id: 'progress-spacing',
              name: 'progress_update',
              arguments: JSON.stringify({ message: 'Vou consultar as páginas de tecnologia.' }),
              status: 'done',
              result: 'ok',
            },
          ],
          trace: [{ durationMs: 1_000, toolCalls: 1 }],
        })}
        isStreaming
        isGroupStart
        streamPhase="tool"
        streamStartedAt={Date.now()}
      />,
    );

    expect(container.querySelector('[data-agent-bubble-kind="progress"]')).not.toBeNull();
    const status = screen.getByRole('status', { name: 'Trabalhando…' });
    expect(status.parentElement?.parentElement?.className).toContain('mt-1.5');
    unmount();

    render(
      <MessageItem
        message={quietAssistant({ content: '', toolCalls: [], trace: [] })}
        isStreaming
        isGroupStart
        streamPhase="starting"
        streamStartedAt={Date.now()}
      />,
    );
    const loneStatus = screen.getByRole('status', { name: 'Trabalhando…' });
    expect(loneStatus.parentElement?.parentElement?.className ?? '').not.toContain('mt-1.5');
  });

  it('restaura o mostrador de passos quando a configuração é ativada', () => {
    setAgentStepViewer(true);
    render(
      <MessageItem
        message={quietAssistant({
          content: 'Resposta final.',
          status: 'complete',
          reasoning: 'Vou ler o arquivo.',
          toolCalls: [
            {
              id: 'read-quiet',
              name: 'read_file',
              arguments: '{"path":"src/app.ts"}',
              status: 'done',
              result: 'ok',
            },
          ],
          trace: [{ reasoning: 'Vou ler o arquivo.', durationMs: 2_000, toolCalls: 1 }],
        })}
        isStreaming={false}
        isGroupStart
      />,
    );

    expect(
      screen.getByRole('button', { name: 'Trabalhou por 2s', expanded: false }),
    ).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('MessageItem — falha persistida', () => {
  it('mostra o texto parcial, a dica e o retry quando o erro é transitório', () => {
    renderMessage(
      message({
        id: 'a-fail',
        role: 'assistant',
        content: 'Resposta parcial',
        status: 'complete',
        error: {
          message: 'stream interrupted',
          code: 'stream_interrupted',
          hint: 'O stream terminou antes da resposta completa; tente novamente.',
          retryable: true,
          attempts: 3,
        },
      }),
    );

    expect(screen.getByText('Resposta parcial')).toBeTruthy();
    expect(screen.getByText(/O stream terminou antes da resposta completa/i)).toBeTruthy();
    expect(screen.getByText(/Falhou após 3 tentativas/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeTruthy();
  });

  it('esconde o retry quando a falha é permanente', () => {
    renderMessage(
      message({
        id: 'a-fail',
        role: 'assistant',
        content: '',
        status: 'error',
        error: {
          message: 'quota',
          code: 'plan_limit',
          hint: 'Limite de uso atingido.',
          retryable: false,
          attempts: 1,
        },
      }),
    );

    expect(screen.getByText('Limite de uso atingido.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull();
  });

  it('oferece Continuar quando o turno guardou um ponto de retomada', () => {
    useChatStore.setState({ streaming: null });
    renderMessage(
      message({
        id: 'a-resume',
        role: 'assistant',
        content: 'Narração do passo 1',
        status: 'error',
        error: {
          message: 'gateway indisponível',
          code: 'upstream_error',
          retryable: true,
          attempts: 2,
        },
        resumeState: {
          version: 1,
          turnId: 'turn-1',
          step: 2,
          turnKind: 'user',
          profile: 'chat',
          reason: 'provider_error',
          options: { webSearch: true, createFiles: true, runCode: true },
          stopContinuations: 0,
          updatedAt: 10,
        },
      }),
    );

    expect(screen.getByRole('button', { name: 'Continuar' })).toBeTruthy();
    // Retry (regenerate) still exists, but Continue is the primary action.
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeTruthy();
  });

  it('não oferece Continuar sem ponto de retomada', () => {
    useChatStore.setState({ streaming: null });
    renderMessage(
      message({
        id: 'a-fail',
        role: 'assistant',
        content: 'Resposta parcial',
        status: 'complete',
        error: { message: 'quota', retryable: true, attempts: 1 },
      }),
    );

    expect(screen.queryByRole('button', { name: 'Continuar' })).toBeNull();
  });
});

describe('MessageItem — superfícies Clesson', () => {
  it('usa cápsula viva com spinner circular enquanto a resposta é gerada', () => {
    render(
      <MessageItem
        message={message({
          id: 'a-live',
          role: 'assistant',
          content: '',
          status: 'streaming',
        })}
        isStreaming
        isGroupStart
        streamPhase="starting"
      />,
    );

    const status = screen.getByRole('status');
    expect(status.className).toContain('ui-chat-capsule');
    expect(status.getAttribute('data-live')).toBe('true');
    expect(status.querySelector('svg.animate-spin')).not.toBeNull();
    expect(status.querySelector('.ui-chat-typing-dot')).toBeNull();
    expect(status.textContent).toContain('Gerando resposta');
  });

  it('renderiza a falha como alerta Clesson com tone danger', () => {
    renderMessage(
      message({
        id: 'a-alert',
        role: 'assistant',
        content: '',
        status: 'error',
        error: {
          message: 'quota',
          code: 'plan_limit',
          hint: 'Limite de uso atingido.',
          retryable: false,
          attempts: 1,
        },
      }),
    );

    const alert = screen.getByRole('alert');
    expect(alert.className).toContain('ui-chat-alert');
    expect(alert.getAttribute('data-tone')).toBe('danger');
  });
});
