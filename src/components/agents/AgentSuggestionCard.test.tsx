// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  acceptAgentSuggestion: vi.fn(),
  dismissAgentSuggestion: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }),
}));

import { useAgentSuggestionStore } from '@/lib/store/agentSuggestionStore';
import type { AgentSuggestion } from '@/lib/types';
import { AgentSuggestionCard } from './AgentSuggestionCard';

const suggestion: AgentSuggestion = {
  id: 'sug-1',
  agentId: 'agent-1',
  conversationId: 'conv-1',
  kind: 'routine',
  dedupeKey: 'repeat',
  title: 'Uma tarefa repetida foi detectada',
  description: 'Deseja transformar isso em uma rotina?',
  prompt: 'Crie uma rotina para esta tarefa recorrente',
  payloadJson: null,
  status: 'pending',
  createdAt: 1,
  resolvedAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.acceptAgentSuggestion.mockResolvedValue({ ...suggestion, status: 'accepted' });
  mocks.dismissAgentSuggestion.mockResolvedValue({ ...suggestion, status: 'dismissed' });
  useAgentSuggestionStore.setState({ byConversation: {} });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AgentSuggestionCard', () => {
  it('accepts explicitly and fills the composer without mutating state itself', async () => {
    const listener = vi.fn();
    window.addEventListener('zylara:suggest', listener);
    render(<AgentSuggestionCard suggestion={suggestion} />);
    fireEvent.click(screen.getByRole('button', { name: /Aceitar/ }));
    await waitFor(() => expect(mocks.acceptAgentSuggestion).toHaveBeenCalledWith('sug-1'));
    expect(listener).toHaveBeenCalled();
    expect(mocks.dismissAgentSuggestion).not.toHaveBeenCalled();
    window.removeEventListener('zylara:suggest', listener);
  });

  it('dismisses without sending a prompt', async () => {
    render(<AgentSuggestionCard suggestion={suggestion} />);
    fireEvent.click(screen.getByRole('button', { name: /Dispensar/ }));
    await waitFor(() => expect(mocks.dismissAgentSuggestion).toHaveBeenCalledWith('sug-1'));
    expect(mocks.acceptAgentSuggestion).not.toHaveBeenCalled();
  });
});
