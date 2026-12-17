// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Bot } from 'lucide-react';
import type { ToolCallRecord } from '@/lib/types';

const mocks = vi.hoisted(() => ({
  info: vi.fn(),
  toolImagePreview: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { info: mocks.info, error: vi.fn() } }));
vi.mock('@/lib/api', () => ({ api: { toolImagePreview: mocks.toolImagePreview } }));

import { useUiStore } from '@/lib/store';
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
    },
  };
}

describe('ToolCallRow subagent chat tab', () => {
  afterEach(() => {
    cleanup();
    mocks.info.mockReset();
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
});
