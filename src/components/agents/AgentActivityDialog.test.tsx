// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  listAgentTasks: vi.fn(),
  getConversation: vi.fn(),
  listArtifacts: vi.fn(),
  getCacheStats: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

import { emptyCodeSession, useChatStore, useCodeStore, useUiStore } from '@/lib/store';
import type { ApprovalRequest, Conversation } from '@/lib/types';
import { AgentActivityDialog } from './AgentActivityDialog';

const conversation: Conversation = {
  id: 'conv-1',
  title: 'Plano trimestral',
  createdAt: 1,
  updatedAt: 1,
  pinned: false,
  providerId: 'opencode-go',
  modelId: 'deepseek-v4.1-flash',
  messageCount: 0,
  mode: 'agent',
  agentId: 'agent-1',
};

const approval: ApprovalRequest = {
  id: 'approval-1',
  conversationId: 'conv-1',
  toolCallId: 'call-1',
  tool: 'computer_click',
  title: 'Clique em (10, 20)',
  detail: { kind: 'other', text: 'Clique em (10, 20)' },
  risk: 'computer',
  options: [{ id: 'allow', label: 'Permitir uma vez' }],
  createdAt: 1,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listAgentTasks.mockResolvedValue([]);
  mocks.listArtifacts.mockResolvedValue([]);
  mocks.getCacheStats.mockResolvedValue(null);
  mocks.getConversation.mockResolvedValue({ conversation, messages: [] });
  useUiStore.setState({ layoutMode: 'chat' });
  useChatStore.setState({
    conversations: [conversation],
    activeId: null,
    messagesByConversation: {},
    streamsByConversation: {},
    streaming: null,
  });
  useCodeStore.setState({
    byConversation: {
      'conv-1': { ...emptyCodeSession('conv-1'), approvals: [approval] },
    },
  });
});

afterEach(() => {
  cleanup();
});

describe('AgentActivityDialog', () => {
  it('lista aprovações pendentes e abre a thread ao clicar', async () => {
    render(<AgentActivityDialog open onOpenChange={() => {}} />);

    expect(await screen.findByText('Precisa de você')).toBeTruthy();
    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('ui-card');
    const header = screen.getByRole('heading', { name: 'Atividade' }).closest('.border-b');
    expect(header).not.toBeNull();
    expect(header?.querySelector('.bg-accent-soft')).not.toBeNull();

    const entry = screen.getByText(/Aprovação · Clique em/).closest('button');
    expect(entry).not.toBeNull();
    expect(entry?.className).toContain('rounded-xl');
    expect(entry?.className).toContain('bg-warning-soft/55');
    expect(entry?.className).toContain('ring-1');
    expect(entry?.className).not.toContain('agent-frame');

    fireEvent.click(entry!);

    await waitFor(() => expect(useChatStore.getState().activeId).toBe('conv-1'));
    expect(useUiStore.getState().layoutMode).toBe('agent');
  });

  it('mostra estado vazio sem turnos, aprovações ou tarefas', async () => {
    useCodeStore.setState({ byConversation: {} });
    render(<AgentActivityDialog open onOpenChange={() => {}} />);

    const emptyText = await screen.findByText(
      'Nada pendente. Turnos, aprovações e tarefas aparecem aqui.',
    );
    const well = emptyText.closest('div.rounded-xl');
    expect(well?.className).toContain('bg-surface/60');
    expect(document.querySelector('.border-dashed')).toBeNull();
    expect(document.querySelector('.agent-frame')).toBeNull();
  });

  it('mostra erro de tarefas em poço de perigo', async () => {
    useCodeStore.setState({ byConversation: {} });
    mocks.listAgentTasks.mockRejectedValue(new Error('falha atividade'));
    render(<AgentActivityDialog open onOpenChange={() => {}} />);

    const alert = await screen.findByRole('alert');
    expect(alert.className).toContain('rounded-xl');
    expect(alert.className).toContain('bg-danger-soft/70');
    expect(alert.className).toContain('ring-1');
    expect(alert.textContent).toContain('falha atividade');
  });
});
