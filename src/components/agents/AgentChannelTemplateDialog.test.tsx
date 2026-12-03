// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createAgent: vi.fn(),
  createAgentChannel: vi.fn(),
  deleteAgent: vi.fn(),
  refreshConversations: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

import { useAgentStore, useAppStore, useChatStore } from '@/lib/store';
import type { Agent, ProviderInfo } from '@/lib/types';
import { AgentChannelTemplateDialog } from './AgentChannelTemplateDialog';

function createdAgent(id: string, input: { name: string; permissionMode: string; capabilities: unknown }): Agent {
  return {
    id,
    name: input.name,
    role: '',
    description: '',
    avatar: { kind: 'emoji', value: '🤖', shape: 'rounded' },
    department: 'Geral',
    pinned: false,
    sortOrder: 0,
    providerId: 'provider-1',
    modelId: 'model-1',
    reasoning: null,
    instructions: '',
    promptVersion: 1,
    starters: [],
    capabilities: input.capabilities as Agent['capabilities'],
    memoryEnabled: false,
    workspaceId: null,
    permissionMode: input.permissionMode as Agent['permissionMode'],
    archivedAt: null,
    createdAt: 1,
    updatedAt: 1,
    threadCount: 0,
    lastActiveAt: null,
  };
}

let counter = 0;

beforeEach(() => {
  vi.clearAllMocks();
  counter = 0;
  mocks.createAgent.mockImplementation(async (input) => {
    counter += 1;
    return createdAgent(`new-${counter}`, input);
  });
  mocks.createAgentChannel.mockImplementation(async (input) => ({
    id: 'channel-new',
    name: input.name,
    memberIds: input.memberIds,
    leaderAgentId: input.leaderAgentId,
    createdAt: 1,
    updatedAt: 1,
    lastMessageAt: null,
  }));
  mocks.deleteAgent.mockResolvedValue(undefined);
  mocks.refreshConversations.mockResolvedValue(undefined);
  useAppStore.setState({
    providers: [
      {
        id: 'provider-1',
        name: 'Provider',
        defaultModelId: 'model-1',
        models: [{ id: 'model-1', name: 'Model' }],
      } as unknown as ProviderInfo,
    ],
    selection: { providerId: 'provider-1', modelId: 'model-1', reasoning: null },
  });
  useAgentStore.setState({
    agentsById: {},
    orderedIds: [],
    status: 'ready',
    error: null,
    mutationById: {},
  });
  useChatStore.setState({ refreshConversations: mocks.refreshConversations });
});

afterEach(() => {
  cleanup();
});

describe('AgentChannelTemplateDialog', () => {
  it('cria agentes e o canal a partir do template escolhido', async () => {
    const onCreated = vi.fn();
    render(
      <AgentChannelTemplateDialog open onOpenChange={vi.fn()} onCreated={onCreated} />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Usar template de canal: Revisão de código' }),
    );

    await waitFor(() => expect(mocks.createAgent).toHaveBeenCalledTimes(3));
    expect(mocks.createAgentChannel).toHaveBeenCalledWith({
      name: 'Revisão de código',
      memberIds: ['new-1', 'new-2', 'new-3'],
      leaderAgentId: 'new-1',
    });
    const leaderInput = mocks.createAgent.mock.calls[0][0];
    expect(leaderInput.permissionMode).toBe('edit');
    expect(leaderInput.capabilities.tools).toContain('delegate_task');
    expect(leaderInput.capabilities.tools).toContain('finish_task');
    expect(mocks.refreshConversations).toHaveBeenCalled();
    expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: 'channel-new' }));
  });

  it('desfaz os agentes criados quando o canal falha', async () => {
    mocks.createAgentChannel.mockRejectedValueOnce(new Error('falha no canal'));
    const onCreated = vi.fn();
    render(
      <AgentChannelTemplateDialog open onOpenChange={vi.fn()} onCreated={onCreated} />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Usar template de canal: Central de suporte' }),
    );

    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(mocks.createAgent).toHaveBeenCalledTimes(4);
    expect(mocks.deleteAgent).toHaveBeenCalledTimes(4);
    expect(onCreated).not.toHaveBeenCalled();
  });
});
