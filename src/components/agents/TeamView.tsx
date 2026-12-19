import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  BarChart3,
  Pin,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';

import { AgentAvatar } from './AgentAvatar';
import { AgentAmbientBackdrop, AgentIconTile, AgentSurface } from './AgentSurfaces';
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
        'agent-frame agent-lift agent-reveal group relative flex min-w-0 flex-col overflow-hidden rounded-2xl p-3 backdrop-blur-sm transition-colors hover:bg-surface-hover/60 focus-within:bg-surface-hover/40',
        agent.pinned ? 'agent-frame-strong bg-accent-soft/40' : 'bg-surface-raised/70',
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-label={t('team.openAgentAria', { name: agent.name })}
        aria-describedby={agent.pinned ? `${detailsId} ${pinLabelId}` : detailsId}
        className="flex min-w-0 items-start gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        <AgentAvatar avatar={agent.avatar} />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-start justify-between gap-2">
            <span className="block min-w-0 flex-1 truncate text-[13px] font-semibold leading-5 text-foreground">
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
      <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] leading-4 text-foreground-subtle">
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
        <p className="mt-1 truncate text-[11px] leading-4 text-foreground-muted">
          {t('home.tokensCost', {
            tokens: formatUsageTokens(usage.totalTokens),
            cost: formatUsageCost(usage.cost),
          })}
        </p>
      ) : null}
      <div className="mt-auto flex items-center gap-2 pt-3">
        <Button size="sm" onClick={onTalk}>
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
          <Archive aria-hidden="true" className="size-4" />
        </IconButton>
      </div>
    </article>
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
    <div className="relative h-full min-h-0 overflow-hidden">
      <AgentAmbientBackdrop />
      <div className="relative z-10 h-full min-h-0 overflow-y-auto">
      {agents.length === 0 ? (
        <PageContent className="flex min-h-[70vh] items-center justify-center px-6 py-10">
          {agentStatus === 'idle' || agentStatus === 'loading' ? (
            <div role="status" className="w-full max-w-2xl">
              <AgentSurface className="flex min-h-40 flex-col items-center justify-center gap-3 px-4 py-8 text-[13px] text-foreground-muted">
                <Spinner size="sm" label={t('sidebar.loadingAgents')} />
                {t('sidebar.loadingAgents')}
              </AgentSurface>
            </div>
          ) : agentStatus === 'error' ? (
            <div
              role="alert"
              className="agent-frame-strong flex w-full max-w-2xl flex-col items-center gap-1 rounded-2xl bg-danger-soft px-4 py-8 text-center"
            >
              <AgentIconTile icon={AlertCircle} tone="danger" />
              <p className="mt-2 text-[13px] font-medium text-foreground">
                {t('sidebar.loadError')}
              </p>
              {agentError ? (
                <p className="mt-1 text-[11px] text-foreground-subtle">{agentError}</p>
              ) : null}
              <Button className="mt-4" size="sm" onClick={() => void refresh()}>
                {t('sidebar.retry')}
              </Button>
            </div>
          ) : (
            <div className="w-full max-w-2xl text-center">
              <div
                aria-hidden="true"
                className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-surface-hover text-accent"
              >
                <Sparkles className="size-6" />
              </div>
              <h1 className="mt-5 text-2xl font-semibold tracking-tight">
                {t('team.emptyTitle')}
              </h1>
              <p className="mx-auto mt-2 max-w-md text-[14px] leading-relaxed text-foreground-muted">
                {t('team.emptyDescription')}
              </p>
              <div className="mt-6 grid gap-3 text-left sm:grid-cols-3">
                {AGENT_TEMPLATES.slice(0, 3).map((template, index) => {
                  const localized = localizedAgentTemplate(template);
                  return (
                    <button
                      key={template.id}
                      type="button"
                      onClick={() => void createFromTemplate(template)}
                      style={{ animationDelay: `${index * 40}ms` }}
                      className="agent-frame agent-lift agent-reveal rounded-xl bg-surface-raised/70 p-3 text-left backdrop-blur-sm transition-colors hover:bg-surface-hover/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                    >
                      <AgentAvatar avatar={template.avatar} size="md" />
                      <span className="mt-2 block text-[13px] font-medium">{localized.name}</span>
                      <span className="mt-1 block text-[12px] leading-relaxed text-foreground-muted">
                        {localized.description}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
                <Button onClick={() => openEditor({ mode: 'create' })}>
                  <Plus aria-hidden="true" className="mr-1.5 size-4" />
                  {t('team.createFirst')}
                </Button>
                <Button variant="secondary" onClick={() => setBuilderOpen(true)}>
                  <Sparkles aria-hidden="true" className="mr-1.5 size-4" />
                  {t('team.createWithAi')}
                </Button>
                <Button variant="ghost" onClick={() => setTemplatesOpen(true)}>
                  {t('team.seeTemplates')}
                </Button>
                <Button variant="ghost" onClick={() => setAgentView('stats')}>
                  <BarChart3 aria-hidden="true" className="mr-1.5 size-4" />
                  {t('team.stats')}
                </Button>
                <Button variant="ghost" onClick={() => void importAgent()}>
                  <Upload aria-hidden="true" className="mr-1.5 size-4" />
                  {t('team.import')}
                </Button>
              </div>
            </div>
          )}
        </PageContent>
      ) : (
        <PageContent className="px-6 py-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-3">
              <AgentIconTile icon={Sparkles} size="lg" />
              <div className="min-w-0">
                <h1 className="text-lg font-semibold tracking-tight text-foreground">
                  {t('team.title')}
                </h1>
                <p className="mt-0.5 text-[12px] text-foreground-muted">{t('team.subtitle')}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setAgentView('stats')}>
                <BarChart3 aria-hidden="true" className="mr-1.5 size-4" />
                {t('team.stats')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => void importAgent()}>
                <Upload aria-hidden="true" className="mr-1.5 size-4" />
                {t('team.import')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setTemplatesOpen(true)}>
                {t('team.templates')}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setBuilderOpen(true)}>
                <Sparkles aria-hidden="true" className="mr-1.5 size-4" />
                {t('team.createWithAi')}
              </Button>
              <Button variant="primary" size="sm" onClick={() => openEditor({ mode: 'create' })}>
                <Plus aria-hidden="true" className="mr-1.5 size-4" />
                {t('team.createAgent')}
              </Button>
            </div>
          </div>
          {agentStatus === 'error' ? (
            <div
              role="alert"
              className="agent-frame-strong mt-4 flex flex-wrap items-center gap-3 rounded-2xl bg-danger-soft px-4 py-3"
            >
              <AgentIconTile icon={AlertCircle} tone="danger" />
              <div className="min-w-0 flex-1">
                <p className="text-[12px] text-danger">{t('sidebar.loadError')}</p>
                {agentError ? (
                  <p className="mt-1 text-[11px] text-foreground-subtle">{agentError}</p>
                ) : null}
              </div>
              <Button size="sm" variant="ghost" onClick={() => void refresh()}>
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
          <section>
            <div className="flex items-end justify-between gap-4">
              <div>
                <h2 className="text-[13px] font-semibold">{t('team.archivedTitle')}</h2>
                <p className="mt-1 text-[12px] text-foreground-muted">
                  {t('team.archivedDescription')}
                </p>
              </div>
              <span className="text-[11px] text-foreground-subtle">
                {t('team.archivedCount', { count: archived.length })}
              </span>
            </div>
            <div className="mt-4 space-y-2">
              {archived.map((agent) => (
                <div
                  key={agent.id}
                  className="agent-frame agent-lift flex items-center gap-3 rounded-xl bg-surface/60 p-3 transition-colors hover:bg-surface-hover/60"
                >
                  <AgentAvatar avatar={agent.avatar} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium">{agent.name}</p>
                    <p className="truncate text-[11px] text-foreground-muted">
                      {agent.role} · {t('team.threads', { count: agent.threadCount })}
                    </p>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => void restoreAgent(agent)}>
                    <ArchiveRestore aria-hidden="true" className="mr-1.5 size-3.5" />
                    {t('team.restore')}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(agent)}>
                    <Trash2 aria-hidden="true" className="mr-1.5 size-3.5" />
                    {t('common:actions.delete')}
                  </Button>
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
          <DialogHeader className="pb-4 pr-12">
            <DialogTitle>{t('team.deleteTitle')}</DialogTitle>
            <DialogDescription>
              {deleteTarget
                ? deleteTarget.archivedAt !== null && deleteThreads > 0
                  ? t('team.deleteDescriptionWithThreads', {
                      name: deleteTarget.name,
                      count: deleteThreads,
                    })
                  : t('team.deleteDescription', { name: deleteTarget.name })
                : t('team.deleteIrreversible')}
            </DialogDescription>
          </DialogHeader>
          {deleteBlocked ? (
            <AgentDialogBody>
              <p className="rounded-lg bg-surface px-3 py-2 text-[12px] text-foreground-muted">
                {t('team.deleteBlocked', { name: deleteTarget?.name, count: deleteThreads })}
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
              onClick={() => void confirmDelete()}
            >
              <Trash2 aria-hidden="true" className="mr-1.5 size-3.5" />
              {t('common:actions.delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
