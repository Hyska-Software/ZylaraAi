// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type {
  ChatMessage,
  Conversation,
  ConversationDetail,
  SubagentLiveState,
  ToolCallRecord,
} from '@/lib/types';

const mocks = vi.hoisted(() => ({
  listSubagentConversations: vi.fn(),
  getConversation: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));

import { useChatStore } from '@/lib/store';
import { requestOpenAgentSubagent } from './agentSubagentOpenRequest';
import { AgentSubagentsDialog } from './AgentSubagentsDialog';

function child(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: 'child-1',
    title: 'Subagente: Revisar o diff',
    createdAt: 100,
    updatedAt: 200,
    pinned: false,
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
    messageCount: 2,
    lastStatus: 'complete',
    parentConversationId: 'parent-1',
    subagentTaskCallId: 'task-1',
    subagentType: 'review',
    mode: 'code',
    ...overrides,
  };
}

function parentMessage(toolCalls: ToolCallRecord[]): ChatMessage {
  return {
    id: 'message-1',
    conversationId: 'parent-1',
    role: 'assistant',
    content: '',
    status: 'complete',
    toolCalls,
    citations: [],
    attachments: [],
    createdAt: 1,
  };
}

function chatMessage(overrides: Partial<ChatMessage>): ChatMessage {
  return {
    id: 'msg-1',
    conversationId: 'child-1',
    role: 'assistant',
    content: '',
    status: 'complete',
    toolCalls: [],
    citations: [],
    attachments: [],
    createdAt: 1,
    ...overrides,
  };
}

function liveState(overrides: Partial<SubagentLiveState> = {}): SubagentLiveState {
  return {
    taskCallId: 'task-1',
    conversationId: 'child-1',
    subagentType: 'review',
    description: 'Revisar o diff',
    prompt: 'Revise o diff atual',
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
    status: 'running',
    startedAt: 100,
    steps: 1,
    text: '',
    reasoning: '',
    trace: [],
    toolCalls: [],
    ...overrides,
  };
}

describe('AgentSubagentsDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listSubagentConversations.mockResolvedValue([]);
    mocks.getConversation.mockResolvedValue(null);
    useChatStore.setState({
      messagesByConversation: {},
      streamsByConversation: {},
      streaming: null,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('renders an icon-only accessible trigger for the agent thread header', () => {
    render(<AgentSubagentsDialog conversationId="parent-1" iconOnly />);
    const button = screen.getByRole('button', { name: 'Subagentes' });
    expect(button.textContent).toBe('');
    expect(button.getAttribute('title')).toBe('Subagentes');
  });

  it('opens with the modal header and empty state, and closes from the footer', async () => {
    render(<AgentSubagentsDialog conversationId="parent-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Subagentes' }));
    const dialog = await screen.findByRole('dialog');

    expect(dialog.className).toContain('ui-card');
    expect(within(dialog).getByRole('heading', { name: 'Subagentes' })).toBeTruthy();
    expect(
      within(dialog).getByText(
        'Acompanhe cada subagente delegado nesta sessão, com status, modelo e consumo.',
      ),
    ).toBeTruthy();
    const header = within(dialog)
      .getByRole('heading', { name: 'Subagentes' })
      .closest('.border-b');
    expect(header).not.toBeNull();
    expect(header?.querySelector('.bg-accent-soft')).not.toBeNull();

    const emptyText = await within(dialog).findByText('Nenhum subagente nesta sessão.');
    const emptyWell = emptyText.closest('div.rounded-xl');
    expect(emptyWell?.className).toContain('bg-surface/60');
    expect(dialog.querySelector('.border-dashed')).toBeNull();
    expect(dialog.querySelector('.agent-frame')).toBeNull();
    expect(mocks.listSubagentConversations).toHaveBeenCalledWith('parent-1');

    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Fechar' }).at(-1)!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('shows a loading state while the list request is pending', async () => {
    let resolveList: ((items: Conversation[]) => void) | undefined;
    mocks.listSubagentConversations.mockReturnValueOnce(
      new Promise<Conversation[]>((resolve) => {
        resolveList = resolve;
      }),
    );

    render(<AgentSubagentsDialog conversationId="parent-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Subagentes' }));
    const dialog = await screen.findByRole('dialog');

    const status = await within(dialog).findByRole('status');
    expect(status.textContent).toContain('Carregando subagentes…');
    expect(status.className).toContain('rounded-2xl');
    expect(status.className).toContain('bg-surface/60');

    resolveList?.([child()]);
    expect(await within(dialog).findByText('Revisar o diff')).toBeTruthy();
  });

  it('shows a load error and retries the request', async () => {
    mocks.listSubagentConversations
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([]);

    render(<AgentSubagentsDialog conversationId="parent-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Subagentes' }));
    const dialog = await screen.findByRole('dialog');

    const alert = await within(dialog).findByRole('alert');
    expect(alert.className).toContain('rounded-xl');
    expect(alert.className).toContain('bg-danger-soft/70');
    expect(alert.className).toContain('ring-1');
    expect(alert.textContent).toContain('Não foi possível carregar os subagentes');
    expect(alert.textContent).toContain('offline');

    fireEvent.click(within(alert).getByRole('button', { name: 'Tentar novamente' }));
    expect(await within(dialog).findByText('Nenhum subagente nesta sessão.')).toBeTruthy();
    expect(mocks.listSubagentConversations).toHaveBeenCalledTimes(2);
  });

  it('opens directly on the requested subagent transcript for its conversation', async () => {
    const detail: ConversationDetail = {
      conversation: child(),
      messages: [
        chatMessage({ id: 'u-1', role: 'user', content: 'Revise o diff atual' }),
        chatMessage({ id: 'a-1', content: 'Achei um problema em src/app.ts.' }),
      ],
    };
    mocks.listSubagentConversations.mockResolvedValue([child()]);
    mocks.getConversation.mockResolvedValue(detail);
    render(<AgentSubagentsDialog conversationId="parent-1" />);

    act(() => {
      requestOpenAgentSubagent({
        parentConversationId: 'parent-1',
        target: {
          conversationId: 'child-1',
          taskCallId: 'task-1',
          subagentType: 'review',
          description: 'Revisar o diff',
          providerId: 'opencode-go',
          modelId: 'deepseek-v4.1-flash',
          effort: 'high',
          prompt: 'Revise o diff atual',
        },
      });
    });

    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText('Transcript somente leitura do subagente selecionado.'),
    ).toBeTruthy();
    expect(await within(dialog).findByText(/Achei um problema em src\/app\.ts\./)).toBeTruthy();
    expect(mocks.listSubagentConversations).toHaveBeenCalledWith('parent-1');
    expect(mocks.getConversation).toHaveBeenCalledWith('child-1');
  });

  it('ignores open requests for a different parent conversation', () => {
    render(<AgentSubagentsDialog conversationId="parent-1" />);

    act(() => {
      requestOpenAgentSubagent({
        parentConversationId: 'parent-2',
        target: {
          conversationId: 'child-1',
          taskCallId: 'task-1',
          subagentType: 'review',
          description: 'Revisar o diff',
          providerId: 'opencode-go',
          modelId: 'deepseek-v4.1-flash',
          effort: null,
          prompt: null,
        },
      });
    });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mocks.listSubagentConversations).not.toHaveBeenCalled();
  });

  it('renders the rich card metrics and opens the transcript inline', async () => {
    const startedAt = Date.now() - 5 * 60_000;
    useChatStore.setState({
      messagesByConversation: {
        'parent-1': [
          parentMessage([
            {
              id: 'task-1',
              name: 'task',
              arguments: JSON.stringify({ prompt: 'Revise o diff atual' }),
              status: 'done',
              result: 'ok',
              startedAt,
              finishedAt: startedAt + 5000,
              presentation: {
                kind: 'subagent',
                description: 'Revisar o diff',
                subagentType: 'review',
                conversationId: 'child-1',
                providerId: 'opencode-go',
                modelId: 'deepseek-v4.1-flash',
                effort: 'high',
                steps: 7,
                durationMs: 5000,
                usage: { totalTokens: 1234, durationMs: 5000 },
              },
            },
          ]),
        ],
      },
    });
    mocks.listSubagentConversations.mockResolvedValue([child()]);
    const detail: ConversationDetail = {
      conversation: child(),
      messages: [
        chatMessage({ id: 'u-1', role: 'user', content: 'Revise o diff atual' }),
        chatMessage({
          id: 'a-1',
          content: 'Achei um problema em src/app.ts.',
        }),
      ],
    };
    mocks.getConversation.mockImplementation((id: string) =>
      Promise.resolve(id === 'child-1' ? detail : null),
    );

    render(<AgentSubagentsDialog conversationId="parent-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Subagentes' }));
    const dialog = await screen.findByRole('dialog');

    const card = await within(dialog).findByRole('button', {
      name: 'Abrir transcript: Revisar o diff',
    });
    expect(card.className).toContain('ui-card');
    expect(card.className).toContain('rounded-2xl');
    expect(card.className).toContain('bg-surface');
    expect(card.className).toContain('agent-reveal');
    expect(card.className).not.toContain('agent-frame');
    expect(card.className).not.toContain('agent-lift');
    const iconTile = card.firstElementChild?.firstElementChild as HTMLElement | null;
    expect(iconTile?.className).toContain('shadow-sm');
    expect(iconTile?.className).toContain('size-6');
    await waitFor(() => expect(card.textContent).toContain('7 passos'));
    expect(card.textContent).toContain('revisão');
    expect(card.textContent).toContain('concluído');
    expect(card.textContent).toContain('1.2K tokens');
    expect(card.textContent).toContain('5.0s');
    expect(card.textContent).toContain('opencode-go/deepseek-v4.1-flash');
    expect(card.textContent).toContain('esforço high');
    expect(card.textContent).toContain('há 5 min');
    expect(within(dialog).getByRole('heading', { name: /Subagentes/ }).textContent).toContain(
      '1',
    );

    fireEvent.click(card);
    expect(
      await within(dialog).findByText('Transcript somente leitura do subagente selecionado.'),
    ).toBeTruthy();
    expect(await within(dialog).findByText(/Achei um problema/)).toBeTruthy();
    expect(within(dialog).getByText('Subagente · revisão')).toBeTruthy();
    expect(within(dialog).getByText(/opencode-go\/deepseek-v4\.1-flash/)).toBeTruthy();
    expect(mocks.getConversation).toHaveBeenCalledWith('child-1');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Voltar' }));
    expect(
      await within(dialog).findByRole('button', { name: 'Abrir transcript: Revisar o diff' }),
    ).toBeTruthy();
  });

  it('loads persisted task metrics from the parent transcript when not in the store', async () => {
    mocks.listSubagentConversations.mockResolvedValue([child()]);
    mocks.getConversation.mockImplementation((id: string) => {
      if (id !== 'parent-1') return Promise.resolve(null);
      return Promise.resolve({
        conversation: child({ id: 'parent-1', title: 'Conversa principal' }),
        messages: [
          parentMessage([
            {
              id: 'task-1',
              name: 'task',
              arguments: '{}',
              status: 'done',
              result: 'ok',
              presentation: {
                kind: 'subagent',
                description: 'Revisar o diff',
                subagentType: 'review',
                conversationId: 'child-1',
                steps: 4,
                durationMs: 2000,
              },
            },
          ]),
        ],
      });
    });

    render(<AgentSubagentsDialog conversationId="parent-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Subagentes' }));
    const dialog = await screen.findByRole('dialog');

    const card = await within(dialog).findByRole('button', {
      name: 'Abrir transcript: Revisar o diff',
    });
    await waitFor(() => expect(card.textContent).toContain('4 passos'));
    expect(card.textContent).toContain('2.0s');
    expect(mocks.getConversation).toHaveBeenCalledWith('parent-1');
  });

  it('overlays live status, text preview and errors over the retained child', async () => {
    const startedAt = Date.now() - 2 * 60_000;
    mocks.listSubagentConversations.mockResolvedValue([child()]);
    useChatStore.setState({
      streamsByConversation: {
        'parent-1': {
          turnId: 'turn-1',
          conversationId: 'parent-1',
          assistantId: 'assistant-1',
          userMessageId: null,
          phase: 'tool',
          step: 1,
          startedAt,
          turnKind: 'user',
          subagents: {
            'task-1': liveState({
              subagentType: 'explore',
              description: 'Explorar rotas',
              prompt: 'Mapeie as rotas',
              effort: 'high',
              status: 'running',
              startedAt,
              steps: 6,
              text: 'Encontrei três rotas.',
              usage: { totalTokens: 2400, durationMs: 30000 },
              durationMs: 30000,
            }),
          },
        },
      },
    });

    render(<AgentSubagentsDialog conversationId="parent-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Subagentes' }));
    const dialog = await screen.findByRole('dialog');

    const card = await within(dialog).findByRole('button', {
      name: 'Abrir transcript: Explorar rotas',
    });
    await waitFor(() => expect(card.textContent).toContain('6 passos'));
    expect(card.textContent).toContain('exploração');
    expect(card.textContent).toContain('em execução');
    expect(card.textContent).toContain('2.4K tokens');
    expect(card.textContent).toContain('30s');
    expect(card.textContent).toContain('esforço high');
    expect(card.textContent).toContain('há 2 min');
    expect(card.textContent).toContain('Encontrei três rotas.');
    expect(card.querySelector('.animate-spin')).not.toBeNull();

    act(() => {
      useChatStore.setState((state) => {
        const stream = state.streamsByConversation['parent-1'];
        if (!stream?.subagents) return state;
        return {
          streamsByConversation: {
            ...state.streamsByConversation,
            'parent-1': {
              ...stream,
              subagents: {
                ...stream.subagents,
                'task-1': {
                  ...stream.subagents['task-1'],
                  status: 'error',
                  error: 'Tempo esgotado',
                },
              },
            },
          },
        };
      });
    });

    await waitFor(() => expect(card.textContent).toContain('Tempo esgotado'));
    expect(card.textContent).toContain('falhou');
    expect(card.textContent).not.toContain('Encontrei três rotas.');
  });

  it('labels cancelled and starting children and refreshes the list', async () => {
    mocks.listSubagentConversations
      .mockResolvedValueOnce([
        child({
          id: 'child-cancel',
          title: 'Subagente:',
          subagentTaskCallId: 'task-cancel',
          lastStatus: 'cancelled',
        }),
        child({
          id: 'child-start',
          title: 'Subagente: Iniciando',
          subagentTaskCallId: 'task-start',
          lastStatus: null,
          messageCount: 0,
        }),
      ])
      .mockResolvedValueOnce([
        child({
          id: 'child-cancel',
          title: 'Subagente:',
          subagentTaskCallId: 'task-cancel',
          lastStatus: 'cancelled',
        }),
      ]);

    render(<AgentSubagentsDialog conversationId="parent-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Subagentes' }));
    const dialog = await screen.findByRole('dialog');

    const cancelled = await within(dialog).findByRole('button', {
      name: 'Abrir transcript: Subagente sem descrição',
    });
    expect(cancelled.textContent).toContain('cancelado');
    const starting = within(dialog).getByRole('button', {
      name: 'Abrir transcript: Iniciando',
    });
    expect(starting.textContent).toContain('iniciando');
    expect(starting.querySelector('.animate-spin')).not.toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Atualizar' }));
    await waitFor(() => expect(mocks.listSubagentConversations).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        within(dialog).queryByRole('button', { name: 'Abrir transcript: Iniciando' }),
      ).toBeNull(),
    );
    expect(
      within(dialog).getByRole('button', {
        name: 'Abrir transcript: Subagente sem descrição',
      }),
    ).toBeTruthy();
  });
});
