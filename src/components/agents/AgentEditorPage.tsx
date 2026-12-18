import { useTranslation } from 'react-i18next';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Bot, Loader2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';

import { AgentBoundaryRules } from './AgentBoundaryRules';
import { AgentMemoryPanel } from './AgentMemoryPanel';
import { AgentAvatar } from './AgentAvatar';
import { AgentAvatarPicker } from './AgentAvatarPicker';
import { AgentTemplateGallery } from './AgentTemplateGallery';
import { AgentWorkspacePicker } from './AgentWorkspacePicker';
import { inputFromAgent, localizedDepartment } from './agentUtils';
import { PageContent } from '@/components/layout/PageContent';
import {
  Button,
  Input,
  Label,
  NativeSelect,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
} from '@/components/ui';
import { ThinkingSelector } from '@/components/models/ThinkingSelector';
import { api } from '@/lib/api';
import { DEFAULT_AGENT_AVATAR } from '@/lib/agentAvatar';
import { DEFAULT_AGENT_CAPABILITIES } from '@/lib/agentDefaults';
import { AGENT_TOOL_OPTIONS as TOOL_OPTIONS } from '@/lib/agentToolOptions';
import {
  localizedAgentTemplate,
  templateCapabilities,
  type AgentTemplate,
} from '@/lib/agentTemplates';
import { reasoningForModel } from '@/lib/modelMenu';
import { AUTONOMOUS_MODE_WARNING_KEY } from '@/lib/permissionModes';
import { selectAgent, useAgentStore, useAppStore, useChatStore, useUiStore } from '@/lib/store';
import type {
  AgentAvatar as AgentAvatarSpec,
  AgentCapabilities,
  AgentInput,
  ComposioCapabilities,
  ComputerEnvironment,
  McpServerSummary,
  PermissionMode,
  ReasoningSelection,
  SkillSummary,
  Workspace,
} from '@/lib/types';
import { cn } from '@/lib/utils';

interface FormState {
  name: string;
  role: string;
  description: string;
  avatar: AgentAvatarSpec;
  department: string;
  providerId: string;
  modelId: string;
  fallbackProviderId: string;
  fallbackModelId: string;
  reasoning: ReasoningSelection | null;
  instructions: string;
  starters: string;
  capabilities: AgentCapabilities;
  memoryEnabled: boolean;
  workspaceId: string;
  permissionMode: PermissionMode;
  dockerImage: string;
  computerEnvironment: ComputerEnvironment;
  /** Plugin template this draft came from (audit only, never editable). */
  template: AgentInput['template'];
}

function emptyForm(providerId: string, modelId: string): FormState {
  return {
    name: '',
    role: '',
    description: '',
    avatar: DEFAULT_AGENT_AVATAR,
    department: '',
    providerId,
    modelId,
    fallbackProviderId: '',
    fallbackModelId: '',
    reasoning: null,
    instructions: '',
    starters: '',
    capabilities: { ...DEFAULT_AGENT_CAPABILITIES },
    memoryEnabled: false,
    workspaceId: '',
    permissionMode: 'autonomous',
    dockerImage: '',
    computerEnvironment: 'auto',
    template: null,
  };
}

function toggleList(values: string[] | null, name: string): string[] {
  const current = values ?? [];
  return current.includes(name)
    ? current.filter((value) => value !== name)
    : [...current, name];
}

const CREATE_DEPARTMENT_VALUE = '__create_department__';

export function AgentEditorPage() {
  const { t } = useTranslation('agents');
  const { t: tc } = useTranslation('code');
  const editor = useUiStore((state) => state.agentEditor);
  const close = useUiStore((state) => state.closeAgentEditor);
  const setActiveAgentId = useUiStore((state) => state.setActiveAgentId);
  const providers = useAppStore((state) => state.providers);
  const selection = useAppStore((state) => state.selection);
  const settings = useAppStore((state) => state.settings);
  const composioConnections = useAppStore((state) => state.composioConnections);
  const composioToolkits = useAppStore((state) => state.composioToolkits);
  const composioLoading = useAppStore((state) => state.composioLoading);
  const refreshComposio = useAppStore((state) => state.refreshComposio);
  const agent = useAgentStore((state) =>
    editor?.mode === 'edit' ? selectAgent(state, editor.agentId) : null,
  );
  const agentsById = useAgentStore((state) => state.agentsById);
  const createAgent = useAgentStore((state) => state.create);
  const updateAgent = useAgentStore((state) => state.update);
  const saving = useAgentStore((state) =>
    editor?.mode === 'edit' ? state.mutationById[editor.agentId] === 'saving' : false,
  );

  const fallbackProvider =
    providers.find((provider) => provider.id === selection.providerId) ?? providers[0];
  const globalDockerImage = settings.dockerImage?.trim() || 'node:22-bookworm';
  const [form, setForm] = useState<FormState>(() =>
    emptyForm(fallbackProvider?.id ?? '', fallbackProvider?.defaultModelId ?? ''),
  );
  const [tab, setTab] = useState('overview');
  const [appliedTemplateId, setAppliedTemplateId] = useState<string | null>(null);
  const [creatingDepartment, setCreatingDepartment] = useState(false);
  const [newDepartment, setNewDepartment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [skills, setSkills] = useState<SkillSummary[]>([]);
  const [skillsLoading, setSkillsLoading] = useState(false);
  const [mcpServers, setMcpServers] = useState<McpServerSummary[]>([]);
  const [mcpLoading, setMcpLoading] = useState(false);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspacesLoading, setWorkspacesLoading] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const generalDepartment = t('departments.general');
  const departmentOptions = useMemo(() => {
    const seen = new Set([generalDepartment.toLowerCase()]);
    const departments = Object.values(agentsById)
      .map((existingAgent) => existingAgent.department)
      .concat(form.department)
      .map((department) => localizedDepartment(department))
      .filter((department) => {
        const key = department.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((left, right) => left.localeCompare(right));
    return [generalDepartment, ...departments];
  }, [agentsById, form.department, generalDepartment]);

  /* Each tab starts at the top: the body is shared so the previous scroll
     position would otherwise leak into a shorter tab. */
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [tab]);

  useEffect(() => {
    if (!editor) return;
    setError(null);
    setTab('overview');
    setAppliedTemplateId(null);
    setCreatingDepartment(false);
    setNewDepartment('');
    if (editor.mode === 'edit' && agent) {
      const input = inputFromAgent(agent);
      setForm({
        name: input.name,
        role: input.role,
        description: input.description,
        avatar: input.avatar,
        department: localizedDepartment(input.department),
        providerId: input.providerId,
        modelId: input.modelId,
        fallbackProviderId: input.fallbackProviderId ?? '',
        fallbackModelId: input.fallbackModelId ?? '',
        reasoning: input.reasoning,
        instructions: input.instructions,
        starters: input.starters.join('\n'),
        capabilities: input.capabilities,
        memoryEnabled: input.memoryEnabled,
        workspaceId: input.workspaceId ?? '',
        permissionMode: input.permissionMode,
        dockerImage: input.dockerImage ?? '',
        computerEnvironment: input.computerEnvironment ?? 'auto',
        // `Agent` does not expose the template origin; leave the field absent so
        // an update never clears an audit reference set at creation.
        template: undefined,
      });
    } else if (editor.mode === 'create' && editor.draft) {
      const draft = editor.draft;
      setForm({
        name: draft.name,
        role: draft.role,
        description: draft.description,
        avatar: draft.avatar,
        department: localizedDepartment(draft.department),
        providerId: draft.providerId,
        modelId: draft.modelId,
        fallbackProviderId: draft.fallbackProviderId ?? '',
        fallbackModelId: draft.fallbackModelId ?? '',
        reasoning: draft.reasoning,
        instructions: draft.instructions,
        starters: draft.starters.join('\n'),
        capabilities: { ...DEFAULT_AGENT_CAPABILITIES, ...draft.capabilities },
        memoryEnabled: draft.memoryEnabled,
        workspaceId: draft.workspaceId ?? '',
        permissionMode: draft.permissionMode,
        dockerImage: draft.dockerImage ?? '',
        computerEnvironment: draft.computerEnvironment ?? 'auto',
        template: draft.template ?? null,
      });
    } else {
      setForm({
        ...emptyForm(fallbackProvider?.id ?? '', fallbackProvider?.defaultModelId ?? ''),
        role: t('editor.roleDefault'),
        department: t('departments.general'),
      });
    }
    // `agent?.updatedAt` refreshes the form after the store receives the save.
  }, [editor?.mode, editor?.mode === 'edit' ? editor.agentId : null, agent?.updatedAt]);

  useEffect(() => {
    if (!editor) return;
    let disposed = false;
    setSkillsLoading(true);
    void api
      .getSkills()
      .then((list) => {
        if (!disposed) setSkills(list);
      })
      .catch(() => {
        if (!disposed) setSkills([]);
      })
      .finally(() => {
        if (!disposed) setSkillsLoading(false);
      });
    setWorkspacesLoading(true);
    void api
      .listWorkspaces()
      .then((list) => {
        if (!disposed) setWorkspaces(list);
      })
      .catch(() => {
        if (!disposed) setWorkspaces([]);
      })
      .finally(() => {
        if (!disposed) setWorkspacesLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, [editor !== null]);

  // MCP discovery starts servers; only do it when the advanced tab is
  // actually opened.
  useEffect(() => {
    if (!editor || tab !== 'advanced' || mcpServers.length > 0) return;
    let disposed = false;
    setMcpLoading(true);
    void api
      .mcpStatus()
      .then((status) => {
        if (!disposed) setMcpServers(Array.isArray(status.servers) ? status.servers : []);
      })
      .catch(() => {
        if (!disposed) setMcpServers([]);
      })
      .finally(() => {
        if (!disposed) setMcpLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, [editor, tab, mcpServers.length]);

  // Refresh connected-app state only when the access tab needs it.
  useEffect(() => {
    if (!editor || tab !== 'access') return;
    void refreshComposio();
  }, [editor, tab, refreshComposio]);

  // Missing/legacy Composio settings inherit every active connection by default.
  const composio: ComposioCapabilities = {
    ...(form.capabilities.composio ?? {}),
    enabled: form.capabilities.composio?.enabled ?? true,
    toolkits: form.capabilities.composio?.toolkits ?? null,
    tools: form.capabilities.composio?.tools ?? null,
    connections: form.capabilities.composio?.connections ?? {},
    sandbox: form.capabilities.composio?.sandbox ?? false,
  };
  const connectedComposioApps = useMemo(() => {
    const toolkitBySlug = new Map(
      composioToolkits.map((toolkit) => [toolkit.slug, toolkit] as const),
    );
    const connectionByToolkit = new Map<string, (typeof composioConnections)[number]>();
    for (const connection of composioConnections) {
      if (
        connection.status.toUpperCase() !== 'ACTIVE' ||
        connectionByToolkit.has(connection.toolkit)
      ) {
        continue;
      }
      connectionByToolkit.set(connection.toolkit, connection);
    }
    return Array.from(connectionByToolkit, ([slug, connection]) => {
      const toolkit = toolkitBySlug.get(slug);
      return {
        slug,
        name:
          toolkit?.name?.trim() ||
          connection.alias?.trim() ||
          connection.wordId?.trim() ||
          slug,
        logoUrl: toolkit?.logoUrl ?? null,
      };
    });
  }, [composioConnections, composioToolkits]);
  const isComposioToolkitEnabled = (slug: string) =>
    composio.enabled && (composio.toolkits === null || composio.toolkits.includes(slug));
  const toggleComposioToolkit = (slug: string, checked: boolean) => {
    const selected = new Set(
      composio.enabled
        ? (composio.toolkits ?? connectedComposioApps.map((app) => app.slug))
        : [],
    );
    if (checked) selected.add(slug);
    else selected.delete(slug);
    setCapability('composio', {
      ...composio,
      enabled: true,
      toolkits: [...selected],
    });
  };
  const provider = useMemo(
    () => providers.find((entry) => entry.id === form.providerId) ?? fallbackProvider,
    [providers, form.providerId, fallbackProvider],
  );
  const model = useMemo(
    () => provider?.models.find((entry) => entry.id === form.modelId) ?? null,
    [provider, form.modelId],
  );
  const backupProvider = useMemo(
    () => providers.find((entry) => entry.id === form.fallbackProviderId),
    [providers, form.fallbackProviderId],
  );

  const set = <Key extends keyof FormState>(key: Key, value: FormState[Key]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const setCapability = <Key extends keyof AgentCapabilities>(
    key: Key,
    value: AgentCapabilities[Key],
  ) => setForm((current) => ({ ...current, capabilities: { ...current.capabilities, [key]: value } }));

  /* The gallery is a starting point: it fills the whole role profile —
     identity, instructions, capabilities, permission mode and durable memory —
     leaving model, fallback, workspace and Docker to the user. */
  const applyTemplate = (template: AgentTemplate) => {
    const localized = localizedAgentTemplate(template);
    setAppliedTemplateId(template.id);
    setCreatingDepartment(false);
    setNewDepartment('');
    setForm((current) => ({
      ...current,
      name: localized.name,
      role: localized.role,
      description: localized.description,
      department: localizedDepartment(localized.department),
      avatar: template.avatar,
      instructions: localized.instructions,
      starters: localized.starters.join('\n'),
      capabilities: templateCapabilities(template),
      memoryEnabled: template.memoryEnabled ?? false,
      permissionMode: localized.permissionMode ?? 'autonomous',
      template: localized.template ?? null,
    }));
    setError(null);
    setTab('overview');
    toast.success(t('editor.templates.applied'), { description: localized.name });
  };

  const submit = async () => {
    if (submitting) return;
    if (!form.name.trim()) {
      setError(t('editor.validation.name'));
      setTab('overview');
      return;
    }
    if (!form.role.trim()) {
      setError(t('editor.validation.role'));
      setTab('overview');
      return;
    }
    if (creatingDepartment && !newDepartment.trim()) {
      setError(t('editor.validation.department'));
      setTab('overview');
      return;
    }
    if (!form.providerId || !form.modelId) {
      setError(t('editor.validation.model'));
      setTab('settings');
      return;
    }
    const input: AgentInput = {
      name: form.name.trim(),
      role: form.role.trim(),
      description: form.description.trim(),
      avatar: form.avatar,
      department: creatingDepartment
        ? newDepartment.trim()
        : form.department.trim() || t('departments.general'),
      providerId: form.providerId,
      modelId: form.modelId,
      fallbackProviderId: form.fallbackProviderId.trim() || null,
      fallbackModelId: form.fallbackModelId.trim() || null,
      reasoning: form.reasoning,
      instructions: form.instructions,
      starters: form.starters
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 3),
      capabilities: form.capabilities,
      memoryEnabled: form.memoryEnabled,
      workspaceId: form.workspaceId.trim() || null,
      permissionMode: form.permissionMode,
      dockerImage: form.dockerImage.trim() || null,
      computerEnvironment: form.computerEnvironment,
      template: form.template,
    };
    setError(null);
    setSubmitting(true);
    try {
      if (editor?.mode === 'edit') {
        const updated = await updateAgent(editor.agentId, input);
        await useChatStore.getState().refreshConversations();
        toast.success(t('editor.updated'), { description: updated.name });
      } else {
        const created = await createAgent(input);
        await useChatStore.getState().refreshConversations();
        setActiveAgentId(created.id);
        toast.success(t('editor.created'), { description: created.name });
      }
      close();
    } catch (caught) {
      setError(String(caught));
    } finally {
      setSubmitting(false);
    }
  };

  const pageTitle =
    form.name.trim() ||
    (editor?.mode === 'edit' ? t('editor.titleEdit') : t('editor.titleCreate'));
  const pageSubtitle =
    [form.role.trim(), localizedDepartment(form.department)].filter(Boolean).join(' · ') ||
    t('editor.description');

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
        <header className="shrink-0 border-b border-border/70">
          <PageContent className="flex items-center gap-3 px-6 py-4">
            <Button
              size="sm"
              variant="ghost"
              onClick={close}
              disabled={saving || submitting}
              aria-label={t('editor.back')}
            >
              <ArrowLeft className="mr-1.5 size-4" />
              {t('editor.back')}
            </Button>
            <AgentAvatar avatar={form.avatar} size="lg" />
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-xl font-semibold tracking-tight text-foreground">
                {pageTitle}
              </h1>
              <p className="truncate text-[13px] text-foreground-muted">{pageSubtitle}</p>
            </div>
          </PageContent>
          <PageContent className="px-6">
            <TabsList
              aria-label={t('editor.tabsLabel')}
              className="h-10 w-full justify-start gap-5 overflow-x-auto rounded-none bg-transparent p-0 scrollbar-none"
            >
              <TabsTrigger value="overview" variant="underline">
                {t('editor.tabs.overview')}
              </TabsTrigger>
              <TabsTrigger value="instructions" variant="underline">
                {t('editor.tabs.instructions')}
              </TabsTrigger>
              <TabsTrigger value="skills" variant="underline">
                {t('editor.tabs.skills')}
              </TabsTrigger>
              <TabsTrigger value="memory" variant="underline">
                {t('editor.tabs.memory')}
              </TabsTrigger>
              <TabsTrigger value="access" variant="underline">
                {t('editor.tabs.access')}
              </TabsTrigger>
              <TabsTrigger value="settings" variant="underline">
                {t('editor.tabs.settings')}
              </TabsTrigger>
              <TabsTrigger value="advanced" variant="underline">
                {t('editor.tabs.advanced')}
              </TabsTrigger>
            </TabsList>
          </PageContent>
        </header>

        <div
          ref={bodyRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        >
          <PageContent className="space-y-4 px-6 py-5">
            <TabsContent value="overview" className="space-y-4">
              {editor?.mode === 'create' ? (
                <section className="space-y-4 rounded-xl bg-surface p-4">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">
                      {t('editor.templates.title')}
                    </h2>
                    <p className="mt-1 text-[12px] leading-relaxed text-foreground-muted">
                      {t('templatesDialog.description')}
                    </p>
                  </div>
                  <AgentTemplateGallery onPick={applyTemplate} selectedId={appliedTemplateId} />
                  <p className="text-[11px] leading-relaxed text-foreground-subtle">
                    {t('editor.templates.note')}
                  </p>
                </section>
              ) : null}

              <section className="space-y-4 rounded-xl bg-surface p-4">
                <div className="flex items-center gap-3">
                  <AgentAvatar avatar={form.avatar} size="md" />
                  <div className="min-w-0 flex-1">
                    <h2 className="text-sm font-semibold text-foreground">
                      {t('editor.avatar.title')}
                    </h2>
                    <p className="text-[11px] text-foreground-subtle">
                      {t('editor.avatar.hint')}
                    </p>
                  </div>
                </div>
                <AgentAvatarPicker
                  value={form.avatar}
                  onChange={(avatar) => set('avatar', avatar)}
                />
              </section>

              <section className="space-y-4 rounded-xl bg-surface p-4">
                <div className="space-y-1.5">
                  <Label htmlFor="agent-name">{t('editor.name')}</Label>
                  <Input
                    id="agent-name"
                    value={form.name}
                    maxLength={40}
                    placeholder={t('editor.namePlaceholder')}
                    onChange={(event) => set('name', event.target.value)}
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="agent-role">{t('editor.role')}</Label>
                    <Input
                      id="agent-role"
                      value={form.role}
                      maxLength={80}
                      placeholder={t('editor.rolePlaceholder')}
                      onChange={(event) => set('role', event.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="agent-department">{t('editor.department')}</Label>
                    <NativeSelect
                      id="agent-department"
                      value={creatingDepartment ? CREATE_DEPARTMENT_VALUE : form.department}
                      onChange={(event) => {
                        const value = event.target.value;
                        setError(null);
                        if (value === CREATE_DEPARTMENT_VALUE) {
                          setCreatingDepartment(true);
                          setNewDepartment('');
                          return;
                        }
                        setCreatingDepartment(false);
                        setNewDepartment('');
                        set('department', value);
                      }}
                    >
                      {departmentOptions.map((department) => (
                        <option key={department} value={department}>
                          {department}
                        </option>
                      ))}
                      <option value={CREATE_DEPARTMENT_VALUE}>
                        {t('editor.departmentCreate')}
                      </option>
                    </NativeSelect>
                    {creatingDepartment ? (
                      <div className="space-y-1.5">
                        <Label htmlFor="agent-department-new">
                          {t('editor.departmentNewLabel')}
                        </Label>
                        <Input
                          id="agent-department-new"
                          value={newDepartment}
                          maxLength={40}
                          placeholder={t('editor.departmentPlaceholder')}
                          onChange={(event) => {
                            setNewDepartment(event.target.value);
                            setError(null);
                          }}
                        />
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="agent-description">{t('editor.descriptionField')}</Label>
                  <Input
                    id="agent-description"
                    value={form.description}
                    maxLength={500}
                    placeholder={t('editor.descriptionPlaceholder')}
                    onChange={(event) => set('description', event.target.value)}
                  />
                </div>

                <div className="rounded-lg bg-surface-hover p-3">
                  <div className="flex items-center gap-2 text-[12px] text-foreground-muted">
                    <Bot className="size-4 text-accent" />
                    {t('editor.identityNote')}
                  </div>
                </div>
              </section>
            </TabsContent>

            <TabsContent value="settings" className="space-y-4">
              <div className="space-y-4 rounded-xl bg-surface p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="agent-provider">{t('editor.provider')}</Label>
                    <NativeSelect
                      id="agent-provider"
                      value={form.providerId}
                      onChange={(event) => {
                        const next = providers.find((entry) => entry.id === event.target.value);
                        const nextModel = next?.models.find(
                          (entry) => entry.id === next.defaultModelId,
                        );
                        setForm((current) => ({
                          ...current,
                          providerId: event.target.value,
                          modelId: next?.defaultModelId ?? '',
                          reasoning: reasoningForModel(nextModel, current.reasoning),
                        }));
                      }}
                    >
                      {providers.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="agent-model">{t('editor.model')}</Label>
                    <NativeSelect
                      id="agent-model"
                      value={form.modelId}
                      onChange={(event) => {
                        const nextModel = provider?.models.find(
                          (entry) => entry.id === event.target.value,
                        );
                        setForm((current) => ({
                          ...current,
                          modelId: event.target.value,
                          reasoning: reasoningForModel(nextModel, current.reasoning),
                        }));
                      }}
                    >
                      {provider &&
                      form.modelId &&
                      !provider.models.some((entry) => entry.id === form.modelId) ? (
                        <option value={form.modelId}>{t('editor.modelUnavailable', { model: form.modelId })}</option>
                      ) : null}
                      {(provider?.models ?? []).map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                </div>
                <ThinkingSelector
                  model={model}
                  value={form.reasoning}
                  onChange={(reasoning) => set('reasoning', reasoning)}
                />
              </div>

              <div className="space-y-3 rounded-xl bg-surface p-4">
                <div>
                  <p className="text-[12px] font-medium text-foreground">{t('editor.fallback.title')}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-foreground-subtle">
                    {t('editor.fallback.description')}
                  </p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="agent-fallback-provider">{t('editor.fallback.provider')}</Label>
                    <NativeSelect
                      id="agent-fallback-provider"
                      value={form.fallbackProviderId}
                      onChange={(event) => {
                        const value = event.target.value;
                        const next = providers.find((entry) => entry.id === value);
                        const nextModel =
                          next?.models.find((entry) => entry.id === next.defaultModelId) ??
                          next?.models[0];
                        setForm((current) => ({
                          ...current,
                          fallbackProviderId: value,
                          fallbackModelId: value ? (nextModel?.id ?? '') : '',
                        }));
                      }}
                    >
                      <option value="">{t('editor.fallback.none')}</option>
                      {providers.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="agent-fallback-model">{t('editor.fallback.model')}</Label>
                    <NativeSelect
                      id="agent-fallback-model"
                      value={form.fallbackModelId}
                      disabled={!form.fallbackProviderId}
                      onChange={(event) => set('fallbackModelId', event.target.value)}
                    >
                      {!form.fallbackProviderId ? <option value="">—</option> : null}
                      {(backupProvider?.models ?? []).map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                </div>
              </div>

              <p className="text-[11px] leading-relaxed text-foreground-subtle">
                {t('editor.modelNote')}
              </p>

              <section className="space-y-3 rounded-xl bg-surface p-4">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    {t('editor.workspace.title')}
                  </h2>
                  <p className="mt-1 text-[11px] leading-relaxed text-foreground-subtle">
                    {t('editor.workspace.description')}
                  </p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="agent-workspace">{t('editor.workspace.folder')}</Label>
                    <NativeSelect
                      id="agent-workspace"
                      value={form.workspaceId}
                      disabled={workspacesLoading}
                      onChange={(event) => set('workspaceId', event.target.value)}
                    >
                      <option value="">{t('editor.workspace.internal')}</option>
                      {workspaces.map((workspace) => (
                        <option key={workspace.id} value={workspace.id}>
                          {workspace.trusted
                            ? workspace.name
                            : t('editor.workspace.untrusted', { name: workspace.name })}
                        </option>
                      ))}
                    </NativeSelect>
                    <AgentWorkspacePicker
                      onSelected={(workspace) => {
                        setWorkspaces((current) => [
                          ...current.filter((item) => item.id !== workspace.id),
                          workspace,
                        ]);
                        set('workspaceId', workspace.id);
                      }}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="agent-permission">{t('editor.permissionsLabel')}</Label>
                    <NativeSelect
                      id="agent-permission"
                      value={form.permissionMode}
                      onChange={(event) =>
                        set('permissionMode', event.target.value as PermissionMode)
                      }
                    >
                      <option value="read_only">{t('editor.permissions.readOnly')}</option>
                      <option value="review">{t('editor.permissions.review')}</option>
                      <option value="edit">{t('editor.permissions.edit')}</option>
                      <option value="autonomous">{t('editor.permissions.autonomous')}</option>
                    </NativeSelect>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="agent-computer-environment">
                    {t('editor.environmentLabel')}
                  </Label>
                  <NativeSelect
                    id="agent-computer-environment"
                    value={form.computerEnvironment}
                    onChange={(event) =>
                      set('computerEnvironment', event.target.value as ComputerEnvironment)
                    }
                  >
                    <option value="auto">{t('editor.environment.auto')}</option>
                    <option value="private_desktop">{t('editor.environment.privateDesktop')}</option>
                    <option value="this_computer">{t('editor.environment.thisComputer')}</option>
                    <option value="browser">{t('editor.environment.browser')}</option>
                    <option value="off">{t('editor.environment.off')}</option>
                  </NativeSelect>
                  <p className="text-[11px] text-foreground-subtle">
                    {t('editor.environmentNote')}
                  </p>
                </div>
                {form.workspaceId &&
                workspaces.find((workspace) => workspace.id === form.workspaceId)?.trusted ===
                  false ? (
                  <p className="text-[11px] text-warning">
                    {t('editor.trustFolderWarning')}
                  </p>
                ) : null}
                {!form.workspaceId ? (
                  <p className="text-[11px] text-foreground-subtle">
                    {t('editor.internalFolderNote')}
                  </p>
                ) : null}
              </section>
            </TabsContent>

            <TabsContent value="instructions" className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="agent-instructions">{t('editor.instructions')}</Label>
                <Textarea
                  id="agent-instructions"
                  value={form.instructions}
                  rows={9}
                  maxLength={32 * 1024}
                  className="min-h-52 resize-y"
                  placeholder={t('editor.instructionsPlaceholder')}
                  onChange={(event) => set('instructions', event.target.value)}
                />
                <p className="text-[11px] text-foreground-subtle">
                  {t('editor.instructionsNote')}
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="agent-starters">{t('editor.starters')}</Label>
                <Textarea
                  id="agent-starters"
                  value={form.starters}
                  rows={3}
                  className="min-h-20 resize-y"
                  placeholder={t('editor.startersPlaceholder')}
                  onChange={(event) => set('starters', event.target.value)}
                />
              </div>
            </TabsContent>

            <TabsContent value="access" className="space-y-4">
              <div className="space-y-2 rounded-xl bg-surface p-4">
                <p className="flex items-center gap-1.5 text-[12px] font-medium text-foreground">
                  <Sparkles className="size-3.5 text-accent" />
                  {t('editor.basicActions')}
                </p>
                <Switch
                  checked={form.capabilities.webSearch}
                  onCheckedChange={(checked) => setCapability('webSearch', checked)}
                  label={t('editor.capabilities.webSearch.label')}
                  description={t('editor.capabilities.webSearch.description')}
                />
                <Switch
                  checked={form.capabilities.fileAccess}
                  onCheckedChange={(checked) => setCapability('fileAccess', checked)}
                  label={t('editor.capabilities.fileAccess.label')}
                  description={t('editor.capabilities.fileAccess.description')}
                />
                <Switch
                  checked={form.capabilities.codeExecution}
                  onCheckedChange={(checked) => setCapability('codeExecution', checked)}
                  label={t('editor.capabilities.codeExecution.label')}
                  description={t('editor.capabilities.codeExecution.description')}
                />
                <Switch
                  checked={form.capabilities.shellExecution ?? false}
                  onCheckedChange={(checked) => setCapability('shellExecution', checked)}
                  label={t('editor.capabilities.shellExecution.label')}
                  description={t('editor.capabilities.shellExecution.description')}
                />
                <Switch
                  checked={form.capabilities.delegation ?? false}
                  onCheckedChange={(checked) => setCapability('delegation', checked)}
                  label={t('editor.capabilities.delegation.label')}
                  description={t('editor.capabilities.delegation.description')}
                />
                <Switch
                  checked={form.capabilities.automation ?? false}
                  onCheckedChange={(checked) => setCapability('automation', checked)}
                  label={t('editor.capabilities.automation.label')}
                  description={t('editor.capabilities.automation.description')}
                />
                <Switch
                  checked={form.capabilities.sharedMemory ?? false}
                  onCheckedChange={(checked) => setCapability('sharedMemory', checked)}
                  label={t('editor.capabilities.sharedMemory.label')}
                  description={t('editor.capabilities.sharedMemory.description')}
                />
                <Switch
                  checked={form.capabilities.skillsWrite ?? false}
                  onCheckedChange={(checked) => setCapability('skillsWrite', checked)}
                  label={t('editor.capabilities.skillsWrite.label')}
                  description={t('editor.capabilities.skillsWrite.description')}
                />
                <Switch
                  checked={form.capabilities.createAgents ?? false}
                  onCheckedChange={(checked) => setCapability('createAgents', checked)}
                  label={t('editor.capabilities.createAgents.label')}
                  description={t('editor.capabilities.createAgents.description')}
                />
                <Switch
                  checked={form.capabilities.computerUse ?? false}
                  onCheckedChange={(checked) => setCapability('computerUse', checked)}
                  label={t('editor.capabilities.computerUse.label')}
                  description={t('editor.capabilities.computerUse.description')}
                />
                <Switch
                  checked={form.capabilities.screenCapture ?? false}
                  onCheckedChange={(checked) => setCapability('screenCapture', checked)}
                  label={t('editor.capabilities.screenCapture.label')}
                  description={t('editor.capabilities.screenCapture.description')}
                />
                <Switch
                  checked={form.capabilities.browserUse ?? false}
                  onCheckedChange={(checked) => setCapability('browserUse', checked)}
                  label={t('editor.capabilities.browserUse.label')}
                  description={t('editor.capabilities.browserUse.description')}
                />
                <Switch
                  checked={form.capabilities.dockerExecution ?? false}
                  onCheckedChange={(checked) => setCapability('dockerExecution', checked)}
                  label={t('editor.capabilities.dockerExecution.label')}
                  description={t('editor.capabilities.dockerExecution.description')}
                />
              </div>

              <div className="space-y-3 rounded-xl bg-surface p-4">
                <p className="text-sm font-medium text-foreground">
                  {t('editor.capabilities.composio.label')}
                </p>
                {composioLoading ? (
                  <p className="text-[11px] text-foreground-muted">{t('editor.loading')}</p>
                ) : connectedComposioApps.length === 0 ? (
                  <p className="text-[11px] text-foreground-subtle">
                    {t('editor.capabilities.composio.empty')}
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {connectedComposioApps.map((app) => (
                      <div
                        key={app.slug}
                        className="flex items-center gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-surface-hover"
                      >
                        <ComposioAppIcon name={app.name} logoUrl={app.logoUrl} />
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                          {app.name}
                        </span>
                        <Switch
                          id={`agent-composio-${app.slug}`}
                          checked={isComposioToolkitEnabled(app.slug)}
                          onCheckedChange={(checked) => toggleComposioToolkit(app.slug, checked)}
                          aria-label={t('editor.capabilities.composio.appAccessAria', {
                            name: app.name,
                          })}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

            </TabsContent>

            <TabsContent value="skills" className="space-y-4">
              <CapabilityList
                title={t('editor.capabilities.skills.title')}
                description={t('editor.capabilities.skills.description')}
                inherit={form.capabilities.skills === null}
                onInherit={(inherit) =>
                  setCapability('skills', inherit ? null : skills.map((skill) => skill.name))
                }
                items={skills.map((skill) => ({
                  value: skill.name,
                  label: skill.name,
                  hint: `${skill.source}${skill.enabled === false ? t('editor.capabilities.skills.disabledGlobally') : ''}`,
                }))}
                selected={form.capabilities.skills ?? []}
                onToggle={(name) =>
                  setCapability('skills', toggleList(form.capabilities.skills, name))
                }
                loading={skillsLoading}
                empty={t('editor.capabilities.skills.empty')}
              />
            </TabsContent>

            <TabsContent value="advanced" className="space-y-4">
              <CapabilityList
                title={t('editor.capabilities.tools.title')}
                description={t('editor.capabilities.tools.description')}
                inherit={form.capabilities.tools === null}
                onInherit={(inherit) =>
                  setCapability('tools', inherit ? null : TOOL_OPTIONS.map((tool) => tool.name))
                }
                items={TOOL_OPTIONS.map((tool) => ({
                  value: tool.name,
                  label: t(tool.labelKey as never),
                  hint: t(tool.groupKey as never),
                }))}
                selected={form.capabilities.tools ?? []}
                onToggle={(name) =>
                  setCapability('tools', toggleList(form.capabilities.tools, name))
                }
                loading={false}
                empty={t('editor.capabilities.tools.empty')}
              />

              <CapabilityList
                title={t('editor.capabilities.mcp.title')}
                description={t('editor.capabilities.mcp.description')}
                inherit={form.capabilities.mcpServers === null}
                onInherit={(inherit) =>
                  setCapability(
                    'mcpServers',
                    inherit ? null : mcpServers.map((server) => server.name),
                  )
                }
                items={mcpServers.map((server) => ({
                  value: server.name,
                  label: server.name,
                  hint: server.enabled === false ? t('editor.capabilities.mcp.disabled') : 'MCP',
                }))}
                selected={form.capabilities.mcpServers ?? []}
                onToggle={(name) =>
                  setCapability('mcpServers', toggleList(form.capabilities.mcpServers, name))
                }
                loading={mcpLoading}
                empty={t('editor.capabilities.mcp.empty')}
              />

              <div className="space-y-1.5 rounded-xl bg-surface p-4">
                <Label htmlFor="agent-docker-image">{t('editor.dockerImage')}</Label>
                <Input
                  id="agent-docker-image"
                  value={form.dockerImage}
                  maxLength={200}
                  placeholder={globalDockerImage}
                  disabled={!form.capabilities.dockerExecution}
                  onChange={(event) => set('dockerImage', event.target.value)}
                />
                <p className="text-[11px] text-foreground-subtle">
                  {t('editor.dockerImageNote', { image: globalDockerImage })}
                </p>
              </div>

              <AgentBoundaryRules
                agentId={editor?.mode === 'edit' ? editor.agentId : null}
              />
            </TabsContent>

            <TabsContent value="memory" className="space-y-4">
              <Switch
                checked={form.memoryEnabled}
                onCheckedChange={(checked) => set('memoryEnabled', checked)}
                label={t('editor.memory.label')}
                description={t('editor.memory.description')}
              />
              <AgentMemoryPanel
                agentId={editor?.mode === 'edit' ? editor.agentId : null}
                memoryEnabled={form.memoryEnabled}
              />
            </TabsContent>
          </PageContent>
        </div>

        <footer className="shrink-0 border-t border-border/70 bg-background/95">
          <PageContent className="flex flex-col gap-2 px-6 py-3">
            {error ? (
              <p
                role="alert"
                className="rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger"
              >
                {error}
              </p>
            ) : null}
            {form.permissionMode === 'autonomous' ? (
              <p
                role="status"
                className="rounded-lg bg-warning-soft px-3 py-2 text-[12px] leading-relaxed text-warning"
              >
                {tc(AUTONOMOUS_MODE_WARNING_KEY)}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={close} disabled={saving || submitting}>
                {t('common:actions.cancel')}
              </Button>
              <Button
                variant="primary"
                onClick={() => void submit()}
                disabled={saving || submitting}
              >
                {saving || submitting ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
                {t('editor.save')}
              </Button>
            </div>
          </PageContent>
        </footer>
      </Tabs>
    </div>
  );
}

function ComposioAppIcon({
  name,
  logoUrl,
}: {
  name: string;
  logoUrl?: string | null;
}) {
  const [failed, setFailed] = useState(false);
  if (logoUrl && /^https:\/\//i.test(logoUrl) && !failed) {
    return (
      <img
        src={logoUrl}
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className="size-9 shrink-0 rounded-lg bg-surface-hover object-contain p-1"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-hover text-[11px] font-semibold text-foreground-muted"
    >
      {name.slice(0, 2).toUpperCase()}
    </span>
  );
}

function CapabilityList({
  title,
  description,
  inherit,
  onInherit,
  items,
  selected,
  onToggle,
  loading,
  empty,
}: {
  title: string;
  description: string;
  inherit: boolean;
  onInherit: (inherit: boolean) => void;
  items: Array<{ value: string; label: string; hint?: string }>;
  selected: string[];
  onToggle: (value: string) => void;
  loading: boolean;
  empty: string;
}) {
  const { t } = useTranslation('agents');
  return (
    <div className="space-y-3 rounded-xl bg-surface p-4">
      <Switch
        checked={inherit}
        onCheckedChange={onInherit}
        label={title}
        description={description}
      />
      {inherit ? (
        <p className="text-[11px] text-foreground-subtle">{t('editor.inheritAll')}</p>
      ) : loading ? (
        <p className="text-[11px] text-foreground-muted">{t('editor.loading')}</p>
      ) : items.length === 0 ? (
        <p className="text-[11px] text-foreground-subtle">{empty}</p>
      ) : (
        <div className="grid gap-1.5 sm:grid-cols-2">
          {items.map((item) => (
            <label
              key={item.value}
              className={cn(
                'flex min-w-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12px]',
                selected.includes(item.value) ? ' bg-accent-soft/50' : 'bg-surface-hover',
              )}
            >
              <input
                type="checkbox"
                checked={selected.includes(item.value)}
                onChange={() => onToggle(item.value)}
                className="size-3.5 accent-accent"
              />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.hint ? (
                <span className="shrink-0 text-[10px] text-foreground-subtle">{item.hint}</span>
              ) : null}
            </label>
          ))}
        </div>
      )}
      {!inherit && items.length > 0 && selected.length === 0 ? (
        <p className="text-[11px] text-warning">
          {t('editor.noneSelected', { scope: title.toLowerCase() })}
        </p>
      ) : null}
    </div>
  );
}
