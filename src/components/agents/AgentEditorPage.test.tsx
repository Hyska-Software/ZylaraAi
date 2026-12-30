// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mocks = vi.hoisted(() => ({
  getSkills: vi.fn(),
  listWorkspaces: vi.fn(),
  mcpStatus: vi.fn(),
  refreshComposio: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

import { i18n } from '@/lib/i18n';
import { AUTONOMOUS_MODE_WARNING_KEY } from '@/lib/permissionModes';

const AUTONOMOUS_MODE_WARNING = i18n.t('code:permissions.autonomousWarning');
import { useAgentStore, useAppStore, useUiStore } from '@/lib/store';
import type { Agent } from '@/lib/types';
import { AgentEditorPage } from './AgentEditorPage';
import { chooseSelectOption } from '@/components/ui/select.testing';

const BASIC_ACTIONS = [
  'Busca web',
  'Acesso a arquivos',
  'Executar código',
  'Delegar tarefas',
  'Automações',
  'Memória compartilhada',
  'Escrever skills',
  'Gerenciar agentes',
  'Computer use',
  'Captura de tela',
  'Browser controlado',
  'Override de Docker',
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSkills.mockResolvedValue([]);
  mocks.listWorkspaces.mockResolvedValue([]);
  mocks.mcpStatus.mockResolvedValue({ servers: [] });
  mocks.refreshComposio.mockResolvedValue(undefined);
  useUiStore.setState({ agentEditor: { mode: 'create' } });
  useAppStore.setState({
    settings: { ...useAppStore.getState().settings, dockerImage: 'python:3.12' },
    composioConnections: [
      { toolkit: 'gmail', status: 'ACTIVE', connectedAccountId: 'ca_gmail' },
      { toolkit: 'github', status: 'ACTIVE', connectedAccountId: 'ca_github' },
      { toolkit: 'gmail', status: 'ACTIVE', connectedAccountId: 'ca_gmail_2' },
      { toolkit: 'slack', status: 'INITIATED', connectedAccountId: 'ca_slack' },
      { toolkit: 'notion', status: 'EXPIRED', connectedAccountId: 'ca_notion' },
    ],
    composioToolkits: [
      { slug: 'gmail', name: 'Gmail', logoUrl: 'https://logos.test/gmail.svg' },
      { slug: 'github', name: 'GitHub' },
      { slug: 'slack', name: 'Slack' },
      { slug: 'notion', name: 'Notion' },
    ],
    composioLoading: false,
    refreshComposio: mocks.refreshComposio,
  });
});

afterEach(() => {
  cleanup();
  useUiStore.setState({ agentEditor: null });
  useAgentStore.setState({
    agentsById: {},
    orderedIds: [],
    status: 'idle',
    error: null,
    mutationById: {},
  });
});

describe('AgentEditorPage — criação', () => {
  it('abre com todas as ações básicas e os padrões de workspace/permissão', async () => {
    const user = userEvent.setup();
    useAgentStore.setState({ agentsById: {}, orderedIds: [], status: 'ready' });
    render(<AgentEditorPage />);

    const department = screen.getByRole('combobox', { name: 'Departamento' });
    expect(department.textContent).toContain('Geral');
    await user.click(department);
    expect(await screen.findByRole('option', { name: 'Geral' })).toBeTruthy();
    await user.keyboard('{Escape}');

    // Radix Tabs activates on pointer/mouse down, not on a bare click.
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Pode usar' }));

    for (const label of BASIC_ACTIONS) {
      const capabilitySwitch = screen.getByRole('switch', { name: label });
      expect(capabilitySwitch.getAttribute('aria-checked')).toBe('true');
      expect(capabilitySwitch.parentElement?.classList.contains('justify-between')).toBe(true);
    }

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Ajustes' }));
    expect(screen.getByRole('combobox', { name: 'Pasta de trabalho' }).textContent).toContain(
      'Pasta interna do aplicativo',
    );
    expect(screen.getByRole('combobox', { name: 'Permissões' }).textContent).toContain('Autônomo');
    expect(
      screen.getByRole('combobox', { name: 'Ambiente de computador' }).textContent,
    ).toContain('Automático');

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Avançado' }));
    // The global image is shown as the effective default, without becoming an override.
    const image = screen.getByLabelText('Imagem Docker do agente (opcional)') as HTMLInputElement;
    expect(image.value).toBe('');
    expect(image.placeholder).toBe('python:3.12');
    expect(screen.getByText(/Sem imagem, usa a configuração global \(python:3\.12\)/)).toBeTruthy();
  });

  it('separa a autorização de shell da execução de código', () => {
    render(<AgentEditorPage />);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Pode usar' }));

    const codeSwitch = screen.getByRole('switch', { name: 'Executar código' });
    const shellSwitch = screen.getByRole('switch', { name: 'Terminal e comandos' });
    expect(codeSwitch.getAttribute('aria-checked')).toBe('true');
    expect(shellSwitch.getAttribute('aria-checked')).toBe('false');
    expect(codeSwitch.parentElement?.classList.contains('justify-between')).toBe(true);
    expect(shellSwitch.parentElement?.classList.contains('justify-between')).toBe(true);

    fireEvent.click(shellSwitch);
    expect(shellSwitch.getAttribute('aria-checked')).toBe('true');
    expect(codeSwitch.getAttribute('aria-checked')).toBe('true');
  });

  it('avisa que o modo Autônomo não pede confirmação e esconde o aviso fora dele', async () => {
    const user = userEvent.setup();
    render(<AgentEditorPage />);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Ajustes' }));

    expect(screen.getByText(AUTONOMOUS_MODE_WARNING)).toBeTruthy();

    await chooseSelectOption(
      user,
      screen.getByRole('combobox', { name: 'Permissões' }),
      'Editar',
    );

    expect(screen.queryByText(AUTONOMOUS_MODE_WARNING)).toBeNull();
  });

  it('mostra apenas apps ativos, todos ligados por padrão e com alternância individual', () => {
    render(<AgentEditorPage />);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Pode usar' }));

    const gmail = screen.getByRole('switch', { name: 'Permitir que o agente acesse Gmail' });
    const github = screen.getByRole('switch', { name: 'Permitir que o agente acesse GitHub' });
    expect(gmail.getAttribute('aria-checked')).toBe('true');
    expect(github.getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('switch', { name: 'Permitir que o agente acesse Slack' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Permitir que o agente acesse Notion' })).toBeNull();
    expect(
      useAppStore.getState().composioToolkits.find((toolkit) => toolkit.slug === 'gmail')?.logoUrl,
    ).toBe('https://logos.test/gmail.svg');
    expect(
      document.querySelector('img[src="https://logos.test/gmail.svg"]') ?? screen.getByText('GM'),
    ).toBeTruthy();
    expect(screen.getByText('GI')).toBeTruthy();
    expect(mocks.refreshComposio).toHaveBeenCalled();
    expect(screen.queryByText('Toolkits permitidos')).toBeNull();
    expect(screen.queryByText('Ferramentas de apps permitidas')).toBeNull();
    expect(screen.queryByLabelText(/conta conectada/i)).toBeNull();

    fireEvent.click(gmail);
    expect(gmail.getAttribute('aria-checked')).toBe('false');
    expect(github.getAttribute('aria-checked')).toBe('true');
  });

  it('permite selecionar um app em um perfil com opt-out explícito', () => {
    const optedOut: Agent = {
      id: 'agent-opted-out',
      name: 'Agente sem apps',
      role: 'Assistente',
      description: '',
      avatar: { kind: 'emoji', value: '🤖', shape: 'rounded' },
      department: '',
      pinned: false,
      sortOrder: 1,
      providerId: 'opencode-go',
      modelId: 'deepseek-v4.1-flash',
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
        composio: {
          enabled: false,
          toolkits: null,
          tools: null,
          connections: {},
          sandbox: false,
        },
      },
      memoryEnabled: false,
      workspaceId: null,
      permissionMode: 'edit',
      archivedAt: null,
      createdAt: 1,
      updatedAt: 1,
      threadCount: 0,
      lastActiveAt: null,
    };
    useAgentStore.setState({
      agentsById: { [optedOut.id]: optedOut },
      orderedIds: [optedOut.id],
      status: 'ready',
    });
    useUiStore.setState({ agentEditor: { mode: 'edit', agentId: optedOut.id } });

    render(<AgentEditorPage />);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Pode usar' }));

    const gmail = screen.getByRole('switch', { name: 'Permitir que o agente acesse Gmail' });
    const github = screen.getByRole('switch', { name: 'Permitir que o agente acesse GitHub' });
    expect(gmail.getAttribute('aria-checked')).toBe('false');
    expect(github.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(gmail);
    expect(gmail.getAttribute('aria-checked')).toBe('true');
    expect(github.getAttribute('aria-checked')).toBe('false');
  });

  it('mostra estado vazio quando não há apps conectados ativos', () => {
    useAppStore.setState({ composioConnections: [] });
    render(<AgentEditorPage />);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Pode usar' }));

    expect(screen.getByText('Nenhum app conectado. Conecte apps em Configurações > Apps.')).toBeTruthy();
    expect(screen.queryAllByRole('switch', { name: /Permitir que o agente acesse/ })).toHaveLength(0);
  });
});

describe('AgentEditorPage — templates', () => {
  const existing: Agent = {
    id: 'agent-1',
    name: 'Irineu',
    role: 'Engenheiro',
    description: '',
    avatar: { kind: 'emoji', value: '🛠️', shape: 'rounded' },
    department: 'Engenharia',
    pinned: false,
    sortOrder: 1,
    providerId: 'opencode-go',
    modelId: 'deepseek-v4.1-flash',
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
    workspaceId: null,
    permissionMode: 'edit',
    archivedAt: null,
    createdAt: 1,
    updatedAt: 1,
    threadCount: 0,
    lastActiveAt: null,
  };

  it('lista departamentos existentes e permite criar um departamento novo', async () => {
    const user = userEvent.setup();
    useAgentStore.setState({
      agentsById: { [existing.id]: existing },
      orderedIds: [existing.id],
      status: 'ready',
    });
    render(<AgentEditorPage />);

    const department = screen.getByRole('combobox', { name: 'Departamento' });
    expect(department.textContent).toContain('Geral');
    await user.click(department);
    expect(await screen.findByRole('option', { name: 'Engenharia' })).toBeTruthy();

    await user.click(screen.getByRole('option', { name: 'Engenharia' }));
    expect(department.textContent).toContain('Engenharia');

    await user.click(department);
    await user.click(await screen.findByRole('option', { name: 'Criar novo departamento' }));
    const newDepartment = screen.getByLabelText('Nome do novo departamento') as HTMLInputElement;
    fireEvent.change(newDepartment, { target: { value: 'Pesquisa Operacional' } });
    expect(newDepartment.value).toBe('Pesquisa Operacional');
  });

  it('mostra status e contagem de tools dos servidores MCP no modo limitado', async () => {
    mocks.mcpStatus.mockResolvedValue({
      servers: [
        {
          name: 'fs',
          enabled: true,
          command: 'npx',
          args: ['-y', '@modelcontextprotocol/server-filesystem'],
          cwd: null,
          envKeys: [],
          status: 'connected',
          toolsCount: 2,
          error: null,
        },
      ],
      tools: [],
      configPath: 'C:\\data\\mcp.json',
      configError: null,
    });
    render(<AgentEditorPage />);

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Avançado' }));
    fireEvent.click(await screen.findByRole('switch', { name: 'Servidores MCP' }));

    expect(await screen.findByText('fs')).toBeTruthy();
    expect(screen.getByText('conectado · 2 tools')).toBeTruthy();
  });

  it('oferece os templates dentro do editor e preenche o formulário', () => {
    render(<AgentEditorPage />);

    expect(screen.getByText('Busca, compara e cita fontes com cuidado.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Pesquisador/ }));

    // Applying jumps back to Identity with the template fields filled in.
    expect((screen.getByLabelText('Nome') as HTMLInputElement).value).toBe('Pesquisador');
    expect((screen.getByLabelText('Papel') as HTMLInputElement).value).toBe('Pesquisador');
    expect(screen.getByRole('combobox', { name: 'Departamento' }).textContent).toContain('Pesquisa');

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Pode usar' }));
    expect(screen.getByRole('switch', { name: 'Busca web' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(screen.getByRole('switch', { name: 'Executar código' }).getAttribute('aria-checked')).toBe(
      'false',
    );
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Ajustes' }));
    expect(screen.getByRole('combobox', { name: 'Permissões' }).textContent).toContain('Leitura');

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Memória' }));
    expect(screen.getByRole('switch', { name: 'Memória durável' }).getAttribute('aria-checked')).toBe(
      'true',
    );
  });

  it('substitui o perfil anterior ao aplicar outro template', () => {
    render(<AgentEditorPage />);
    fireEvent.click(screen.getByRole('button', { name: /^Pesquisador/ }));

    fireEvent.click(screen.getByRole('button', { name: /^Engenheiro/ }));

    expect((screen.getByLabelText('Nome') as HTMLInputElement).value).toBe('Engenheiro');

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Pode usar' }));
    expect(screen.getByRole('switch', { name: 'Executar código' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Ajustes' }));
    expect(screen.getByRole('combobox', { name: 'Permissões' }).textContent).toContain('Editar');
  });

  it('mostra as categorias da página e não exibe templates ao editar', () => {
    useAgentStore.setState({
      agentsById: { 'agent-1': existing },
      orderedIds: ['agent-1'],
      status: 'ready',
    });
    useUiStore.setState({ agentEditor: { mode: 'edit', agentId: 'agent-1' } });

    render(<AgentEditorPage />);

    for (const name of [
      'Visão geral',
      'Instruções',
      'Skills',
      'Memória',
      'Pode usar',
      'Ajustes',
      'Avançado',
    ]) {
      expect(screen.getByRole('tab', { name })).toBeTruthy();
    }
    expect(screen.queryByRole('tab', { name: 'Templates' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Começar com um template' })).toBeNull();
  });
});
