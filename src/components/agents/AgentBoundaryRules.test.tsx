// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  listAgentBoundaryRules: vi.fn(),
  createAgentBoundaryRule: vi.fn(),
  deleteAgentBoundaryRule: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }),
}));

import type { AgentBoundaryRuleInput, ApprovalRule } from '@/lib/types';
import { AgentBoundaryRules } from './AgentBoundaryRules';

function rule(id: string): ApprovalRule {
  return {
    id,
    scope: 'agent',
    scopeId: 'agent-1',
    tool: 'run_command',
    matcher: 'prefix',
    pattern: 'rm',
    decision: 'denied',
    createdAt: 1,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listAgentBoundaryRules.mockResolvedValue([]);
  mocks.createAgentBoundaryRule.mockImplementation(async (_agentId: string, input: AgentBoundaryRuleInput) => ({
    ...rule('new-rule'),
    tool: input.tool,
    pattern: input.pattern,
    decision: input.decision,
  }));
  mocks.deleteAgentBoundaryRule.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AgentBoundaryRules', () => {
  it('asks to save the agent before editing boundaries', () => {
    render(<AgentBoundaryRules agentId={null} />);
    expect(screen.getByText(/Salve o agente antes/)).toBeTruthy();
    expect(mocks.listAgentBoundaryRules).not.toHaveBeenCalled();
  });

  it('lists, creates and removes rules for the agent', async () => {
    mocks.listAgentBoundaryRules.mockResolvedValue([rule('existing')]);
    render(<AgentBoundaryRules agentId="agent-1" />);

    expect(await screen.findByText('run_command · prefix')).toBeTruthy();
    expect(screen.getByText('rm')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Ferramenta'), { target: { value: 'computer_click' } });
    fireEvent.change(screen.getByLabelText('Padrão'), { target: { value: '(10, 20)' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar regra' }));

    await waitFor(() =>
      expect(mocks.createAgentBoundaryRule).toHaveBeenCalledWith('agent-1', {
        tool: 'computer_click',
        matcher: 'prefix',
        pattern: '(10, 20)',
        decision: 'denied',
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remover regra' }));
    await waitFor(() =>
      expect(mocks.deleteAgentBoundaryRule).toHaveBeenCalledWith('agent-1', 'existing'),
    );
  });

  it('shows backend errors without losing the form', async () => {
    mocks.listAgentBoundaryRules.mockImplementation(async () => {
      throw new Error('backend offline');
    });
    render(<AgentBoundaryRules agentId="agent-1" />);

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByLabelText('Ferramenta')).toBeTruthy();
  });
});
