// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  listAgentChannelRuns: vi.fn(),
  listAgentChannelRunMessages: vi.fn(),
  cancelAgentChannelRun: vi.fn(),
  respondAgentTask: vi.fn(),
}));
vi.mock('@/lib/api', () => ({ api }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'pt-BR', resolvedLanguage: 'pt-BR' },
  }),
}));
import { AgentChannelRunPanel } from './AgentChannelRunPanel';
import type { AgentAvatar, AgentTask } from '@/lib/types';

const run = {
  id: 'run-1', channelId: 'channel-1', userMessageId: 'message-1',
  leaderAgentId: 'agent-1', leaderConversationId: null, status: 'waiting_tasks' as const,
  resultMessageId: null, error: null, version: 2, round: 0, createdAt: 1, updatedAt: 2,
};

const task = (overrides: Partial<AgentTask> = {}): AgentTask => ({
  id: 'task-1',
  channelId: 'channel-1',
  channelRunId: run.id,
  parentTaskId: null,
  ownerAgentId: 'agent-2',
  createdByAgentId: 'agent-1',
  createdByUser: false,
  title: 'Inspect',
  brief: 'Inspect the project.',
  acceptance: '',
  status: 'running',
  priority: 0,
  maxTurns: 5,
  maxTokens: 5000,
  maxCost: 1,
  deadlineAt: null,
  conversationId: null,
  originConversationId: null,
  result: null,
  resultArtifactIds: [],
  leaseUntil: null,
  handoffCount: 0,
  version: 1,
  createdAt: 1,
  updatedAt: 2,
  ...overrides,
});

const avatar: AgentAvatar = { kind: 'emoji', value: '🤖', shape: 'rounded' };

beforeEach(() => {
  vi.clearAllMocks();
  api.listAgentChannelRuns.mockResolvedValue([run]);
  api.listAgentChannelRunMessages.mockResolvedValue([]);
  api.cancelAgentChannelRun.mockResolvedValue({ ...run, status: 'cancelled', version: 3 });
});
afterEach(cleanup);

describe('channel activity', () => {
  it('keeps run controls and expandable coordination details reachable', async () => {
    render(<AgentChannelRunPanel channelId="channel-1" tasks={[]} />);
    expect(await screen.findByText(/channel\.coordination\.status\.waiting_tasks/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'channel.coordination.cancel' }));
    await waitFor(() => expect(api.cancelAgentChannelRun).toHaveBeenCalledWith('run-1'));
    expect(await screen.findByText(/channel\.coordination\.status\.cancelled/)).toBeTruthy();
  });

  it('toggles the coordination details from its compact disclosure', async () => {
    api.listAgentChannelRuns.mockResolvedValue([{ ...run, error: 'Run diagnostic' }]);
    render(<AgentChannelRunPanel channelId="channel-1" tasks={[]} />);

    const label = await screen.findByText(/channel\.coordination\.status\.waiting_tasks/);
    const summary = label.closest('summary');
    const disclosure = summary?.parentElement as HTMLDetailsElement | null;
    expect(disclosure?.tagName).toBe('DETAILS');
    expect(disclosure?.open).toBe(false);
    expect(screen.getByText('Run diagnostic')).toBeTruthy();

    fireEvent.click(summary!);
    expect(disclosure?.open).toBe(true);

    fireEvent.click(summary!);
    await waitFor(() => expect(disclosure?.open).toBe(false));
  });

  it('shows a typing indicator for each running agent and deduplicates the leader', async () => {
    api.listAgentChannelRuns.mockResolvedValue([{ ...run, status: 'leader_turn' }]);
    const tasks = [
      task({ ownerAgentId: 'agent-1' }),
      task({ id: 'task-2', ownerAgentId: 'agent-2' }),
    ];
    const names = new Map([
      ['agent-1', { name: 'Ana', avatar }],
      ['agent-2', { name: 'Bia', avatar }],
    ]);
    render(<AgentChannelRunPanel channelId="channel-1" tasks={tasks} names={names} />);

    const indicator = await screen.findByTestId('channel-typing-indicator');
    expect(indicator.querySelectorAll('[data-avatar-kind][data-activity="running"]')).toHaveLength(2);
    expect(indicator.querySelectorAll('.agent-activity-dot')).toHaveLength(3);
    expect(within(indicator).getByText('channel.typingMany')).toBeTruthy();
  });

  it('shows only the working dots when responder avatars are hidden for a one-agent room', async () => {
    api.listAgentChannelRuns.mockResolvedValue([{ ...run, status: 'leader_turn' }]);
    const names = new Map([['agent-1', { name: 'Ana', avatar }]]);
    render(
      <AgentChannelRunPanel
        channelId="channel-1"
        tasks={[]}
        names={names}
        showResponderAvatars={false}
      />,
    );

    const indicator = await screen.findByTestId('channel-typing-indicator');
    expect(indicator.querySelectorAll('[data-avatar-kind]')).toHaveLength(0);
    expect(indicator.querySelectorAll('.agent-activity-dot')).toHaveLength(3);
    expect(within(indicator).getByText('channel.typingOne')).toBeTruthy();
  });

  it('does not show typing for queued tasks or a run waiting on tasks', async () => {
    render(
      <AgentChannelRunPanel
        channelId="channel-1"
        tasks={[task({ status: 'queued' })]}
      />,
    );

    await screen.findByText(/channel\.coordination\.status\.waiting_tasks/);
    expect(screen.queryByTestId('channel-typing-indicator')).toBeNull();
  });

  it('shows the leader live and ignores older updates after a terminal state', async () => {
    render(<AgentChannelRunPanel channelId="channel-1" tasks={[]} />);
    await screen.findByText(/channel\.coordination\.status\.waiting_tasks/);
    fireEvent(window, new CustomEvent('zylara:agent-channel-run-updated', {
      detail: { run: { ...run, version: 4, status: 'leader_turn' } },
    }));
    expect(await screen.findByTestId('channel-typing-indicator')).toBeTruthy();

    fireEvent(window, new CustomEvent('zylara:agent-channel-run-updated', {
      detail: { run: { ...run, version: 5, status: 'synthesizing' } },
    }));
    expect(screen.getByTestId('channel-typing-indicator')).toBeTruthy();

    fireEvent(window, new CustomEvent('zylara:agent-channel-run-updated', {
      detail: { run: { ...run, version: 6, status: 'completed' } },
    }));
    await waitFor(() => expect(screen.queryByTestId('channel-typing-indicator')).toBeNull());
    fireEvent(window, new CustomEvent('zylara:agent-channel-run-updated', {
      detail: { run: { ...run, version: 3, status: 'leader_turn' } },
    }));
    expect(screen.queryByTestId('channel-typing-indicator')).toBeNull();
  });

  it('keeps the blocked-task response in collapsible details', async () => {
    api.listAgentChannelRuns.mockResolvedValue([{ ...run, status: 'waiting_human' }]);
    api.respondAgentTask.mockResolvedValue({});
    const blockedTask = task({ status: 'waiting_input', result: 'Which file?' });
    render(<AgentChannelRunPanel channelId="channel-1" tasks={[blockedTask]} />);

    fireEvent.click(await screen.findByText(/channel\.coordination\.status\.waiting_human/));
    expect(await screen.findByText('Which file?')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'tasks.response' }), {
      target: { value: 'sample.txt' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'tasks.sendResponse' }));
    await waitFor(() => expect(api.respondAgentTask).toHaveBeenCalledWith('task-1', 'sample.txt'));
  });
});
