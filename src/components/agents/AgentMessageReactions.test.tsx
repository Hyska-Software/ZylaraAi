// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useAgentStore } from '@/lib/store';
import type { Agent } from '@/lib/types';
import { AgentMessageReactions } from './AgentMessageReactions';

function agent(id: string, name: string): Agent {
  return {
    id,
    name,
    role: '',
    description: '',
    avatar: { kind: 'emoji', value: '🤖', shape: 'rounded' },
    department: 'Geral',
    pinned: false,
    sortOrder: 0,
    providerId: 'opencode-go',
    modelId: 'glm-5.3-flash',
    reasoning: null,
    instructions: '',
    promptVersion: 1,
    starters: [],
    capabilities: {
      webSearch: true,
      fileAccess: true,
      codeExecution: true,
      skills: null,
      tools: null,
      mcpServers: null,
    },
    memoryEnabled: false,
    memoryRevision: 0,
    workspaceId: null,
    permissionMode: 'edit',
    dockerImage: null,
    computerEnvironment: 'auto',
    archivedAt: null,
    createdAt: 1,
    updatedAt: 1,
    threadCount: 0,
    lastActiveAt: null,
  };
}

beforeEach(() => {
  useAgentStore.setState({
    agentsById: { 'agent-1': agent('agent-1', 'Ana') },
    orderedIds: ['agent-1'],
    status: 'ready',
  });
});

afterEach(() => {
  cleanup();
});

describe('AgentMessageReactions', () => {
  it('renders nothing without reactions', () => {
    const { container } = render(<AgentMessageReactions reactions={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders a WhatsApp-style pill with the emoji and the agent name', () => {
    render(
      <AgentMessageReactions
        reactions={[{ emoji: '😻', agentId: 'agent-1', createdAt: 10 }]}
      />,
    );
    const pill = screen.getByRole('img', { name: /Ana/i });
    expect(pill.textContent).toBe('😻');
    expect(pill.getAttribute('title')).toMatch(/😻/);
    expect(pill.getAttribute('data-agent-reaction')).toBe('😻');
  });

  it('falls back to a generic agent label when the persona is unknown', () => {
    render(
      <AgentMessageReactions
        reactions={[
          { emoji: '🎉', agentId: 'ghost', createdAt: 1 },
          { emoji: '👍', agentId: null, createdAt: 2 },
        ]}
      />,
    );
    expect(screen.getAllByRole('img')).toHaveLength(2);
    expect(screen.getByRole('img', { name: /🎉/ })).toBeTruthy();
    expect(screen.getByRole('img', { name: /👍/ })).toBeTruthy();
  });
});
