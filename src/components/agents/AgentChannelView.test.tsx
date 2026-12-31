// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  listAgentChannels: vi.fn(),
  listAgentChannelMessages: vi.fn(),
  listAgentTasks: vi.fn(),
  postAgentChannelMessage: vi.fn(),
  importAttachments: vi.fn(),
  importClipboardAttachments: vi.fn(),
  deleteAttachment: vi.fn(),
}));

const dialog = vi.hoisted(() => ({ open: vi.fn() }));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: dialog.open }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }),
}));

import { useAgentStore, useAppStore, useUiStore } from '@/lib/store';
import { DEFAULT_AGENT_AVATAR } from '@/lib/agentAvatar';
import type { Agent, AgentChannel, AgentTask, AttachmentInfo } from '@/lib/types';
import { AgentChannelView } from './AgentChannelView';

const channel: AgentChannel = {
  id: 'channel-1',
  name: 'Lançamento',
  pinned: false,
  kind: 'channel',
  memberIds: ['agent-1', 'agent-2'],
  createdAt: 1,
  updatedAt: 1,
  lastMessageAt: null,
};

function agent(
  id: string,
  name: string,
  avatar: Agent['avatar'] = { kind: 'emoji', value: '🤖', shape: 'rounded' },
): Agent {
  return {
    id,
    name,
    role: '',
    description: '',
    avatar,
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
  // jsdom has no scrolling implementation.
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
    configurable: true,
    writable: true,
    value: vi.fn(),
  });
  mocks.listAgentChannels.mockResolvedValue([channel]);
  mocks.listAgentChannelMessages.mockResolvedValue([]);
  mocks.listAgentTasks.mockResolvedValue([]);
  mocks.postAgentChannelMessage.mockResolvedValue({ messages: [], errors: [] });
  mocks.importAttachments.mockResolvedValue([]);
  mocks.importClipboardAttachments.mockResolvedValue([]);
  mocks.deleteAttachment.mockResolvedValue(undefined);
  dialog.open.mockResolvedValue(null);
  useAgentStore.setState({
    agentsById: { 'agent-1': agent('agent-1', 'Ana'), 'agent-2': agent('agent-2', 'Bia') },
    orderedIds: ['agent-1', 'agent-2'],
    status: 'ready',
    error: null,
  });
  useUiStore.setState({ activeChannelId: 'channel-1' });
});

afterEach(() => {
  cleanup();
  useAppStore.setState({
    settings: { ...useAppStore.getState().settings, agentBubbleMessagesEnabled: true },
  });
  vi.restoreAllMocks();
});

describe('AgentChannelView mention picker', () => {
  it('sugere membros ao digitar @ e insere a menção', async () => {
    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    const composer = await screen.findByLabelText('Mensagem para o canal Lançamento');
    fireEvent.change(composer, { target: { value: 'oi @Bi' } });
    const option = await screen.findByRole('option', { name: 'Mencionar Bia' });
    fireEvent.mouseDown(option);
    await waitFor(() =>
      expect((composer as HTMLTextAreaElement).value).toBe('oi @Bia '),
    );
  });

  it('navega a menção por teclado e confirma sem publicar', async () => {
    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    const composer = await screen.findByLabelText('Mensagem para o canal Lançamento');
    fireEvent.change(composer, { target: { value: 'oi @' } });
    await screen.findByRole('option', { name: 'Mencionar Ana' });
    fireEvent.keyDown(composer, { key: 'ArrowDown' });
    fireEvent.keyDown(composer, { key: 'Enter' });
    await waitFor(() =>
      expect((composer as HTMLTextAreaElement).value).toBe('oi @Bia '),
    );
    expect(mocks.postAgentChannelMessage).not.toHaveBeenCalled();
  });

  it('oferta conversa direta com os participantes em uma conversa direta', async () => {
    mocks.listAgentChannels.mockResolvedValue([{ ...channel, kind: 'dm', name: 'DM · Ana ↔ Bia' }]);
    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    expect(await screen.findByText(/Conversa direta entre agentes/)).toBeTruthy();
    expect(screen.queryByLabelText(/Mensagem para o canal/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir conversa com Bia' }));
    expect(useUiStore.getState().activeChannelId).toBeNull();
    expect(useUiStore.getState().activeAgentId).toBe('agent-2');
  });

  it('não duplica o botão do painel do agente no header do canal', async () => {
    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    await screen.findByLabelText('Mensagem para o canal Lançamento');
    // The right panel toggle lives in the layout chrome row (AgentTopBar).
    expect(screen.queryByRole('button', { name: /painel do agente/ })).toBeNull();
  });
});

describe('AgentChannelView — formato em bolhas', () => {
  function agentReply(content: string) {
    return {
      id: 'm-reply',
      channelId: 'channel-1',
      role: 'agent' as const,
      agentId: 'agent-1',
      content,
      attachments: [],
      createdAt: 2,
    };
  }

  it('renderiza a resposta em bolha limitada com Markdown, avatar e nome', async () => {
    mocks.listAgentChannelMessages.mockResolvedValue([agentReply('**Pronta.** Ajustei o texto.')]);
    const { container } = render(
      <AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />,
    );

    const strong = await screen.findByText('Pronta.');
    const bubble = strong.closest('[data-agent-bubble-kind="answer"]');
    expect(bubble).toBeTruthy();
    expect(bubble?.className).toContain('ui-agent-message-bubble');
    expect(bubble?.className).toContain('max-w-full');
    expect(container.querySelector('[data-avatar-kind]')).toBeTruthy();
    expect(screen.getByText('Ana')).toBeTruthy();
  });

  it('volta ao transcript sem bolhas quando o formato em bolhas está desligado', async () => {
    useAppStore.setState({
      settings: { ...useAppStore.getState().settings, agentBubbleMessagesEnabled: false },
    });
    mocks.listAgentChannelMessages.mockResolvedValue([agentReply('Resposta no formato atual.')]);
    const { container } = render(
      <AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />,
    );

    expect(await screen.findByText('Resposta no formato atual.')).toBeTruthy();
    expect(container.querySelector('[data-agent-bubble-format]')).toBeNull();
    expect(container.querySelector('.ui-agent-message-bubble')).toBeNull();
  });
});

describe('AgentChannelView — reações', () => {
  it('mostra o selo de reação na bolha do usuário', async () => {
    mocks.listAgentChannelMessages.mockResolvedValue([
      {
        id: 'm-user',
        channelId: 'channel-1',
        role: 'user',
        agentId: null,
        content: 'Olha o meu gato dormindo',
        attachments: [],
        reactions: [{ emoji: '😻', agentId: 'agent-1', createdAt: 5 }],
        createdAt: 1,
      },
    ]);
    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);

    expect(await screen.findByText('Olha o meu gato dormindo')).toBeTruthy();
    const pill = await screen.findByRole('img', { name: 'Ana reagiu com 😻' });
    expect(pill.getAttribute('data-agent-reaction')).toBe('😻');
  });
});

describe('AgentChannelView — chat parity', () => {
  it('mostra os agentes do grupo no topo do canal', async () => {
    const { container } = render(
      <AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />,
    );
    await screen.findByText('2 agentes · Ana, Bia');
    const header = container.querySelector('header');
    expect(header).not.toBeNull();
    expect(header?.className).not.toContain('border-b');
    expect(header?.querySelector('.ui-info-card')).not.toBeNull();
    expect(within(header as HTMLElement).getByText('Lançamento')).toBeTruthy();
    expect(header?.querySelectorAll('[data-avatar-kind]')).toHaveLength(2);
  });

  it('mostra o líder no header do canal', async () => {
    mocks.listAgentChannels.mockResolvedValue([{ ...channel, leaderAgentId: 'agent-1' }]);
    const { container } = render(
      <AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />,
    );
    await screen.findByText('Líder · Ana');
    const header = container.querySelector('header');
    expect(header).not.toBeNull();
    expect(within(header as HTMLElement).getByText('2 agentes · Ana, Bia')).toBeTruthy();
  });

  it('mostra o agente da tarefa ativa digitando e mantém acesso ao quadro', async () => {
    mocks.listAgentTasks.mockResolvedValue([
      {
        id: 'task-1',
        channelId: 'channel-1',
        parentTaskId: null,
        ownerAgentId: 'agent-2',
        createdByAgentId: 'agent-1',
        createdByUser: false,
        title: 'Resumir notícias de hoje',
        brief: 'Pesquise e resuma.',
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
      },
    ]);
    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    expect(await screen.findByText('Bia está digitando…')).toBeTruthy();
    expect(screen.queryByText('Tarefas em andamento')).toBeNull();
    expect(screen.queryByText('Resumir notícias de hoje')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tarefas do canal' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('usa o composer do chat (envio redondo) sem seletor de modelos', async () => {
    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    const composer = await screen.findByLabelText('Mensagem para o canal Lançamento');
    expect(composer.getAttribute('placeholder')).toBe('Mensagem para #Lançamento…');
    expect(screen.getByRole('button', { name: 'Publicar no canal' })).toBeTruthy();
    // Each member agent owns its route; the channel must not expose a model pill.
    expect(screen.queryByRole('button', { name: /Selecionar modelo/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Selecionar modo de pensamento/ })).toBeNull();
  });

  it('Enter publica e Shift+Enter quebra linha', async () => {
    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    const composer = await screen.findByLabelText('Mensagem para o canal Lançamento');
    fireEvent.change(composer, { target: { value: 'primeira linha' } });
    fireEvent.keyDown(composer, { key: 'Enter', shiftKey: true });
    expect(mocks.postAgentChannelMessage).not.toHaveBeenCalled();
    fireEvent.keyDown(composer, { key: 'Enter' });
    await waitFor(() =>
      expect(mocks.postAgentChannelMessage).toHaveBeenCalledWith('channel-1', 'primeira linha', []),
    );
  });
});

function attachmentInfo(overrides: Partial<AttachmentInfo> = {}): AttachmentInfo {
  return {
    id: 'att-pdf',
    name: 'relatorio.pdf',
    mimeType: 'application/pdf',
    size: 2048,
    kind: 'pdf',
    ...overrides,
  };
}

describe('AgentChannelView — anexos', () => {
  it('colar arquivos com Ctrl+V importa e mostra o chip', async () => {
    mocks.importClipboardAttachments.mockResolvedValue([attachmentInfo()]);
    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    const composer = await screen.findByLabelText('Mensagem para o canal Lançamento');

    fireEvent.paste(composer, { clipboardData: { types: ['Files'], files: [] } });

    await waitFor(() => expect(mocks.importClipboardAttachments).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('relatorio.pdf')).toBeTruthy();
    expect(screen.getByText('PDF · 2 KB')).toBeTruthy();
  });

  it('não intercepta a colagem de texto', async () => {
    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    const composer = await screen.findByLabelText('Mensagem para o canal Lançamento');

    fireEvent.paste(composer, {
      clipboardData: { types: ['text/plain'], files: [], getData: () => 'texto' },
    });

    expect(mocks.importClipboardAttachments).not.toHaveBeenCalled();
  });

  it('anexa pelo botão de clipe e publica somente com anexo', async () => {
    dialog.open.mockResolvedValue('C:\\docs\\relatorio.pdf');
    mocks.importAttachments.mockResolvedValue([attachmentInfo()]);
    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    await screen.findByLabelText('Mensagem para o canal Lançamento');

    const attachButton = screen.getByRole('button', { name: 'Anexar arquivos' });
    expect(attachButton.querySelector('svg.lucide-paperclip')).toBeTruthy();
    expect(attachButton.querySelector('svg.lucide-plus')).toBeNull();
    fireEvent.click(attachButton);
    await waitFor(() =>
      expect(mocks.importAttachments).toHaveBeenCalledWith(['C:\\docs\\relatorio.pdf']),
    );
    await screen.findByText('relatorio.pdf');

    fireEvent.click(screen.getByRole('button', { name: 'Publicar no canal' }));

    await waitFor(() =>
      expect(mocks.postAgentChannelMessage).toHaveBeenCalledWith('channel-1', '', ['att-pdf']),
    );
  });

  it('mostra os anexos das mensagens do histórico', async () => {
    mocks.listAgentChannelMessages.mockResolvedValue([
      {
        id: 'm-1',
        channelId: 'channel-1',
        role: 'user',
        agentId: null,
        content: 'olha o anexo',
        attachments: [attachmentInfo()],
        createdAt: 1,
      },
    ]);

    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);

    expect(await screen.findByText('olha o anexo')).toBeTruthy();
    expect(screen.getByText('relatorio.pdf')).toBeTruthy();
    expect(screen.getByText('PDF · 2 KB')).toBeTruthy();
  });

  it('drag & drop roteado para o canal importa os arquivos', async () => {
    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    await screen.findByLabelText('Mensagem para o canal Lançamento');

    act(() => {
      window.dispatchEvent(
        new CustomEvent('zylara:channel-drop', { detail: { paths: ['C:\\a.pdf'] } }),
      );
    });

    await waitFor(() =>
      expect(mocks.importAttachments).toHaveBeenCalledWith(['C:\\a.pdf']),
    );
  });

  it('recarrega o histórico quando o backend publica uma mensagem no canal', async () => {
    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    await screen.findByLabelText('Mensagem para o canal Lançamento');
    const before = mocks.listAgentChannelMessages.mock.calls.length;
    mocks.listAgentChannelMessages.mockResolvedValue([
      {
        id: 'm-2',
        channelId: 'channel-1',
        role: 'agent',
        agentId: 'agent-1',
        content: 'resposta publicada',
        attachments: [],
        createdAt: 2,
      },
    ]);

    act(() => {
      window.dispatchEvent(
        new CustomEvent('zylara:agent-channel-updated', {
          detail: { channelId: 'channel-1', messageId: 'm-2' },
        }),
      );
    });

    expect(await screen.findByText('resposta publicada')).toBeTruthy();
    expect(mocks.listAgentChannelMessages.mock.calls.length).toBeGreaterThan(before);
  });
});

describe('AgentChannelView — avatares de quem está trabalhando', () => {
  function holdPost() {
    let resolve!: (value: { messages: []; errors: [] }) => void;
    mocks.postAgentChannelMessage.mockImplementation(
      () =>
        new Promise<{ messages: []; errors: [] }>((done) => {
          resolve = done;
        }),
    );
    return () => resolve({ messages: [], errors: [] });
  }

  function distinctAvatars() {
    useAgentStore.setState({
      agentsById: {
        'agent-1': agent('agent-1', 'Ana', { kind: 'emoji', value: '👷', shape: 'rounded' }),
        'agent-2': agent('agent-2', 'Bia'),
      },
    });
  }

  it('mostra o avatar do líder que responde ao post', async () => {
    distinctAvatars();
    mocks.listAgentChannels.mockResolvedValue([{ ...channel, leaderAgentId: 'agent-1' }]);
    const finish = holdPost();
    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    const composer = await screen.findByLabelText('Mensagem para o canal Lançamento');
    fireEvent.change(composer, { target: { value: 'oi equipe' } });
    fireEvent.keyDown(composer, { key: 'Enter' });

    const row = await screen.findByTestId('channel-typing-indicator');
    await waitFor(() => expect(row.querySelectorAll('[data-activity="running"]')).toHaveLength(1));
    expect(within(row).getByText('👷')).toBeTruthy();
    expect(within(row).queryByText('🤖')).toBeNull();
    expect(row.querySelectorAll('.agent-activity-dot')).toHaveLength(3);
    expect(within(row).getByText('Ana está digitando…')).toBeTruthy();
    await act(async () => finish());
  });

  it('mostra apenas a animação de trabalho em um canal com um único agente', async () => {
    distinctAvatars();
    mocks.listAgentChannels.mockResolvedValue([{ ...channel, memberIds: ['agent-1'] }]);
    const finish = holdPost();
    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    const composer = await screen.findByLabelText('Mensagem para o canal Lançamento');
    fireEvent.change(composer, { target: { value: 'oi' } });
    fireEvent.keyDown(composer, { key: 'Enter' });

    const row = await screen.findByTestId('channel-typing-indicator');
    expect(row.querySelectorAll('[data-avatar-kind]')).toHaveLength(0);
    expect(row.querySelectorAll('.agent-activity-dot')).toHaveLength(3);
    expect(within(row).getByText('Ana está digitando…')).toBeTruthy();
    await act(async () => finish());
  });

  it('mostra apenas o avatar do agente mencionado quando não há líder', async () => {
    distinctAvatars();
    const finish = holdPost();
    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    const composer = await screen.findByLabelText('Mensagem para o canal Lançamento');
    fireEvent.change(composer, { target: { value: 'pergunta @Bia ' } });
    fireEvent.keyDown(composer, { key: 'Enter' });

    const row = await screen.findByTestId('channel-typing-indicator');
    await waitFor(() => expect(row.querySelectorAll('[data-activity="running"]')).toHaveLength(1));
    expect(within(row).getByText('🤖')).toBeTruthy();
    expect(within(row).queryByText('👷')).toBeNull();
    expect(within(row).getByText('Bia está digitando…')).toBeTruthy();
    await act(async () => finish());
  });

  it('mostra o avatar do dono da tarefa ativa no indicador de digitação', async () => {
    distinctAvatars();
    mocks.listAgentTasks.mockResolvedValue([
      {
        id: 'task-1',
        channelId: 'channel-1',
        parentTaskId: null,
        ownerAgentId: 'agent-2',
        createdByAgentId: 'agent-1',
        createdByUser: false,
        title: 'Resumir notícias de hoje',
        brief: 'Pesquise e resuma.',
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
      },
    ]);
    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    const row = await screen.findByTestId('channel-typing-indicator');
    const avatar = row.querySelector('[data-avatar-kind][data-activity="running"]');
    expect(avatar).not.toBeNull();
    expect(avatar?.textContent).toBe('🤖');
    expect(within(row).getByText('Bia está digitando…')).toBeTruthy();
  });

  it('remove o indicador ao receber uma transição para estado terminal', async () => {
    const runningTask: AgentTask = {
      id: 'task-1',
      channelId: 'channel-1',
      parentTaskId: null,
      ownerAgentId: 'agent-2',
      createdByAgentId: 'agent-1',
      createdByUser: false,
      title: 'Resumir notícias de hoje',
      brief: 'Pesquise e resuma.',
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
    };
    mocks.listAgentTasks
      .mockResolvedValueOnce([runningTask])
      .mockResolvedValueOnce([{ ...runningTask, status: 'done' }]);
    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    expect(await screen.findByTestId('channel-typing-indicator')).toBeTruthy();

    act(() => {
      window.dispatchEvent(
        new CustomEvent('zylara:agent-task-updated', { detail: { taskId: 'task-1', status: 'done' } }),
      );
    });

    await waitFor(() => expect(screen.queryByTestId('channel-typing-indicator')).toBeNull());
  });
});

describe('AgentChannelView channel composer', () => {
  it('does not render an apps shortcut', async () => {
    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    expect(await screen.findByRole('textbox')).toBeTruthy();
    expect(screen.queryByLabelText('Gerenciar apps conectados')).toBeNull();
  });
});

describe('AgentChannelView — cor da bolha do usuário', () => {
  const userMessage = {
    id: 'm-user-bubble',
    channelId: 'channel-1',
    role: 'user' as const,
    agentId: null,
    content: 'mensagem colorida',
    attachments: [],
    createdAt: 1,
  };

  it('usa a cor do mascote quando o canal tem um único agente', async () => {
    useAgentStore.setState({
      agentsById: {
        'agent-1': agent('agent-1', 'Ana', { ...DEFAULT_AGENT_AVATAR, color: 'blue' }),
      },
      orderedIds: ['agent-1'],
    });
    mocks.listAgentChannels.mockResolvedValue([{ ...channel, memberIds: ['agent-1'] }]);
    mocks.listAgentChannelMessages.mockResolvedValue([userMessage]);

    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    const bubble = await screen.findByText('mensagem colorida');
    expect(bubble.getAttribute('data-agent-tint')).toBe('true');
    expect(bubble.className).toContain('ui-agent-bubble');
    expect(bubble.style.backgroundColor).toBe('rgb(88, 101, 242)');
    expect(bubble.style.color).toBe('rgb(255, 255, 255)');
  });

  it('usa texto branco na bolha rosa de um canal com um agente', async () => {
    useAgentStore.setState({
      agentsById: {
        'agent-1': agent('agent-1', 'Ana', { ...DEFAULT_AGENT_AVATAR, color: 'pink' }),
      },
      orderedIds: ['agent-1'],
    });
    mocks.listAgentChannels.mockResolvedValue([{ ...channel, memberIds: ['agent-1'] }]);
    mocks.listAgentChannelMessages.mockResolvedValue([userMessage]);

    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    const bubble = await screen.findByText('mensagem colorida');
    expect(bubble.getAttribute('data-agent-tint')).toBe('true');
    expect(bubble.className).toContain('ui-agent-bubble');
    expect(bubble.style.backgroundColor).toBe('rgb(235, 69, 158)');
    expect(bubble.style.color).toBe('rgb(255, 255, 255)');
  });

  it('mantém a cor padrão em canais com mais de um agente', async () => {
    useAgentStore.setState({
      agentsById: {
        'agent-1': agent('agent-1', 'Ana', { ...DEFAULT_AGENT_AVATAR, color: 'blue' }),
        'agent-2': agent('agent-2', 'Bia', { ...DEFAULT_AGENT_AVATAR, color: 'pink' }),
      },
      orderedIds: ['agent-1', 'agent-2'],
    });
    mocks.listAgentChannelMessages.mockResolvedValue([userMessage]);

    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    const bubble = await screen.findByText('mensagem colorida');
    expect(bubble.getAttribute('data-agent-tint')).toBeNull();
    expect(bubble.className).not.toContain('ui-agent-bubble');
    expect(bubble.style.backgroundColor).toBe('');
  });

  it('mantém a cor padrão quando o único agente não tem avatar com cor', async () => {
    useAgentStore.setState({
      agentsById: { 'agent-1': agent('agent-1', 'Ana') },
      orderedIds: ['agent-1'],
    });
    mocks.listAgentChannels.mockResolvedValue([{ ...channel, memberIds: ['agent-1'] }]);
    mocks.listAgentChannelMessages.mockResolvedValue([userMessage]);

    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    const bubble = await screen.findByText('mensagem colorida');
    expect(bubble.getAttribute('data-agent-tint')).toBeNull();
    expect(bubble.className).not.toContain('ui-agent-bubble');
    expect(bubble.style.backgroundColor).toBe('');
  });

  it('quebra palavras longas dentro da bolha do usuário', async () => {
    const longWord = 'a'.repeat(400);
    mocks.listAgentChannelMessages.mockResolvedValue([{ ...userMessage, content: longWord }]);

    render(<AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />);
    const bubble = await screen.findByText(longWord);
    expect(bubble.className).toContain('wrap-anywhere');
    expect(bubble.className).toContain('max-w-[80%]');
  });
});

describe('AgentChannelView — largura ampla responsiva', () => {
  it('ocupa a coluna ampla no transcript e no painel de execução, mantendo o composer em 3xl', async () => {
    mocks.listAgentChannelMessages.mockResolvedValue([
      {
        id: 'm-user',
        channelId: 'channel-1',
        role: 'user',
        agentId: 'agent-1',
        content: 'Mensagem larga',
        attachments: [],
        createdAt: 1,
      },
    ]);
    mocks.listAgentTasks.mockResolvedValue([
      {
        id: 'task-1',
        channelId: 'channel-1',
        parentTaskId: null,
        ownerAgentId: 'agent-2',
        createdByAgentId: 'agent-1',
        createdByUser: false,
        title: 'Resumir notícias de hoje',
        brief: 'Pesquise e resuma.',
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
      },
    ]);
    const { container } = render(
      <AgentChannelView channelId="channel-1" onBack={() => {}} onEdit={() => {}} />,
    );

    await screen.findByText('Mensagem larga');
    const log = container.querySelector('[role="log"]') as HTMLElement;
    expect(log).not.toBeNull();
    const transcript = log.parentElement as HTMLElement;
    expect(transcript.className).toContain('max-w-7xl');
    expect(transcript.className).toContain('px-3');
    expect(transcript.className).toContain('sm:px-6');

    const typing = await screen.findByTestId('channel-typing-indicator');
    const runPanel = typing.closest('section') as HTMLElement;
    expect(runPanel.className).toContain('max-w-7xl');
    expect(runPanel.className).toContain('px-3');
    expect(runPanel.className).toContain('sm:px-6');

    const composer = await screen.findByLabelText('Mensagem para o canal Lançamento');
    const composerColumn = composer.closest('.max-w-3xl') as HTMLElement;
    expect(composerColumn).not.toBeNull();
    expect(composerColumn.className).toContain('relative');
    expect(composerColumn.className).not.toContain('max-w-7xl');
    expect(composerColumn.parentElement?.className).toContain('px-4');
    expect(composerColumn.parentElement?.className).not.toContain('sm:px-6');
  });
});
