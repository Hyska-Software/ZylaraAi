// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ listAgentChannelRuns: vi.fn(), listAgentChannelRunMessages: vi.fn(), cancelAgentChannelRun: vi.fn(), respondAgentTask: vi.fn() }));
vi.mock('@/lib/api', () => ({ api }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
import { AgentChannelRunPanel } from './AgentChannelRunPanel';
import type { AgentTask } from '@/lib/types';

const run = {
  id: 'run-1', channelId: 'channel-1', userMessageId: 'message-1',
  leaderAgentId: 'leader', leaderConversationId: null, status: 'waiting_tasks' as const,
  resultMessageId: null, error: null, version: 2, round: 0, createdAt: 1, updatedAt: 2,
};

beforeEach(() => {
  api.listAgentChannelRuns.mockResolvedValue([run]);
  api.listAgentChannelRunMessages.mockResolvedValue([]);
  api.cancelAgentChannelRun.mockResolvedValue({ ...run, status: 'cancelled', version: 3 });
});
afterEach(cleanup);

describe('channel coordination', () => {
  it('shows the current run and cancels it', async () => {
    render(<AgentChannelRunPanel channelId="channel-1" tasks={[]} />);
    expect(await screen.findByText('channel.coordination.status.waiting_tasks')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'channel.coordination.cancel' }));
    await waitFor(() => expect(api.cancelAgentChannelRun).toHaveBeenCalledWith('run-1'));
    expect(await screen.findByText('channel.coordination.status.cancelled')).toBeTruthy();
  });

  it('shows a blocked task and sends the response to its owner task', async () => {
    api.listAgentChannelRuns.mockResolvedValue([{ ...run, status: 'waiting_human' }]);
    api.respondAgentTask.mockResolvedValue({});
    const task = {
      id: 'task-1', channelRunId: run.id, title: 'Inspect', status: 'waiting_input', result: 'Which file?',
    } as AgentTask;
    render(<AgentChannelRunPanel channelId="channel-1" tasks={[task]} />);
    expect(await screen.findByText('Which file?')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'tasks.response' }), { target: { value: 'sample.txt' } });
    fireEvent.click(screen.getByRole('button', { name: 'tasks.sendResponse' }));
    await waitFor(() => expect(api.respondAgentTask).toHaveBeenCalledWith('task-1', 'sample.txt'));
  });

  it('ignores an older run event after a newer decision', async () => {
    render(<AgentChannelRunPanel channelId="channel-1" tasks={[]} />);
    expect(await screen.findByText('channel.coordination.status.waiting_tasks')).toBeTruthy();
    fireEvent(window, new CustomEvent('zylara:agent-channel-run-updated', {
      detail: { run: { ...run, version: 4, status: 'completed' } },
    }));
    expect(await screen.findByText('channel.coordination.status.completed')).toBeTruthy();
    fireEvent(window, new CustomEvent('zylara:agent-channel-run-updated', {
      detail: { run: { ...run, version: 3, status: 'waiting_human' } },
    }));
    expect(screen.getByText('channel.coordination.status.completed')).toBeTruthy();
  });
});
