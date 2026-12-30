import { useTranslation } from 'react-i18next';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Bot,
  Brain,
  Clock,
  Code2,
  Compass,
  Cpu,
  FolderOpen,
  Globe,
  Info,
  LayoutDashboard,
  LayoutTemplate,
  LifeBuoy,
  Loader2,
  MessageSquare,
  Monitor,
  MonitorSmartphone,
  Package,
  Palette,
  PenLine,
  Plug,
  Puzzle,
  Save,
  ScrollText,
  Server,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  UserCog,
  UserRound,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';

import { AgentBoundaryRules } from './AgentBoundaryRules';
import { AgentMemoryPanel } from './AgentMemoryPanel';
import { AgentAvatar } from './AgentAvatar';
import { AgentAvatarPicker } from './AgentAvatarPicker';
import { AgentTemplateGallery } from './AgentTemplateGallery';
import { AgentWorkspacePicker } from './AgentWorkspacePicker';
import {
  AgentAmbientBackdrop,
  AgentEmptyState,
  AgentIconTile,
  AgentSection,
  AgentSkeleton,
  AgentSurface,
  AgentTab,
} from './AgentSurfaces';
import { inputFromAgent, localizedDepartment } from './agentUtils';
import { PageContent } from '@/components/layout/PageContent';
import {
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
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
import { formatNumber } from '@/lib/i18n/format';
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

type BooleanCapabilityKey =
  | 'webSearch'
  | 'fileAccess'
  | 'codeExecution'
  | 'shellExecution'
  | 'delegation'
  | 'automation'
  | 'sharedMemory'
  | 'skillsWrite'
  | 'createAgents'
  | 'computerUse'
  | 'screenCapture'
  | 'browserUse'
  | 'dockerExecution';

const BASIC_CAPABILITIES: Array<{ key: BooleanCapabilityKey; icon: LucideIcon }> = [
  { key: 'webSearch', icon: Globe },
  { key: 'fileAccess', icon: FolderOpen },
  { key: 'codeExecution', icon: Code2 },
  { key: 'shellExecution', icon: Terminal },
  { key: 'delegation', icon: Users },
  { key: 'automation', icon: Clock },
  { key: 'sharedMemory', icon: BookOpen },
  { key: 'skillsWrite', icon: PenLine },
  { key: 'createAgents', icon: UserCog },
  { key: 'computerUse', icon: MonitorSmartphone },
  { key: 'screenCapture', icon: Monitor },
  { key: 'browserUse', icon: Compass },
  { key: 'dockerExecution', icon: Package },
];

const PERMISSION_LABEL_KEYS: Record<PermissionMode, string> = {
  read_only: 'editor.permissions.readOnly',
  review: 'editor.permissions.review',
  edit: 'editor.permissions.edit',
  autonomous: 'editor.permissions.autonomous',
};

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

  // MCP status is cached (no process spawn): reload it every time the advanced
  // tab opens so servers added/edited in Settings appear immediately.
  useEffect(() => {
    if (!editor || tab !== 'advanced') return;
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
  }, [editor, tab]);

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
  const startersPreview = useMemo(
    () =>
      form.starters
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 3),
    [form.starters],
  );
  const enabledActionCount = useMemo(
    () => BASIC_CAPABILITIES.filter(({ key }) => Boolean(form.capabilities[key])).length,
    [form.capabilities],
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
    <div className="relative flex h-full min-h-0 flex-col overflow-hidden">
      <AgentAmbientBackdrop />
      <Tabs value={tab} onValueChange={setTab} className="relative z-10 flex min-h-0 flex-1 flex-col">
        <header className="shrink-0">
          <PageContent className="px-6 pb-2 pt-4">
            <div className="flex flex-wrap items-center gap-3 sm:gap-4">
              <Button
                size="sm"
                variant="ghost"
                onClick={close}
                disabled={saving || submitting}
                aria-label={t('editor.back')}
                className="h-8 shrink-0 rounded-xl px-2.5 text-foreground-muted"
              >
                <ArrowLeft className="size-4 sm:mr-1.5" aria-hidden="true" />
                <span className="hidden sm:inline">{t('editor.back')}</span>
              </Button>
              <div className="relative shrink-0">
                <span
                  aria-hidden="true"
                  className="agent-halo pointer-events-none absolute -inset-2.5 rounded-full bg-accent/25 blur-lg"
                />
                <AgentAvatar avatar={form.avatar} size="lg" className="relative" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-accent">
                  <Sparkles aria-hidden="true" className="size-3" />
                  {editor?.mode === 'edit' ? t('editor.titleEdit') : t('editor.titleCreate')}
                </p>
                <h1 className="mt-0.5 truncate text-2xl font-semibold tracking-tight text-foreground">
                  {pageTitle}
                </h1>
                <p className="mt-0.5 truncate text-[13px] text-foreground-muted">{pageSubtitle}</p>
              </div>
              <div className="hidden shrink-0 flex-col items-end gap-1.5 md:flex">
                <span className="agent-frame flex max-w-[17rem] items-center gap-1.5 rounded-full bg-surface-raised/70 px-2.5 py-1 text-[11px] font-medium text-foreground-muted">
                  <Cpu aria-hidden="true" className="size-3.5 shrink-0 text-accent" />
                  <span className="truncate">{model?.name || form.modelId || '—'}</span>
                </span>
                <span className="agent-frame flex max-w-[17rem] min-w-0 items-center gap-1.5 rounded-full bg-surface-raised/70 px-2.5 py-1 text-[11px] font-medium text-foreground-muted">
                  <ShieldCheck aria-hidden="true" className="size-3.5 shrink-0 text-accent" />
                  <span className="min-w-0 truncate">
                    {t(PERMISSION_LABEL_KEYS[form.permissionMode] as never)}
                  </span>
                </span>
              </div>
            </div>
          </PageContent>
          <PageContent className="px-6 pb-3">
            <TabsList
              aria-label={t('editor.tabsLabel')}
              className="agent-frame h-auto w-full justify-start gap-1 overflow-x-auto rounded-2xl bg-surface-raised/70 p-1 backdrop-blur-sm scrollbar-none"
            >
              <AgentTab value="overview" icon={LayoutDashboard}>
                {t('editor.tabs.overview')}
              </AgentTab>
              <AgentTab value="instructions" icon={ScrollText}>
                {t('editor.tabs.instructions')}
              </AgentTab>
              <AgentTab value="skills" icon={Puzzle}>
                {t('editor.tabs.skills')}
              </AgentTab>
              <AgentTab value="memory" icon={Brain}>
                {t('editor.tabs.memory')}
              </AgentTab>
              <AgentTab value="access" icon={ShieldCheck}>
                {t('editor.tabs.access')}
              </AgentTab>
              <AgentTab value="settings" icon={SlidersHorizontal}>
                {t('editor.tabs.settings')}
              </AgentTab>
              <AgentTab value="advanced" icon={Wrench}>
                {t('editor.tabs.advanced')}
              </AgentTab>
            </TabsList>
          </PageContent>
        </header>

        <div
          ref={bodyRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        >
          <PageContent className="px-6 py-5">
            <TabsContent value="overview" className="space-y-4">
              {editor?.mode === 'create' ? (
                <AgentSection
                  title={t('editor.templates.title')}
                  description={t('templatesDialog.description')}
                  icon={LayoutTemplate}
                  accent
                >
                  <AgentTemplateGallery onPick={applyTemplate} selectedId={appliedTemplateId} />
                  <p className="mt-3 flex items-start gap-2 text-[11px] leading-relaxed text-foreground-subtle">
                    <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-accent" />
                    <span>{t('editor.templates.note')}</span>
                  </p>
                </AgentSection>
              ) : null}

              <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,21rem)_minmax(0,1fr)]">
                <AgentSection
                  title={t('editor.avatar.title')}
                  description={t('editor.avatar.hint')}
                  icon={Palette}
                  delay={40}
                >
                  <AgentAvatarPicker
                    value={form.avatar}
                    onChange={(avatar) => set('avatar', avatar)}
                  />
                </AgentSection>

                <AgentSection
                  title={t('editor.sections.identity')}
                  icon={UserRound}
                  delay={80}
                >
                  <div className="space-y-4">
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
                        <Select
                          value={creatingDepartment ? CREATE_DEPARTMENT_VALUE : form.department}
                          onValueChange={(value) => {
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
                          <SelectTrigger id="agent-department">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {departmentOptions.map((department) => (
                              <SelectItem key={department} value={department}>
                                {department}
                              </SelectItem>
                            ))}
                            <SelectItem value={CREATE_DEPARTMENT_VALUE}>
                              {t('editor.departmentCreate')}
                            </SelectItem>
                          </SelectContent>
                        </Select>
                        {creatingDepartment ? (
                          <div className="agent-reveal space-y-1.5 pt-1">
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

                    <div className="agent-frame flex items-start gap-2.5 rounded-xl bg-surface/60 px-3 py-2.5 text-[12px] leading-relaxed text-foreground-muted">
                      <AgentIconTile icon={Bot} size="sm" />
                      <p className="pt-0.5">{t('editor.identityNote')}</p>
                    </div>
                  </div>
                </AgentSection>
              </div>
            </TabsContent>

            <TabsContent value="settings" className="space-y-4">
              <AgentSection title={t('editor.sections.model')} icon={Cpu}>
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="agent-provider">{t('editor.provider')}</Label>
                      <Select
                        value={form.providerId}
                        onValueChange={(value) => {
                          const next = providers.find((entry) => entry.id === value);
                          const nextModel = next?.models.find(
                            (entry) => entry.id === next.defaultModelId,
                          );
                          setForm((current) => ({
                            ...current,
                            providerId: value,
                            modelId: next?.defaultModelId ?? '',
                            reasoning: reasoningForModel(nextModel, current.reasoning),
                          }));
                        }}
                      >
                        <SelectTrigger id="agent-provider">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {providers.map((entry) => (
                            <SelectItem key={entry.id} value={entry.id}>
                              {entry.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="agent-model">{t('editor.model')}</Label>
                      <Select
                        value={form.modelId}
                        onValueChange={(value) => {
                          const nextModel = provider?.models.find((entry) => entry.id === value);
                          setForm((current) => ({
                            ...current,
                            modelId: value,
                            reasoning: reasoningForModel(nextModel, current.reasoning),
                          }));
                        }}
                      >
                        <SelectTrigger id="agent-model">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {provider &&
                          form.modelId &&
                          !provider.models.some((entry) => entry.id === form.modelId) ? (
                            <SelectItem value={form.modelId}>
                              {t('editor.modelUnavailable', { model: form.modelId })}
                            </SelectItem>
                          ) : null}
                          {(provider?.models ?? []).map((entry) => (
                            <SelectItem key={entry.id} value={entry.id}>
                              {entry.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="border-t border-border/60 pt-4">
                    <ThinkingSelector
                      model={model}
                      value={form.reasoning}
                      onChange={(reasoning) => set('reasoning', reasoning)}
                    />
                  </div>
                </div>
              </AgentSection>

              <AgentSection
                title={t('editor.fallback.title')}
                description={t('editor.fallback.description')}
                icon={LifeBuoy}
                tone="neutral"
                delay={60}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="agent-fallback-provider">{t('editor.fallback.provider')}</Label>
                    <Select
                      value={form.fallbackProviderId}
                      onValueChange={(value) => {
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
                      <SelectTrigger id="agent-fallback-provider">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="">{t('editor.fallback.none')}</SelectItem>
                        {providers.map((entry) => (
                          <SelectItem key={entry.id} value={entry.id}>
                            {entry.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="agent-fallback-model">{t('editor.fallback.model')}</Label>
                    <Select
                      value={form.fallbackModelId}
                      onValueChange={(value) => set('fallbackModelId', value)}
                      disabled={!form.fallbackProviderId}
                    >
                      <SelectTrigger id="agent-fallback-model">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {!form.fallbackProviderId ? (
                          <SelectItem value="">—</SelectItem>
                        ) : null}
                        {(backupProvider?.models ?? []).map((entry) => (
                          <SelectItem key={entry.id} value={entry.id}>
                            {entry.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </AgentSection>

              <div className="agent-frame flex items-start gap-2.5 rounded-xl bg-surface/60 px-3 py-2.5 text-[11px] leading-relaxed text-foreground-subtle">
                <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-accent" />
                <p>{t('editor.modelNote')}</p>
              </div>

              <AgentSection
                title={t('editor.workspace.title')}
                description={t('editor.workspace.description')}
                icon={FolderOpen}
                delay={120}
              >
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="agent-workspace">{t('editor.workspace.folder')}</Label>
                      <Select
                        value={form.workspaceId}
                        onValueChange={(value) => set('workspaceId', value)}
                        disabled={workspacesLoading}
                      >
                        <SelectTrigger id="agent-workspace">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="">{t('editor.workspace.internal')}</SelectItem>
                          {workspaces.map((workspace) => (
                            <SelectItem key={workspace.id} value={workspace.id}>
                              {workspace.trusted
                                ? workspace.name
                                : t('editor.workspace.untrusted', { name: workspace.name })}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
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
                      <Select
                        value={form.permissionMode}
                        onValueChange={(value) => set('permissionMode', value as PermissionMode)}
                      >
                        <SelectTrigger id="agent-permission">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="read_only">{t('editor.permissions.readOnly')}</SelectItem>
                          <SelectItem value="review">{t('editor.permissions.review')}</SelectItem>
                          <SelectItem value="edit">{t('editor.permissions.edit')}</SelectItem>
                          <SelectItem value="autonomous">
                            {t('editor.permissions.autonomous')}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-1.5 border-t border-border/60 pt-4">
                    <Label htmlFor="agent-computer-environment">
                      {t('editor.environmentLabel')}
                    </Label>
                    <Select
                      value={form.computerEnvironment}
                      onValueChange={(value) =>
                        set('computerEnvironment', value as ComputerEnvironment)
                      }
                    >
                      <SelectTrigger id="agent-computer-environment">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">{t('editor.environment.auto')}</SelectItem>
                        <SelectItem value="private_desktop">
                          {t('editor.environment.privateDesktop')}
                        </SelectItem>
                        <SelectItem value="this_computer">
                          {t('editor.environment.thisComputer')}
                        </SelectItem>
                        <SelectItem value="browser">{t('editor.environment.browser')}</SelectItem>
                        <SelectItem value="off">{t('editor.environment.off')}</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-[11px] text-foreground-subtle">
                      {t('editor.environmentNote')}
                    </p>
                  </div>
                  {form.workspaceId &&
                  workspaces.find((workspace) => workspace.id === form.workspaceId)?.trusted ===
                    false ? (
                    <p className="flex items-start gap-2 rounded-xl bg-warning-soft px-3 py-2 text-[11px] text-warning">
                      <AlertCircle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                      <span>{t('editor.trustFolderWarning')}</span>
                    </p>
                  ) : null}
                  {!form.workspaceId ? (
                    <p className="text-[11px] text-foreground-subtle">
                      {t('editor.internalFolderNote')}
                    </p>
                  ) : null}
                </div>
              </AgentSection>
            </TabsContent>

            <TabsContent value="instructions" className="space-y-4">
              <AgentSection
                title={t('editor.instructions')}
                icon={ScrollText}
                action={
                  <span className="agent-frame rounded-full bg-surface/70 px-2.5 py-0.5 text-[11px] tabular-nums text-foreground-muted">
                    {formatNumber(form.instructions.length)}
                  </span>
                }
              >
                <div className="space-y-2">
                  <Label htmlFor="agent-instructions" className="sr-only">
                    {t('editor.instructions')}
                  </Label>
                  <Textarea
                    id="agent-instructions"
                    value={form.instructions}
                    rows={9}
                    maxLength={32 * 1024}
                    className="min-h-56 resize-y bg-background/50 font-mono text-[12.5px] leading-relaxed"
                    placeholder={t('editor.instructionsPlaceholder')}
                    onChange={(event) => set('instructions', event.target.value)}
                  />
                  <p className="flex items-start gap-2 text-[11px] leading-relaxed text-foreground-subtle">
                    <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-accent" />
                    <span>{t('editor.instructionsNote')}</span>
                  </p>
                </div>
              </AgentSection>

              <AgentSection
                title={t('editor.starters')}
                icon={MessageSquare}
                delay={60}
                action={
                  <span className="agent-frame rounded-full bg-surface/70 px-2.5 py-0.5 text-[11px] tabular-nums text-foreground-muted">
                    {startersPreview.length} / 3
                  </span>
                }
              >
                <div className="space-y-3">
                  <Label htmlFor="agent-starters" className="sr-only">
                    {t('editor.starters')}
                  </Label>
                  <Textarea
                    id="agent-starters"
                    value={form.starters}
                    rows={3}
                    className="min-h-20 resize-y bg-background/50"
                    placeholder={t('editor.startersPlaceholder')}
                    onChange={(event) => set('starters', event.target.value)}
                  />
                  {startersPreview.length > 0 ? (
                    <div className="border-t border-border/60 pt-3">
                      <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-foreground-subtle">
                        <Sparkles aria-hidden="true" className="size-3 text-accent" />
                        {t('editor.startersPreview')}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {startersPreview.map((starter, index) => (
                          <span
                            key={`${starter}-${index}`}
                            className="agent-frame agent-lift flex max-w-full items-center gap-1.5 rounded-xl bg-surface/70 px-3 py-1.5 text-[12px] text-foreground-muted"
                          >
                            <Sparkles
                              aria-hidden="true"
                              className="size-3 shrink-0 text-accent"
                            />
                            <span className="truncate">{starter}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              </AgentSection>
            </TabsContent>

            <TabsContent value="access" className="space-y-4">
              <AgentSection
                title={t('editor.basicActions')}
                icon={ShieldCheck}
                action={
                  <span className="agent-frame rounded-full bg-accent-soft/60 px-2.5 py-1 text-[11px] font-medium tabular-nums text-accent">
                    {t('editor.enabledCount', {
                      enabled: enabledActionCount,
                      total: BASIC_CAPABILITIES.length,
                    })}
                  </span>
                }
              >
                <div className="grid gap-2 lg:grid-cols-2">
                  {BASIC_CAPABILITIES.map(({ key, icon }, index) => {
                    const checked = Boolean(form.capabilities[key]);
                    return (
                      <div
                        key={key}
                        style={{ animationDelay: `${Math.min(index * 24, 240)}ms` }}
                        className={cn(
                          'agent-frame agent-lift agent-reveal flex items-start gap-3 rounded-xl p-3',
                          checked ? 'bg-surface/75' : 'bg-surface/45',
                        )}
                      >
                        <AgentIconTile icon={icon} tone={checked ? 'accent' : 'neutral'} />
                        <Switch
                          checked={checked}
                          onCheckedChange={(next) => setCapability(key, next)}
                          label={t(`editor.capabilities.${key}.label` as never)}
                          description={t(`editor.capabilities.${key}.description` as never)}
                          align="start"
                          className="min-w-0 flex-1 justify-between gap-3"
                        />
                      </div>
                    );
                  })}
                </div>
              </AgentSection>

              <AgentSection
                title={t('editor.capabilities.composio.label')}
                icon={Plug}
                delay={80}
              >
                {composioLoading ? (
                  <div className="space-y-2">
                    <p className="text-[11px] text-foreground-muted">{t('editor.loading')}</p>
                    <AgentSkeleton rows={2} />
                  </div>
                ) : connectedComposioApps.length === 0 ? (
                  <AgentEmptyState icon={Plug}>
                    {t('editor.capabilities.composio.empty')}
                  </AgentEmptyState>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {connectedComposioApps.map((app) => {
                      const enabled = isComposioToolkitEnabled(app.slug);
                      return (
                        <div
                          key={app.slug}
                          className={cn(
                            'agent-frame agent-lift flex items-center gap-3 rounded-xl p-2.5',
                            enabled ? 'bg-surface/75' : 'bg-surface/45',
                          )}
                        >
                          <ComposioAppIcon name={app.name} logoUrl={app.logoUrl} />
                          <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                            {app.name}
                          </span>
                          <Switch
                            id={`agent-composio-${app.slug}`}
                            checked={enabled}
                            onCheckedChange={(checked) => toggleComposioToolkit(app.slug, checked)}
                            aria-label={t('editor.capabilities.composio.appAccessAria', {
                              name: app.name,
                            })}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </AgentSection>
            </TabsContent>

            <TabsContent value="skills" className="space-y-4">
              <CapabilityList
                icon={Puzzle}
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
                icon={Wrench}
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
                icon={Server}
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
                  hint: !server.enabled
                    ? t('editor.capabilities.mcp.disabled')
                    : [
                        t(`editor.capabilities.mcp.${server.status}`),
                        server.toolsCount > 0
                          ? t('editor.capabilities.mcp.tools', { count: server.toolsCount })
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · '),
                }))}
                selected={form.capabilities.mcpServers ?? []}
                onToggle={(name) =>
                  setCapability('mcpServers', toggleList(form.capabilities.mcpServers, name))
                }
                loading={mcpLoading}
                empty={t('editor.capabilities.mcp.empty')}
                delay={40}
              />

              <AgentSection
                title={t('editor.sections.docker')}
                icon={Package}
                delay={80}
              >
                <div className="space-y-1.5">
                  <Label htmlFor="agent-docker-image">{t('editor.dockerImage')}</Label>
                  <Input
                    id="agent-docker-image"
                    value={form.dockerImage}
                    maxLength={200}
                    placeholder={globalDockerImage}
                    disabled={!form.capabilities.dockerExecution}
                    onChange={(event) => set('dockerImage', event.target.value)}
                  />
                  <p className="flex items-start gap-2 text-[11px] text-foreground-subtle">
                    <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-accent" />
                    <span>{t('editor.dockerImageNote', { image: globalDockerImage })}</span>
                  </p>
                </div>
              </AgentSection>

              <AgentBoundaryRules
                agentId={editor?.mode === 'edit' ? editor.agentId : null}
              />
            </TabsContent>

            <TabsContent value="memory" className="space-y-4">
              <AgentSurface accent={form.memoryEnabled}>
                <div className="flex items-start gap-3 px-4 py-4 sm:px-5">
                  <AgentIconTile
                    icon={Brain}
                    tone={form.memoryEnabled ? 'accent' : 'neutral'}
                    size="lg"
                  />
                  <Switch
                    checked={form.memoryEnabled}
                    onCheckedChange={(checked) => set('memoryEnabled', checked)}
                    label={t('editor.memory.label')}
                    description={t('editor.memory.description')}
                    align="start"
                    className="min-w-0 flex-1 gap-3"
                  />
                </div>
                <div className="border-t border-border/60 px-4 pb-4 pt-4 sm:px-5">
                  <AgentMemoryPanel
                    agentId={editor?.mode === 'edit' ? editor.agentId : null}
                    memoryEnabled={form.memoryEnabled}
                  />
                </div>
              </AgentSurface>
            </TabsContent>
          </PageContent>
        </div>

        <footer className="relative z-10 shrink-0 border-t border-border/70 bg-background/90 backdrop-blur-sm">
          <PageContent className="flex flex-col gap-2 px-6 py-3">
            {error ? (
              <p
                role="alert"
                className="agent-frame-strong flex items-start gap-2 rounded-xl bg-danger-soft px-3 py-2 text-[12px] text-danger"
              >
                <AlertCircle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                <span>{error}</span>
              </p>
            ) : null}
            {form.permissionMode === 'autonomous' ? (
              <p
                role="status"
                className="agent-frame flex items-start gap-2 rounded-xl bg-warning-soft px-3 py-2 text-[12px] leading-relaxed text-warning"
              >
                <ShieldAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                <span>{tc(AUTONOMOUS_MODE_WARNING_KEY)}</span>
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
                {saving || submitting ? (
                  <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="mr-1.5 size-4" aria-hidden="true" />
                )}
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
        className="agent-frame size-10 shrink-0 rounded-xl bg-surface-hover object-contain p-1"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="agent-frame flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-hover text-[11px] font-semibold text-foreground-muted"
    >
      {name.slice(0, 2).toUpperCase()}
    </span>
  );
}

function CapabilityList({
  icon,
  title,
  description,
  inherit,
  onInherit,
  items,
  selected,
  onToggle,
  loading,
  empty,
  delay = 0,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  inherit: boolean;
  onInherit: (inherit: boolean) => void;
  items: Array<{ value: string; label: string; hint?: string }>;
  selected: string[];
  onToggle: (value: string) => void;
  loading: boolean;
  empty: string;
  delay?: number;
}) {
  const { t } = useTranslation('agents');
  return (
    <AgentSurface delay={delay}>
      <div className="flex items-start gap-3 px-4 pb-3.5 pt-4 sm:px-5">
        <AgentIconTile icon={icon} tone={inherit ? 'neutral' : 'accent'} />
        <Switch
          checked={inherit}
          onCheckedChange={onInherit}
          label={title}
          description={description}
          align="start"
          className="min-w-0 flex-1 gap-3"
        />
      </div>
      <div className="border-t border-border/60 px-4 pb-4 pt-4 sm:px-5">
        {inherit ? (
          <p className="agent-frame flex items-center gap-2 rounded-xl bg-surface/60 px-3 py-2 text-[11px] leading-relaxed text-foreground-subtle">
            <Sparkles aria-hidden="true" className="size-3.5 shrink-0 text-accent" />
            <span>{t('editor.inheritAll')}</span>
          </p>
        ) : loading ? (
          <div className="space-y-2">
            <p className="text-[11px] text-foreground-muted">{t('editor.loading')}</p>
            <AgentSkeleton rows={3} />
          </div>
        ) : items.length === 0 ? (
          <AgentEmptyState>{empty}</AgentEmptyState>
        ) : (
          <div className="grid gap-1.5 sm:grid-cols-2 2xl:grid-cols-3">
            {items.map((item) => {
              const active = selected.includes(item.value);
              return (
                <label
                  key={item.value}
                  className={cn(
                    'agent-frame agent-lift flex min-w-0 cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-[12px] transition-colors',
                    active
                      ? 'bg-accent-soft/50 text-foreground'
                      : 'bg-surface/60 text-foreground-muted hover:bg-surface-hover/70',
                  )}
                >
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() => onToggle(item.value)}
                    className="size-3.5 shrink-0 accent-accent"
                  />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.hint ? (
                    <span className="shrink-0 text-[10px] text-foreground-subtle">{item.hint}</span>
                  ) : null}
                </label>
              );
            })}
          </div>
        )}
        {!inherit && items.length > 0 && selected.length === 0 ? (
          <p className="mt-3 flex items-center gap-1.5 text-[11px] text-warning">
            <AlertCircle aria-hidden="true" className="size-3.5 shrink-0" />
            <span>{t('editor.noneSelected', { scope: title.toLowerCase() })}</span>
          </p>
        ) : null}
      </div>
    </AgentSurface>
  );
}
