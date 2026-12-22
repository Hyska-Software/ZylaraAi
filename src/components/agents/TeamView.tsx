import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  BarChart3,
  Pin,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';

import { AgentAvatar } from './AgentAvatar';
import { AgentIconTile } from './AgentSurfaces';
import { AgentBuilderDialog } from './AgentBuilderDialog';
import { AgentDialogBody } from './AgentDialogBody';
import { AgentTemplatesDialog } from './AgentTemplatesDialog';
import { formatUsageCost, formatUsageTokens, modelLabel, relativeTime } from './agentUtils';
import { PageContent } from '@/components/layout/PageContent';
import {
  AGENT_TEMPLATES,
  localizedAgentTemplate,
  templateCapabilities,
  type AgentTemplate,
} from '@/lib/agentTemplates';
import { api } from '@/lib/api';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  IconButton,
  Spinner,
} from '@/components/ui';
import {
  selectActiveAgents,
  selectArchivedAgents,
  useAgentStore,
  useAppStore,
  useChatStore,
  useUiStore,
} from '@/lib/store';
import type { Agent, AgentUsage } from '@/lib/types';
import { cn } from '@/lib/utils';

const TEAM_CAPABILITIES = [
  { key: 'webSearch', labelKey: 'panelData.capabilities.web' },
  { key: 'fileAccess', labelKey: 'panelData.capabilities.files' },
  { key: 'codeExecution', labelKey: 'panelData.capabilities.code' },
  { key: 'shellExecution', labelKey: 'panelData.capabilities.terminal' },
  { key: 'delegation', labelKey: 'panelData.capabilities.delegation' },
  { key: 'automation', labelKey: 'panelData.capabilities.automation' },
  { key: 'sharedMemory', labelKey: 'panelData.capabilities.sharedMemory' },
  { key: 'skillsWrite', labelKey: 'panelData.capabilities.skillsWrite' },
  { key: 'createAgents', labelKey: 'panelData.capabilities.createAgents' },
  { key: 'computerUse', labelKey: 'panelData.capabilities.computer' },
  { key: 'screenCapture', labelKey: 'panelData.capabilities.screenCapture' },
  { key: 'browserUse', labelKey: 'panelData.capabilities.browser' },
  { key: 'dockerExecution', labelKey: 'panelData.capabilities.docker' },
] as const;

function AgentCard({
  agent,
  usage,
  onOpen,
  onTalk,
  onEdit,
  onArchive,
  delay,
}: {
  agent: Agent;
  usage?: AgentUsage;
  onOpen: () => void;
  onTalk: () => void;
  onEdit: () => void;
  onArchive: () => void;
  delay: number;
}) {
  const { t } = useTranslation('agents');
  const providers = useAppStore((state) => state.providers);
  const detailsId = `team-agent-${agent.id}-details`;
  const pinLabelId = `team-agent-${agent.id}-pinned`;
  const capabilities = TEAM_CAPABILITIES.filter(({ key }) => agent.capabilities[key]);
  return (
    <article
      style={{ animationDelay: `${Math.min(delay, 210)}ms` }}
      className={cn(
        'ui-card agent-reveal agent-lift group relative flex min-w-0 flex-col overflow-hidden rounded-2xl p-3.5 transition-colors hover:bg-surface-hover/80 focus-within:bg-surface-hover/60',
        agent.pinned ? 'bg-accent-soft/30' : 'bg-surface',
      )}
    >
      {agent.pinned ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-3 left-0 w-0.5 rounded-full bg-accent"
        />
      ) : null}
      <button
        type="button"
        onClick={onOpen}
        aria-label={t('team.openAgentAria', { name: agent.name })}
        aria-describedby={agent.pinned ? `${detailsId} ${pinLabelId}` : detailsId}
        className="flex min-w-0 items-start gap-3 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
      >
        <AgentAvatar avatar={agent.avatar} />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-start justify-between gap-2">
            <span className="block min-w-0 flex-1 truncate text-[13px] font-semibold leading-5 text-foreground transition-colors group-hover:text-accent">
              {agent.name}
            </span>
            {agent.pinned ? (
              <span id={pinLabelId}>
                <Badge tone="accent" size="md">
                  <Pin aria-hidden="true" className="size-3" />
                  {t('sidebar.pinned')}
                </Badge>
              </span>
            ) : null}
          </span>
          <span id={detailsId} className="mt-0.5 block min-w-0">
            <span className="block truncate text-[12px] leading-4 text-foreground-muted">
              {agent.role}
            </span>
            <span className="mt-1 block line-clamp-2 text-[12px] leading-relaxed text-foreground-muted">
              {agent.description || t('team.noDescription')}
            </span>
            {capabilities.length > 0 ? (
              <span className="mt-2 flex flex-wrap gap-1.5">
                {capabilities.map((capability) => (
                  <Badge key={capability.key} tone="neutral">
                    {t(capability.labelKey as never)}
                  </Badge>
                ))}
              </span>
            ) : null}
          </span>
        </span>
      </button>
      <div className="mt-2.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] leading-4 text-foreground-subtle">
        <span className="min-w-0 max-w-full truncate">
          {modelLabel(providers, agent.providerId, agent.modelId)}
        </span>
        <span className="min-w-0 max-w-full truncate">
          · {t('team.threads', { count: agent.threadCount })}
          {agent.lastActiveAt
            ? ` · ${relativeTime(agent.lastActiveAt)}`
            : ` · ${t('team.noActivity')}`}
        </span>
      </div>
      {usage && usage.turns > 0 ? (
        <p className="mt-1 truncate text-[11px] leading-4 tabular-nums text-foreground-muted">
          {t('home.tokensCost', {
            tokens: formatUsageTokens(usage.totalTokens),
            cost: formatUsageCost(usage.cost),
          })}
        </p>
      ) : null}
      <div className="mt-auto flex items-center gap-1.5 pt-3">
        <Button size="sm" variant="secondary" onClick={onTalk}>
          {t('team.talk')}
        </Button>
        <Button size="sm" variant="ghost" onClick={onEdit}>
          {t('common:actions.edit')}
        </Button>
        <IconButton
          size="sm"
          label={t('team.archiveAria', { name: agent.name })}
          title={t('team.archive')}
          className="ml-auto"
          onClick={onArchive}
        >
          <Archive aria-hidden="true" className="size-4" strokeWidth={1.75} />
        </IconButton>
      </div>
    </article>
  );
}

function TeamSkeletonGrid() {
  return (
    <div aria-hidden="true" className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }, (_, index) => (
        <div
          key={index}
          className="ui-card flex min-w-0 flex-col gap-3 rounded-2xl bg-surface p-3.5"
        >
          <div className="flex items-center gap-3">
            <span className="agent-skeleton block size-9 shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <span className="agent-skeleton block h-3.5 w-1/2 rounded-md" />
              <span className="agent-skeleton block h-3 w-4/5 rounded-md" />
            </div>
          </div>
          <span className="agent-skeleton block h-3 w-full rounded-md" />
          <div className="flex items-center gap-2">
            <span className="agent-skeleton block h-8 w-20 rounded-lg" />
            <span className="agent-skeleton block h-8 w-14 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function TeamView() {
  const { t } = useTranslation('agents');
  const [builderOpen, setBuilderOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Agent | null>(null);
  const [usageById, setUsageById] = useState<Record<string, AgentUsage>>({});
  const agents = useAgentStore(useShallow(selectActiveAgents));
  const archived = useAgentStore(useShallow(selectArchivedAgents));
  const agentStatus = useAgentStore((state) => state.status);
  const agentError = useAgentStore((state) => state.error);
  const createAgent = useAgentStore((state) => state.create);
  const archive = useAgentStore((state) => state.archive);
  const restore = useAgentStore((state) => state.restore);
  const remove = useAgentStore((state) => state.remove);
  const refresh = useAgentStore((state) => state.refresh);
  const openEditor = useUiStore((state) => state.openAgentEditor);
  const setActiveAgentId = useUiStore((state) => state.setActiveAgentId);
  const setAgentView = useUiStore((state) => state.setAgentView);
  const startNewConversation = useChatStore((state) => state.startNewConversation);
  const clearActiveConversation = useChatStore((state) => state.clearActiveConversation);
  const conversations = useChatStore((state) => state.conversations);

  const agentIds = agents.map((agent) => agent.id).join('|');
  useEffect(() => {
    if (!agentIds) {
      setUsageById({});
      return;
    }
    let disposed = false;
    void api
      .listAgentUsage()
      .then((rows) => {
        if (disposed) return;
        setUsageById(
          Object.fromEntries(rows.map((usage) => [usage.agentId, usage] as const)),
        );
      })
      .catch(() => {
        if (!disposed) setUsageById({});
      });
    return () => {
      disposed = true;
    };
  }, [agentIds]);

  const openAgent = (agent: Agent) => {
    setActiveAgentId(agent.id);
    clearActiveConversation();
  };

  const talk = async (agent: Agent) => {
    setActiveAgentId(agent.id);
    await startNewConversation('agent', { agentId: agent.id });
  };

  const createFromTemplate = async (template: AgentTemplate) => {
    const providers = useAppStore.getState().providers;
    const selection = useAppStore.getState().selection;
    const provider = providers.find((entry) => entry.id === selection.providerId) ?? providers[0];
    if (!provider) {
      toast.error(t('team.noProvider'));
      return;
    }
    const localized = localizedAgentTemplate(template);
    try {
      const agent = await createAgent({
        name: localized.name,
        role: localized.role,
        description: localized.description,
        avatar: template.avatar,
        department: localized.department,
        providerId: provider.id,
        modelId: provider.defaultModelId,
        reasoning: null,
        instructions: localized.instructions,
        starters: localized.starters,
        capabilities: templateCapabilities(template),
        memoryEnabled: template.memoryEnabled ?? false,
        workspaceId: null,
        permissionMode: template.permissionMode ?? 'autonomous',
        template: localized.template ?? null,
      });
      await useChatStore.getState().refreshConversations();
      setActiveAgentId(agent.id);
      clearActiveConversation();
      setTemplatesOpen(false);
      toast.success(t('team.createdFromTemplate'), { description: agent.name });
    } catch (error) {
      toast.error(t('team.createError'), { description: String(error) });
    }
  };

  const archiveAgent = async (agent: Agent) => {
    try {
      await archive(agent.id);
      toast.success(t('team.archived'), {
        description: agent.name,
        action: {
          label: t('team.undo'),
          onClick: () => void restore(agent.id),
        },
      });
    } catch (error) {
      toast.error(t('team.archiveError'), { description: String(error) });
    }
  };

  const restoreAgent = async (agent: Agent) => {
    try {
      await restore(agent.id);
      toast.success(t('team.restored'), { description: agent.name });
    } catch (error) {
      toast.error(t('team.restoreError'), { description: String(error) });
    }
  };

  const importAgent = async () => {
    try {
      const imported = await api.importAgent();
      if (!imported) return;
      await refresh();
      await useChatStore.getState().refreshConversations();
      setActiveAgentId(imported.id);
      clearActiveConversation();
      toast.success(t('team.imported'), { description: imported.name });
    } catch (error) {
      toast.error(t('team.importError'), { description: String(error) });
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await remove(deleteTarget.id);
      await useChatStore.getState().refreshConversations();
      toast.success(t('team.deleted'), { description: deleteTarget.name });
      setDeleteTarget(null);
    } catch (error) {
      toast.error(t('team.deleteError'), { description: String(error) });
    }
  };

  const deleteThreads = deleteTarget
    ? conversations.filter(
        (conversation) =>
          conversation.agentId === deleteTarget.id &&
          !conversation.channelId &&
          !conversation.isMain,
      ).length
    : 0;
  // Active agents keep the guard so their history is archived first; an
  // archived agent is already inactive, so permanent deletion removes every
  // conversation with it (the backend does the same).
  const deleteBlocked =
    deleteTarget !== null && deleteTarget.archivedAt === null && deleteThreads > 0;

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-background">
      <div className="min-h-0 flex-1 overflow-y-auto">
        {agents.length === 0 ? (
          <PageContent className="flex min-h-[70vh] items-center justify-center px-6 py-10">
            {agentStatus === 'idle' || agentStatus === 'loading' ? (
              <div role="status" className="flex w-full max-w-2xl flex-col gap-3">
                <div className="ui-info-card flex items-center gap-2.5 rounded-2xl bg-surface/80 px-3.5 py-3 text-[12px] text-foreground-muted">
                  <Spinner
                    size="sm"
                    className="text-accent"
                    label={t('sidebar.loadingAgents')}
                  />
                  <span>{t('sidebar.loadingAgents')}</span>
                </div>
                <TeamSkeletonGrid />
              </div>
            ) : agentStatus === 'error' ? (
              <div
                role="alert"
                className="ui-info-card flex w-full max-w-2xl flex-col items-center gap-2 rounded-2xl bg-surface/80 px-6 py-8 text-center"
              >
                <AgentIconTile icon={AlertCircle} tone="danger" size="lg" />
                <p className="mt-1.5 text-[13px] font-medium text-foreground">
                  {t('sidebar.loadError')}
                </p>
                {agentError ? (
                  <p className="text-[11px] leading-relaxed text-foreground-muted">
                    {agentError}
                  </p>
                ) : null}
                <Button
                  className="mt-2"
                  size="sm"
                  variant="secondary"
                  leftIcon={
                    <RefreshCw aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
                  }
                  onClick={() => void refresh()}
                >
                  {t('sidebar.retry')}
                </Button>
              </div>
            ) : (
              <div className="w-full max-w-2xl text-center">
                <div className="ui-info-card rounded-2xl bg-surface/80 px-6 py-8">
                  <AgentIconTile icon={Sparkles} size="lg" className="mx-auto size-12" />
                  <h1 className="mt-4 text-xl font-semibold tracking-tight text-foreground">
                    {t('team.emptyTitle')}
                  </h1>
                  <p className="mx-auto mt-2 max-w-md text-[12px] leading-relaxed text-foreground-muted">
                    {t('team.emptyDescription')}
                  </p>
                  <div className="mt-6 grid gap-2 text-left sm:grid-cols-3">
                    {AGENT_TEMPLATES.slice(0, 3).map((template, index) => {
                      const localized = localizedAgentTemplate(template);
                      return (
                        <button
                          key={template.id}
                          type="button"
                          onClick={() => void createFromTemplate(template)}
                          style={{ animationDelay: `${index * 40}ms` }}
                          className="agent-reveal rounded-xl bg-surface/90 p-3 text-left ring-1 ring-inset ring-border transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                        >
                          <AgentAvatar avatar={template.avatar} size="md" />
                          <span className="mt-2 block text-[13px] font-medium text-foreground">
                            {localized.name}
                          </span>
                          <span className="mt-1 block text-[11.5px] leading-relaxed text-foreground-muted">
                            {localized.description}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<Plus aria-hidden="true" className="size-4" strokeWidth={1.75} />}
                      onClick={() => openEditor({ mode: 'create' })}
                    >
                      {t('team.createFirst')}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={
                        <Sparkles aria-hidden="true" className="size-4" strokeWidth={1.75} />
                      }
                      onClick={() => setBuilderOpen(true)}
                    >
                      {t('team.createWithAi')}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setTemplatesOpen(true)}>
                      {t('team.seeTemplates')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={
                        <BarChart3 aria-hidden="true" className="size-4" strokeWidth={1.75} />
                      }
                      onClick={() => setAgentView('stats')}
                    >
                      {t('team.stats')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={<Upload aria-hidden="true" className="size-4" strokeWidth={1.75} />}
                      onClick={() => void importAgent()}
                    >
                      {t('team.import')}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </PageContent>
        ) : (
          <PageContent className="px-6 py-5">
            <header className="ui-card flex flex-wrap items-center gap-3 rounded-2xl bg-surface px-3.5 py-3">
              <AgentIconTile icon={Sparkles} tone="accent" size="md" className="size-9" />
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
                  {t('team.title')}
                </h1>
                <p className="mt-0.5 truncate text-[11.5px] leading-4 text-foreground-muted">
                  {t('team.subtitle')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={
                    <BarChart3 aria-hidden="true" className="size-4" strokeWidth={1.75} />
                  }
                  onClick={() => setAgentView('stats')}
                >
                  {t('team.stats')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<Upload aria-hidden="true" className="size-4" strokeWidth={1.75} />}
                  onClick={() => void importAgent()}
                >
                  {t('team.import')}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setTemplatesOpen(true)}>
                  {t('team.templates')}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Sparkles aria-hidden="true" className="size-4" strokeWidth={1.75} />}
                  onClick={() => setBuilderOpen(true)}
                >
                  {t('team.createWithAi')}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<Plus aria-hidden="true" className="size-4" strokeWidth={1.75} />}
                  onClick={() => openEditor({ mode: 'create' })}
                >
                  {t('team.createAgent')}
                </Button>
              </div>
            </header>
            {agentStatus === 'error' ? (
              <div
                role="alert"
                className="ui-info-card mt-4 flex flex-wrap items-center gap-3 rounded-2xl bg-surface/80 px-3.5 py-3"
              >
                <AgentIconTile icon={AlertCircle} tone="danger" size="md" />
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-medium text-foreground">
                    {t('sidebar.loadError')}
                  </p>
                  {agentError ? (
                    <p className="mt-0.5 break-words text-[11px] text-foreground-muted">
                      {agentError}
                    </p>
                  ) : null}
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={
                    <RefreshCw aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
                  }
                  onClick={() => void refresh()}
                >
                  {t('sidebar.retry')}
                </Button>
              </div>
            ) : null}
            {/* Container query so the columns adapt to the center width, not the window. */}
            <div className="@container mt-6">
              <div className="grid gap-2 @min-[36rem]:grid-cols-2 @min-[60rem]:grid-cols-3 @min-[84rem]:grid-cols-4">
                {agents.map((agent, index) => (
                  <AgentCard
                    key={agent.id}
                    agent={agent}
                    usage={usageById[agent.id]}
                    delay={Math.min(index * 35, 210)}
                    onOpen={() => openAgent(agent)}
                    onTalk={() => void talk(agent)}
                    onEdit={() => {
                      setActiveAgentId(agent.id);
                      openEditor({ mode: 'edit', agentId: agent.id });
                    }}
                    onArchive={() => void archiveAgent(agent)}
                  />
                ))}
              </div>
            </div>
          </PageContent>
        )}

        {archived.length > 0 ? (
          <PageContent className="px-6 pb-6">
            <section aria-labelledby="team-archived-heading">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex min-w-0 items-start gap-2.5">
                  <AgentIconTile icon={Archive} tone="neutral" size="sm" />
                  <div className="min-w-0">
                    <h2
                      id="team-archived-heading"
                      className="text-[13px] font-semibold text-foreground"
                    >
                      {t('team.archivedTitle')}
                    </h2>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-foreground-muted">
                      {t('team.archivedDescription')}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded-full bg-surface-hover/70 px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-foreground-muted">
                  {t('team.archivedCount', { count: archived.length })}
                </span>
              </div>
              <div aria-hidden="true" className="mt-2.5 h-px bg-border" />
              <div className="mt-3 flex flex-col gap-2">
                {archived.map((agent, index) => (
                  <div
                    key={agent.id}
                    style={{ animationDelay: `${Math.min(index * 30, 180)}ms` }}
                    className="ui-card agent-reveal agent-lift flex flex-wrap items-center gap-3 rounded-2xl bg-surface p-3 transition-colors hover:bg-surface-hover/80 focus-within:bg-surface-hover/60"
                  >
                    <AgentAvatar avatar={agent.avatar} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-foreground">
                        {agent.name}
                      </p>
                      <p className="truncate text-[11px] text-foreground-muted">
                        {agent.role} · {t('team.threads', { count: agent.threadCount })}
                      </p>
                    </div>
                    <div className="ml-auto flex flex-wrap items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="secondary"
                        leftIcon={
                          <ArchiveRestore
                            aria-hidden="true"
                            className="size-3.5"
                            strokeWidth={1.75}
                          />
                        }
                        onClick={() => void restoreAgent(agent)}
                      >
                        {t('team.restore')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="hover:text-danger"
                        leftIcon={
                          <Trash2 aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
                        }
                        onClick={() => setDeleteTarget(agent)}
                      >
                        {t('common:actions.delete')}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </PageContent>
        ) : null}
      </div>

      <AgentBuilderDialog open={builderOpen} onOpenChange={setBuilderOpen} />
      <AgentTemplatesDialog
        open={templatesOpen}
        onOpenChange={setTemplatesOpen}
        onPick={createFromTemplate}
      />

      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader className="border-b border-border/70 pb-4 pr-12">
            <div className="flex items-start gap-3">
              <AgentIconTile icon={Trash2} tone="danger" size="md" />
              <div className="min-w-0 flex-1">
                <DialogTitle className="text-[16px]">{t('team.deleteTitle')}</DialogTitle>
                <DialogDescription className="mt-1 text-[12px] leading-relaxed">
                  {deleteTarget
                    ? deleteTarget.archivedAt !== null && deleteThreads > 0
                      ? t('team.deleteDescriptionWithThreads', {
                          name: deleteTarget.name,
                          count: deleteThreads,
                        })
                      : t('team.deleteDescription', { name: deleteTarget.name })
                    : t('team.deleteIrreversible')}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          {deleteBlocked ? (
            <AgentDialogBody className="pt-4">
              <p className="ui-info-card flex items-start gap-2.5 rounded-2xl bg-surface/80 px-3.5 py-3 text-[12px] leading-relaxed text-foreground-muted">
                <AlertCircle
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-warning"
                  strokeWidth={1.75}
                />
                <span>
                  {t('team.deleteBlocked', { name: deleteTarget?.name, count: deleteThreads })}
                </span>
              </p>
            </AgentDialogBody>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              {t('common:actions.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={deleteBlocked}
              leftIcon={<Trash2 aria-hidden="true" className="size-3.5" strokeWidth={1.75} />}
              onClick={() => void confirmDelete()}
            >
              {t('common:actions.delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
