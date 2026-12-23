// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ChatMessage, Conversation, SubagentLiveState, ToolCallRecord } from '@/lib/types';

const mocks = vi.hoisted(() => ({
  listSubagentConversations: vi.fn(),
  toastInfo: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: mocks.toastInfo },
}));

import { useChatStore, useUiStore } from '@/lib/store';
import { ConversationSubagents } from './ConversationSubagents';

function child(id: string, taskCallId: string, createdAt: number): Conversation {
  return {
    id,
    title: `Subagente: ${id}`,
    createdAt,
    updatedAt: createdAt,
    pinned: false,
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
    messageCount: 2,
    lastStatus: 'complete',
    parentConversationId: 'parent-1',
    subagentTaskCallId: taskCallId,
    subagentType: 'review',
    mode: 'code',
  };
}

function liveState(taskCallId: string, conversationId: string): SubagentLiveState {
  return {
    taskCallId,
    conversationId,
    subagentType: 'explore',
    description: 'explorar arquivos',
    prompt: 'list files',
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
    effort: 'high',
    status: 'running',
    startedAt: 10,
    steps: 5,
    text: '',
    reasoning: '',
    trace: [],
    toolCalls: [],
    usage: { totalTokens: 23_301_446 },
  };
}

describe('ConversationSubagents', () => {
  beforeEach(() => {
    mocks.listSubagentConversations.mockResolvedValue([]);
    useChatStore.setState({
      streamsByConversation: {},
      messagesByConversation: {},
    });
    useUiStore.setState({
      layoutMode: 'chat',
      enabledLayouts: { chat: true, code: true, agent: true },
      codeSubagentTabs: [],
      codeSubagentTab: null,
      codeView: 'session',
    });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('loads children on expand and shows them in launch order', async () => {
    mocks.listSubagentConversations.mockResolvedValue([
      child('child-2', 'task-2', 20),
      child('child-1', 'task-1', 10),
    ]);

    render(<ConversationSubagents conversationId="parent-1" />);

    expect(await screen.findByText('Subagentes · 2')).toBeTruthy();
    const items = screen.getAllByRole('button', { name: /Abrir chat:/ });
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('child-1');
    expect(items[1].textContent).toContain('child-2');
    expect(mocks.listSubagentConversations).toHaveBeenCalledWith('parent-1');

    // Frameless nested list: no card background, header rail or guide border.
    const heading = screen.getByText('Subagentes · 2');
    expect(heading.previousElementSibling).toBeNull();
    const list = screen.getByRole('list');
    const panel = list.parentElement as HTMLElement;
    expect(panel.closest('.ui-info-card')).toBeNull();
    expect(panel.className).toContain('rounded-2xl');
    expect(panel.className).toContain('ml-1.5');
    expect(panel.className).not.toMatch(/(^|\s)bg-/);
    expect(panel.querySelector('.border-l')).toBeNull();
    expect(panel.querySelector('.shadow-glow-sm')).toBeNull();

    const iconTile = items[0].firstElementChild as HTMLElement;
    expect(iconTile.className).toContain('size-6');
    expect(iconTile.className).toContain('ring-1');
    expect(iconTile.className).toContain('bg-surface-hover/70');
    const model = within(items[0]).getByText('DeepSeek V4.1 Flash');
    expect(model.getAttribute('title')).toBe('opencode-go/deepseek-v4.1-flash');
    expect(within(items[0]).queryByText('deepseek-v4.1-flash')).toBeNull();

    const statusPill = items[0].lastElementChild as HTMLElement;
    expect(statusPill.className).toContain('rounded-full');
    expect(statusPill.className).toContain('bg-success-soft/80');
    expect(statusPill.textContent).toContain('concluído');
  });

  it('shows live steps and tokens over the retained child', async () => {
    mocks.listSubagentConversations.mockResolvedValue([child('child-1', 'task-1', 10)]);
    useChatStore.setState({
      streamsByConversation: {
        'parent-1': {
          turnId: 'turn-1',
          conversationId: 'parent-1',
          assistantId: 'assistant-1',
          userMessageId: null,
          phase: 'tool',
          step: 1,
          startedAt: 10,
          turnKind: 'user',
          subagents: { 'task-1': liveState('task-1', 'child-1') },
        },
      },
    });

    render(<ConversationSubagents conversationId="parent-1" />);

    const row = await screen.findByRole('button', { name: /Abrir chat: explorar arquivos/ });
    await waitFor(() => expect(row.textContent).toContain('5 passos'));
    expect(row.textContent).toContain('23.3M tokens');
    expect(row.textContent).toContain('DeepSeek V4.1 Flash');
    const effort = within(row).getByText('Esforço: Alto');
    expect(effort.className).toContain('rounded-full');
    expect(row.textContent).toContain('em execução');

    const iconTile = row.firstElementChild as HTMLElement;
    expect(iconTile.className).toContain('bg-accent-soft');
    const statusPill = row.lastElementChild as HTMLElement;
    expect(statusPill.className).toContain('bg-accent-soft/80');
    expect(statusPill.textContent).toContain('em execução');
    expect(statusPill.querySelector('.animate-spin')).not.toBeNull();
  });

  it('shows localized effort for a persisted child without live state', async () => {
    mocks.listSubagentConversations.mockResolvedValue([child('child-1', 'task-1', 10)]);
    const tool: ToolCallRecord = {
      id: 'task-1',
      name: 'task',
      arguments: '{}',
      status: 'done',
      result: null,
      presentation: {
        kind: 'subagent',
        description: 'Revisar o diff',
        subagentType: 'review',
        conversationId: 'child-1',
        providerId: 'opencode-go',
        modelId: 'deepseek-v4.1-flash',
        effort: 'xhigh',
        steps: 3,
        usage: { totalTokens: 2_500_000 },
      },
    };
    const parent: ChatMessage = {
      id: 'message-1',
      conversationId: 'parent-1',
      role: 'assistant',
      content: '',
      status: 'complete',
      toolCalls: [tool],
      citations: [],
      attachments: [],
      createdAt: 1,
    };
    useChatStore.setState({ messagesByConversation: { 'parent-1': [parent] } });

    render(<ConversationSubagents conversationId="parent-1" />);

    const row = await screen.findByRole('button', { name: /Abrir chat: child-1/ });
    expect(within(row).getByText('DeepSeek V4.1 Flash')).toBeTruthy();
    expect(within(row).getByText('Esforço: Muito alto')).toBeTruthy();
    expect(row.textContent).not.toContain('xhigh');
  });

  it('opens a retained child as a Code subagent tab', async () => {
    mocks.listSubagentConversations.mockResolvedValue([child('child-1', 'task-1', 10)]);

    render(<ConversationSubagents conversationId="parent-1" />);
    fireEvent.click(await screen.findByRole('button', { name: /Abrir chat: child-1/ }));

    const state = useUiStore.getState();
    expect(state.codeView).toBe('subagent');
    expect(state.layoutMode).toBe('code');
    expect(state.codeSubagentTabs).toHaveLength(1);
    expect(state.codeSubagentTab).toMatchObject({
      conversationId: 'child-1',
      taskCallId: 'task-1',
      subagentType: 'review',
    });
  });

  it('warns when the subagent tab is already open', async () => {
    mocks.listSubagentConversations.mockResolvedValue([child('child-1', 'task-1', 10)]);

    render(<ConversationSubagents conversationId="parent-1" />);
    const row = await screen.findByRole('button', { name: /Abrir chat: child-1/ });
    fireEvent.click(row);
    fireEvent.click(row);

    expect(mocks.toastInfo).toHaveBeenCalledTimes(1);
    expect(useUiStore.getState().codeSubagentTabs).toHaveLength(1);
  });

  it('shows a frameless loading row while children resolve', () => {
    mocks.listSubagentConversations.mockReturnValueOnce(new Promise(() => {}));
    render(<ConversationSubagents conversationId="parent-1" />);

    const status = screen.getByRole('status');
    expect(status.className).toContain('rounded-2xl');
    expect(status.className).not.toContain('ui-info-card');
    expect(status.className).not.toMatch(/(^|\s)bg-/);
    expect(status.textContent).toContain('Carregando subagentes');
  });

  it('shows frameless empty and error rows', async () => {
    const view = render(<ConversationSubagents conversationId="parent-1" />);
    const empty = await screen.findByText('Nenhum subagente nesta conversa.');
    const emptyPanel = empty.parentElement as HTMLElement;
    expect(emptyPanel.closest('.ui-info-card')).toBeNull();
    expect(emptyPanel.className).toContain('rounded-2xl');
    expect(emptyPanel.className).not.toMatch(/(^|\s)bg-/);

    view.unmount();
    mocks.listSubagentConversations.mockRejectedValueOnce(new Error('offline'));
    render(<ConversationSubagents conversationId="parent-1" />);
    const alert = await screen.findByRole('alert');
    expect(alert.className).toContain('rounded-2xl');
    expect(alert.className).not.toContain('ui-info-card');
    expect(alert.className).not.toMatch(/(^|\s)bg-/);
    expect(alert.textContent).toContain('Não foi possível carregar os subagentes.');
    expect(alert.querySelector('.bg-danger-soft')).not.toBeNull();
  });
});
