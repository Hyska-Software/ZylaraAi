// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  getSkills: vi.fn(),
  listWorkspaces: vi.fn(),
  mcpStatus: vi.fn(),
  composioToolkits: vi.fn(),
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
import { AgentEditorDialog } from './AgentEditorDialog';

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
  mocks.composioToolkits.mockResolvedValue([{ slug: 'gmail', name: 'Gmail' }]);
  useUiStore.setState({ agentEditor: { mode: 'create' } });
  useAppStore.setState({
    settings: { ...useAppStore.getState().settings, dockerImage: 'python:3.12' },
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

describe('AgentEditorDialog — criação', () => {
  it('abre com todas as ações básicas e os padrões de workspace/permissão', () => {
    render(<AgentEditorDialog />);
    // Radix Tabs activates on pointer/mouse down, not on a bare click.
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Capacidades' }));

    for (const label of BASIC_ACTIONS) {
      expect(screen.getByRole('switch', { name: label }).getAttribute('aria-checked')).toBe(
        'true',
      );
    }

    expect((screen.getByLabelText('Pasta de trabalho') as HTMLSelectElement).value).toBe('');
    expect((screen.getByLabelText('Permissões') as HTMLSelectElement).value).toBe('autonomous');
    expect((screen.getByLabelText('Ambiente de computador') as HTMLSelectElement).value).toBe(
      'auto',
    );

    // The global image is shown as the effective default, without becoming an override.
    const image = screen.getByLabelText('Imagem Docker do agente (opcional)') as HTMLInputElement;
    expect(image.value).toBe('');
    expect(image.placeholder).toBe('python:3.12');
    expect(screen.getByText(/Sem imagem, usa a configuração global \(python:3\.12\)/)).toBeTruthy();
  });

  it('avisa que o modo Autônomo não pede confirmação e esconde o aviso fora dele', () => {
    render(<AgentEditorDialog />);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Capacidades' }));

    expect(screen.getByText(AUTONOMOUS_MODE_WARNING)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Permissões'), { target: { value: 'edit' } });

    expect(screen.queryByText(AUTONOMOUS_MODE_WARNING)).toBeNull();
  });

  it('herda apps conectados por padrão e permite opt-out por persona', () => {
    render(<AgentEditorDialog />);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Capacidades' }));

    const toggle = screen.getByRole('switch', { name: 'Apps conectados (Composio)' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('Toolkits permitidos')).toBeTruthy();
    expect(screen.getByText('Ferramentas de apps permitidas')).toBeTruthy();
    expect(mocks.composioToolkits).toHaveBeenCalled();

    fireEvent.click(toggle);
    expect(screen.queryByText('Toolkits permitidos')).toBeNull();

    fireEvent.click(toggle);
    expect(screen.getByText('Toolkits permitidos')).toBeTruthy();
  });
});

describe('AgentEditorDialog — templates', () => {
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

  it('oferece os templates dentro do editor e preenche o formulário', () => {
    render(<AgentEditorDialog />);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Templates' }));

    expect(screen.getByText('Busca, compara e cita fontes com cuidado.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Pesquisador/ }));

    // Applying jumps back to Identity with the template fields filled in.
    expect((screen.getByLabelText('Nome') as HTMLInputElement).value).toBe('Pesquisador');
    expect((screen.getByLabelText('Papel') as HTMLInputElement).value).toBe('Pesquisador');
    expect((screen.getByLabelText('Departamento') as HTMLInputElement).value).toBe('Pesquisa');

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Capacidades' }));
    expect(screen.getByRole('switch', { name: 'Busca web' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(screen.getByRole('switch', { name: 'Executar código' }).getAttribute('aria-checked')).toBe(
      'false',
    );
    expect((screen.getByLabelText('Permissões') as HTMLSelectElement).value).toBe('read_only');

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Memória' }));
    expect(screen.getByRole('switch', { name: 'Memória durável' }).getAttribute('aria-checked')).toBe(
      'true',
    );
  });

  it('substitui o perfil anterior ao aplicar outro template', () => {
    render(<AgentEditorDialog />);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Templates' }));
    fireEvent.click(screen.getByRole('button', { name: /^Pesquisador/ }));

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Templates' }));
    fireEvent.click(screen.getByRole('button', { name: /^Engenheiro/ }));

    expect((screen.getByLabelText('Nome') as HTMLInputElement).value).toBe('Engenheiro');

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Capacidades' }));
    expect(screen.getByRole('switch', { name: 'Executar código' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect((screen.getByLabelText('Permissões') as HTMLSelectElement).value).toBe('edit');
  });

  it('não mostra a aba Templates ao editar um agente existente', () => {
    useAgentStore.setState({
      agentsById: { 'agent-1': existing },
      orderedIds: ['agent-1'],
      status: 'ready',
    });
    useUiStore.setState({ agentEditor: { mode: 'edit', agentId: 'agent-1' } });

    render(<AgentEditorDialog />);

    expect(screen.getByRole('tab', { name: 'Identidade' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Templates' })).toBeNull();
  });
});
