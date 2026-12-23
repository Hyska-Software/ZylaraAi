// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Bot } from 'lucide-react';
import type { SubagentLiveState, ToolCallRecord } from '@/lib/types';

const mocks = vi.hoisted(() => ({
  info: vi.fn(),
  toolImagePreview: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { info: mocks.info, error: vi.fn() } }));
vi.mock('@/lib/api', () => ({ api: { toolImagePreview: mocks.toolImagePreview } }));

import { useChatStore, useUiStore } from '@/lib/store';
import { listenForAgentSubagentOpenRequest } from '@/components/agents/agentSubagentOpenRequest';
import { ToolCallRow } from './ToolCallRow';

function taskTool(): ToolCallRecord {
  return {
    id: 'task-1',
    name: 'task',
    arguments: JSON.stringify({
      description: 'Revisar o diff',
      prompt: 'Aponte bugs',
    }),
    status: 'done',
    result: 'Achei um bug.',
    summary: 'Subagente review: Revisar o diff',
    presentation: {
      kind: 'subagent',
      description: 'Revisar o diff',
      subagentType: 'review',
      conversationId: 'child-1',
      providerId: 'opencode-go',
      modelId: 'deepseek-v4.1-flash',
      effort: 'high',
      steps: 3,
      durationMs: 1200,
      usage: { totalTokens: 1200 },
    },
  };
}

function liveTaskTool(): ToolCallRecord {
  return {
    id: 'task-1',
    name: 'task',
    arguments: JSON.stringify({
      description: 'Revisar o diff',
      prompt: 'Aponte bugs',
      subagent_type: 'review',
    }),
    status: 'running',
    result: null,
  };
}

function liveSubagent(overrides: Partial<SubagentLiveState> = {}): SubagentLiveState {
  return {
    taskCallId: 'task-1',
    conversationId: 'child-1',
    subagentType: 'review',
    description: 'Revisar o diff',
    prompt: 'Aponte bugs',
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
    effort: 'high',
    status: 'running',
    startedAt: 1,
    steps: 8,
    text: 'Achei um bug em src/app.ts:10.',
    reasoning: '',
    trace: [],
    toolCalls: [],
    usage: { totalTokens: 23_301_446 },
    ...overrides,
  };
}

function streamWithSubagent(subagent: SubagentLiveState): void {
  useChatStore.setState({
    streaming: {
      turnId: 'turn-1',
      conversationId: 'parent-1',
      assistantId: 'assistant-1',
      userMessageId: 'user-1',
      phase: 'tool',
      step: 1,
      startedAt: 1,
      turnKind: 'user',
      subagents: { [subagent.taskCallId]: subagent },
    },
  });
}

describe('ToolCallRow subagent chat tab', () => {
  afterEach(() => {
    cleanup();
    mocks.info.mockReset();
    useChatStore.setState({ streaming: null });
    useUiStore.setState({
      layoutMode: 'code',
      codeSubagentTabs: [],
      codeSubagentTab: null,
      codeView: 'session',
    });
  });

  it.each(['chat', 'code'] as const)(
    'opens the subagent Code tab and warns instead of duplicating it in %s',
    (layoutMode) => {
      useUiStore.setState({ layoutMode });
      render(<ToolCallRow tool={taskTool()} icon={Bot} />);
      const button = screen.getByRole('button', { name: /Abrir chat/i });

      fireEvent.click(button);

      let state = useUiStore.getState();
      expect(state.codeView).toBe('subagent');
      expect(state.codeSubagentTabs).toHaveLength(1);
      expect(state.codeSubagentTab).toMatchObject({
        conversationId: 'child-1',
        taskCallId: 'task-1',
        subagentType: 'review',
        prompt: 'Aponte bugs',
      });

      fireEvent.click(button);
      state = useUiStore.getState();
      expect(state.codeSubagentTabs).toHaveLength(1);
      expect(mocks.info).toHaveBeenCalledWith('Este subagente já está aberto em uma aba.');
    },
  );

  it('requests the Agents subagents dialog with the parent and selected child', () => {
    useUiStore.setState({ layoutMode: 'agent' });
    const onRequest = vi.fn();
    const stopListening = listenForAgentSubagentOpenRequest(onRequest);
    render(
      <ToolCallRow
        tool={taskTool()}
        icon={Bot}
        parentConversationId="parent-1"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Abrir chat/i }));

    expect(onRequest).toHaveBeenCalledWith({
      parentConversationId: 'parent-1',
      target: expect.objectContaining({
        conversationId: 'child-1',
        taskCallId: 'task-1',
        subagentType: 'review',
        description: 'Revisar o diff',
        prompt: 'Aponte bugs',
      }),
    });
    expect(useUiStore.getState().codeSubagentTabs).toHaveLength(0);
    stopListening();
  });

  it('renders the composio connect link presentation in the timeline', () => {
    const tool: ToolCallRecord = {
      id: 'composio-1',
      name: 'composio__connections',
      arguments: '{}',
      status: 'done',
      result: null,
      presentation: {
        kind: 'connect_link',
        toolkit: 'gmail',
        url: 'https://connect.composio.dev/link/ln_x',
        status: 'initiated',
      },
    };
    render(<ToolCallRow tool={tool} icon={Bot} />);
    const link = screen.getByRole('link', {
      name: 'Abrir o link de conexão com gmail em uma nova aba',
    });
    expect(document.querySelector('.ui-chat-subagent-card')).toBeNull();
    expect(link.getAttribute('href')).toBe('https://connect.composio.dev/link/ln_x');
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('renders persisted tool screenshots from the app-data folder', async () => {
    mocks.toolImagePreview.mockResolvedValue('data:image/jpeg;base64,abc');
    const tool: ToolCallRecord = {
      id: 'shot-1',
      name: 'computer_screenshot',
      arguments: '{}',
      status: 'done',
      result: '{"width":1440,"height":900}',
      summary: 'Screenshot 1440×900',
      images: [{ mimeType: 'image/jpeg', path: 'C:/app/tool-images/shot.jpg' }],
    };
    render(<ToolCallRow tool={tool} icon={Bot} />);

    fireEvent.click(screen.getAllByRole('button')[0]);
    const image = await screen.findByAltText('Screenshot retornado pela tool (1)');
    expect(image.getAttribute('src')).toBe('data:image/jpeg;base64,abc');
    expect(mocks.toolImagePreview).toHaveBeenCalledWith(
      'C:/app/tool-images/shot.jpg',
    );
  });

  it('renders the persisted subagent summary when no live stream remains', () => {
    render(<ToolCallRow tool={taskTool()} icon={Bot} />);

    const panel = screen.getByText('Revisar o diff').closest('.ui-chat-panel');
    expect(panel).not.toBeNull();
    expect(panel?.className).toContain('rounded-2xl');
    expect(panel?.className).not.toContain('rounded-xl');
    expect(panel?.className).toContain('px-2.5');
    expect(panel?.className).toContain('py-1.5');

    const card = panel?.closest('.ui-chat-subagent-card');
    expect(card).not.toBeNull();
    expect(card?.tagName).toBe('LI');
    expect(card?.getAttribute('data-state')).toBe('done');
    expect(card?.querySelector('.ui-chat-capsule')).not.toBeNull();

    expect(screen.getByText('concluído')).toBeTruthy();
    expect(screen.getByText('3 passos')).toBeTruthy();
    expect(screen.getByText('1.2K tokens')).toBeTruthy();
    expect(screen.getByText('Esforço: Alto')).toBeTruthy();
    const model = screen.getByText('DeepSeek V4.1 Flash');
    expect(model.getAttribute('title')).toBe('opencode-go/deepseek-v4.1-flash');
    expect(screen.queryByText('opencode-go/deepseek-v4.1-flash')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Abrir chat: Revisar o diff' }),
    ).toBeTruthy();
  });

  it('uses the shared chat panel recipe for a live subagent', () => {
    streamWithSubagent(liveSubagent());
    render(<ToolCallRow tool={liveTaskTool()} icon={Bot} />);

    const panel = screen.getByText('Revisar o diff').closest('.ui-chat-panel');
    expect(panel).not.toBeNull();
    expect(panel?.className).toContain('rounded-2xl');
    expect(panel?.className).not.toContain('rounded-xl');
    expect(panel?.className).toContain('px-2.5');
    expect(panel?.className).toContain('py-1.5');

    const card = panel?.closest('.ui-chat-subagent-card');
    expect(card).not.toBeNull();
    expect(card?.tagName).toBe('LI');
    expect(card?.getAttribute('data-state')).toBe('running');
    expect(card?.querySelector('.ui-chat-capsule')).not.toBeNull();

    expect(screen.getByText('ao vivo')).toBeTruthy();
    expect(screen.getByText('8 passos')).toBeTruthy();
    expect(screen.getByText('23.3M tokens')).toBeTruthy();
    expect(screen.getByText('Esforço: Alto')).toBeTruthy();
    expect(screen.getByText('DeepSeek V4.1 Flash')).toBeTruthy();
    expect(screen.getByText('Achei um bug em src/app.ts:10.')).toBeTruthy();
  });

  it('marks the subagent card as error when the task fails', () => {
    const failedTool: ToolCallRecord = {
      ...taskTool(),
      status: 'error',
      result: 'falhou',
    };
    render(<ToolCallRow tool={failedTool} icon={Bot} />);

    const card = screen.getByText('Revisar o diff').closest('.ui-chat-subagent-card');
    expect(card).not.toBeNull();
    expect(card?.getAttribute('data-state')).toBe('error');
    expect(card?.textContent).toContain('falhou');
  });

  it('uses the neutral tone for a cancelled subagent', () => {
    streamWithSubagent(liveSubagent({ status: 'cancelled' }));
    render(<ToolCallRow tool={liveTaskTool()} icon={Bot} />);

    const pill = screen.getByText('cancelado');
    expect(pill.className).toContain('bg-surface-hover');
    expect(pill.className).toContain('text-foreground-subtle');
    expect(pill.className).not.toContain('text-success');

    const card = pill.closest('.ui-chat-subagent-card');
    expect(card).not.toBeNull();
    expect(card?.getAttribute('data-state')).toBe('cancelled');
  });
});
