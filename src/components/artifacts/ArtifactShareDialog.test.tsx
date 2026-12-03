// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  listConversations: vi.fn(),
  shareAgentArtifact: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }),
}));

import { useAgentStore } from '@/lib/store';
import type { Agent, Artifact, Conversation } from '@/lib/types';
import { ArtifactShareDialog } from './ArtifactShareDialog';

const artifact: Artifact = {
  id: 'art-1',
  conversationId: 'conv-a',
  name: 'relatorio.pdf',
  mimeType: 'application/pdf',
  kind: 'pdf',
  size: 10,
  createdAt: 1,
};

const conversation: Conversation = {
  id: 'conv-b',
  title: 'Conversa principal',
  createdAt: 1,
  updatedAt: 1,
  pinned: true,
  providerId: 'opencode-go',
  modelId: 'glm-5.3-flash',
  messageCount: 0,
  mode: 'agent',
  agentId: 'agent-b',
  isMain: true,
};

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
  vi.clearAllMocks();
  mocks.listConversations.mockResolvedValue([conversation]);
  mocks.shareAgentArtifact.mockResolvedValue({ id: 'share-1' });
  useAgentStore.setState({
    agentsById: { 'agent-b': agent('agent-b', 'Bia') },
    orderedIds: ['agent-b'],
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ArtifactShareDialog', () => {
  it('copies the artifact to the selected agent with a relative path', async () => {
    render(<ArtifactShareDialog artifact={artifact} open onOpenChange={() => {}} />);
    expect(await screen.findByLabelText('Conversa do agente de destino')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Caminho de destino'), {
      target: { value: 'relatorios/relatorio.pdf' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Copiar arquivo' }));
    await waitFor(() =>
      expect(mocks.shareAgentArtifact).toHaveBeenCalledWith(
        'art-1',
        'conv-b',
        'relatorios/relatorio.pdf',
      ),
    );
  });

  it('does not share when the dialog is cancelled', () => {
    render(<ArtifactShareDialog artifact={artifact} open onOpenChange={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(mocks.shareAgentArtifact).not.toHaveBeenCalled();
  });
});
