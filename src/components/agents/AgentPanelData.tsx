import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  Activity,
  Bot,
  CheckCircle2,
  Circle,
  Database,
  Gauge,
  ListChecks,
  Pencil,
  Share2,
  ShieldCheck,
  Square,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

import type { AgentPanelContext } from './AgentPanel';
import { AgentMemoryPanel } from './AgentMemoryPanel';
import { AgentTaskBoardDialog } from './AgentTaskBoardDialog';
import { taskStatusMeta } from './agentTaskStatus';
import {
  formatUsageCost,
  formatUsageTokens,
  localizedDepartment,
  modelLabel,
  relativeTime,
} from './agentUtils';
import { RightPanelHeading, RightPanelIconTile } from '@/components/layout/RightPanelPrimitives';
import { Badge, Button, IconButton, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import {
  useMessageQueueStore,
  useAppStore,
  useChatStore,
  useUiStore,
} from '@/lib/store';
import type { AgentTask, AgentUsage, ArtifactShare, ComputerActionRecord } from '@/lib/types';

type Translate = TFunction<'agents'>;

function permissionLabel(mode: string, t: Translate): string {
  switch (mode) {
    case 'read_only':
      return t('permissions.readOnly');
    case 'review':
      return t('permissions.review');
    case 'edit':
      return t('permissions.edit');
    case 'autonomous':
      return t('permissions.autonomous');
    default:
      return mode;
  }
}

function environmentLabel(environment: string | undefined, t: Translate): string {
  switch (environment) {
    case 'this_computer':
      return t('panelData.environment.thisComputer');
    case 'private_desktop':
      return t('panelData.environment.privateDesktop');
    case 'browser':
      return t('panelData.environment.browser');
    case 'off':
      return t('panelData.environment.off');
    default:
      return t('panelData.environment.auto');
  }
}

const CAPABILITIES: Array<{ key: keyof AgentPanelContext['agent']['capabilities']; labelKey: string }> = [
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
];

function DataSection({
  id,
  icon,
  title,
  action,
  children,
}: {
  id: string;
  icon: LucideIcon;
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="ui-card overflow-hidden rounded-2xl bg-surface">
      <header className="flex items-center gap-2.5 px-3 pb-2.5 pt-3">
        <RightPanelIconTile icon={icon} tone="accent" className="size-8 rounded-lg" />
        <h2
          id={id}
          className="min-w-0 flex-1 truncate text-[13px] font-semibold tracking-tight text-foreground"
        >
          {title}
        </h2>
        {action ? <div className="flex shrink-0 items-center gap-1.5">{action}</div> : null}
      </header>
      <div className="border-t border-border/60 p-2.5 @min-[28rem]:p-3">{children}</div>
    </section>
  );
}

/** Agent + conversation dashboard: identity, usage, memory, tasks and audit. */
export function AgentPanelData({ context }: { context: AgentPanelContext }) {
  const { t } = useTranslation('agents');
  const { agent, conversation, openThread, onEdit } = context;
  const providers = useAppStore((state) => state.providers);
  const openAgentEditor = useUiStore((state) => state.openAgentEditor);
  const stopConversation = useChatStore((state) => state.stopConversation);
  const activeId = useChatStore((state) => state.activeId);
  const queue = useMessageQueueStore((state) => state.byConversation);
  const queuePaused = useMessageQueueStore((state) => state.pausedByConversation);
  const [usage, setUsage] = useState<AgentUsage | null>(null);
  const [tasks, setTasks] = useState<AgentTask[]>([]);
  const [actions, setActions] = useState<ComputerActionRecord[]>([]);
  const [shares, setShares] = useState<ArtifactShare[]>([]);
  const [boardOpen, setBoardOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextUsage, nextTasks] = await Promise.all([
        api.getAgentUsage(agent.id),
        api.listAgentTasks({ ownerAgentId: agent.id }),
      ]);
      setUsage(nextUsage);
      setTasks(nextTasks);
      if (conversation) {
        const [nextActions, nextShares] = await Promise.all([
          api.listComputerActions(conversation.id, 8),
          api.listArtifactShares(conversation.id, 8),
        ]);
        setActions(nextActions);
        setShares(nextShares);
      } else {
        setActions([]);
        setShares([]);
      }
    } catch (caught) {
      setError(String(caught));
    } finally {
      setLoading(false);
    }
  }, [agent.id, conversation]);

  useEffect(() => {
    void load();
    const reload = () => void load();
    window.addEventListener('zylara:agent-task-updated', reload);
    return () => window.removeEventListener('zylara:agent-task-updated', reload);
  }, [load]);

  const openTasks = tasks.filter((task) =>
    ['queued', 'accepted', 'running', 'waiting_input', 'waiting_approval', 'review', 'handoff_pending'].includes(
      task.status,
    ),
  ).length;
  const queueItems = activeId ? queue[activeId] ?? [] : [];
  const queueIsPaused = activeId ? queuePaused[activeId] === true : false;
  const activeStream = useChatStore((state) =>
    activeId ? state.streamsByConversation[activeId] ?? null : null,
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto @container">
      <div className="flex min-w-0 flex-col gap-3 p-2.5 @min-[28rem]:gap-4 @min-[28rem]:p-3">
        <section
          aria-labelledby="agent-data-identity"
          className="ui-card overflow-hidden rounded-2xl bg-surface"
        >
          <div className="flex min-w-0 items-center gap-2 px-3 py-2.5">
            <RightPanelHeading
              icon={Bot}
              tone="accent"
              titleId="agent-data-identity"
              title={`${agent.name} · ${agent.role || t('agentFallback')}`}
              meta={
                <span className="truncate">
                  {modelLabel(providers, agent.providerId, agent.modelId)}
                  {agent.department ? ` · ${localizedDepartment(agent.department)}` : ''}
                </span>
              }
              actions={
                <IconButton
                  label={t('panelData.editAgentAria')}
                  size="sm"
                  onClick={onEdit}
                >
                  <Pencil aria-hidden="true" className="size-3.5" />
                </IconButton>
              }
            />
          </div>
          <div className="flex flex-col gap-2 border-t border-border/60 p-2.5 @min-[28rem]:p-3">
            <div className="flex flex-wrap gap-1.5">
              <Badge tone="neutral">{permissionLabel(agent.permissionMode, t)}</Badge>
              <Badge tone={agent.workspaceId ? 'accent' : 'neutral'}>
                {agent.workspaceId ? t('panelData.folder.selected') : t('panelData.folder.internal')}
              </Badge>
              <Badge tone="neutral">{environmentLabel(agent.computerEnvironment, t)}</Badge>
              <Badge tone={agent.archivedAt ? 'danger' : 'success'}>
                {agent.archivedAt ? t('panelData.archived') : t('panelData.active')}
              </Badge>
            </div>
            <div className="flex flex-wrap gap-1">
              {CAPABILITIES.map((capability) => {
                const enabled = Boolean(agent.capabilities[capability.key]);
                return (
                  <span
                    key={capability.key}
                    className="inline-flex items-center gap-1 rounded-lg bg-surface/60 px-2 py-1 text-[10px] leading-none text-foreground-muted ring-1 ring-inset ring-border/40"
                    title={`${t(capability.labelKey as never)}: ${
                      enabled ? t('panelData.capabilityOn') : t('panelData.capabilityOff')
                    }`}
                  >
                    {enabled ? (
                      <CheckCircle2 aria-hidden="true" className="size-3 text-success" />
                    ) : (
                      <Circle aria-hidden="true" className="size-3 text-foreground-subtle" />
                    )}
                    {t(capability.labelKey as never)}
                  </span>
                );
              })}
            </div>
          </div>
        </section>

        <DataSection
          id="agent-data-usage"
          icon={Gauge}
          title={t('panelData.usage')}
          action={loading ? <Spinner size="sm" className="text-accent" /> : null}
        >
          <dl className="grid grid-cols-1 gap-1.5 @min-[24rem]:grid-cols-2">
            {[
              { label: t('panelData.fields.turns'), value: usage?.turns ?? 0 },
              { label: t('panelData.fields.tokens'), value: formatUsageTokens(usage?.totalTokens ?? 0) },
              { label: t('panelData.fields.cost'), value: formatUsageCost(usage?.cost ?? 0) },
              {
                label: t('panelData.fields.lastActivity'),
                value: usage?.lastUsedAt ? relativeTime(usage.lastUsedAt) : '—',
              },
            ].map((metric) => (
              <div key={metric.label} className="rounded-xl bg-surface/60 px-2.5 py-2">
                <dt className="truncate text-[10px] uppercase tracking-wider text-foreground-subtle">
                  {metric.label}
                </dt>
                <dd className="mt-0.5 truncate text-[13px] font-semibold tabular-nums text-foreground">
                  {metric.value}
                </dd>
              </div>
            ))}
          </dl>
        </DataSection>

        <DataSection
          id="agent-data-conversation"
          icon={Database}
          title={t('panelData.conversation')}
        >
          {conversation ? (
            <div className="flex flex-col gap-1.5 rounded-xl bg-surface/60 p-2.5 text-[11.5px] leading-relaxed text-foreground-muted">
              <p className="truncate font-medium text-foreground">{conversation.title}</p>
              <p>
                {t('panelData.conversationMeta', {
                  count: conversation.messageCount,
                  model: modelLabel(providers, conversation.providerId, conversation.modelId),
                })}
              </p>
              <p>
                {activeStream
                  ? t('panelData.activeTurn', {
                      phase: activeStream.phase,
                      step: activeStream.step,
                    })
                  : t('panelData.noActiveTurn')}
              </p>
              <p>
                {t('panelData.queue', { count: queueItems.length })}
                {queueIsPaused ? ` ${t('panelData.queuePaused')}` : ''}
              </p>
              {activeStream ? (
                <Button
                  size="sm"
                  variant="secondary"
                  className="mt-1 w-fit"
                  leftIcon={<Square aria-hidden="true" className="size-3.5" />}
                  onClick={() => void stopConversation(conversation.id)}
                >
                  {t('panelData.stopTurn')}
                </Button>
              ) : null}
            </div>
          ) : (
            <p className="rounded-xl bg-surface/60 px-3 py-2.5 text-[11.5px] leading-relaxed text-foreground-muted">
              {t('panelData.noThread')}
            </p>
          )}
        </DataSection>

        <DataSection
          id="agent-data-tasks"
          icon={ListChecks}
          title={t('panelData.tasks')}
          action={
            <span className="text-[11px] tabular-nums text-foreground-muted">
              {t('panelData.openTasks', { open: openTasks, total: tasks.length })}
            </span>
          }
        >
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<ListChecks aria-hidden="true" className="size-3.5" />}
            onClick={() => setBoardOpen(true)}
          >
            {t('panelData.openBoard')}
          </Button>
        </DataSection>

        <DataSection id="agent-data-audit" icon={Activity} title={t('panelData.audit')}>
          {actions.length === 0 ? (
            <p className="rounded-xl bg-surface/60 px-3 py-2.5 text-[11.5px] leading-relaxed text-foreground-muted">
              {t('panelData.noComputerActions')}
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {actions.map((action) => (
                <li
                  key={action.id}
                  className="flex items-start gap-2 rounded-xl bg-surface/60 px-2.5 py-2 text-[10.5px] leading-relaxed"
                >
                  {action.result === 'ok' ? (
                    <CheckCircle2 aria-hidden="true" className="mt-0.5 size-3 shrink-0 text-success" />
                  ) : (
                    <ShieldCheck aria-hidden="true" className="mt-0.5 size-3 shrink-0 text-warning" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-foreground">{action.tool}</span>
                    <span className="block truncate text-foreground-subtle">
                      {action.decision ?? action.result} · {relativeTime(action.createdAt)}
                      {action.errorCode ? ` · ${action.errorCode}` : ''}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {tasks.length > 0 ? (
            <div className="mt-2.5 border-t border-border/60 pt-2.5">
              <p className="text-[11px] font-medium text-foreground-muted">
                {t('panelData.recentTasks')}
              </p>
              <ul className="mt-1.5 flex flex-col gap-1.5">
                {[...tasks]
                  .sort((left, right) => right.updatedAt - left.updatedAt)
                  .slice(0, 5)
                  .map((task) => (
                    <li
                      key={task.id}
                      className="flex items-start gap-2 rounded-xl bg-surface/60 px-2.5 py-2 text-[10.5px] leading-relaxed"
                    >
                      <ListChecks aria-hidden="true" className="mt-0.5 size-3 shrink-0 text-accent" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-foreground">{task.title}</span>
                        <span className="block truncate text-foreground-subtle">
                          {t(taskStatusMeta(task.status).labelKey as never)} ·{' '}
                          {relativeTime(task.updatedAt)}
                        </span>
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          ) : null}
          {shares.length > 0 ? (
            <div className="mt-2.5 border-t border-border/60 pt-2.5">
              <p className="text-[11px] font-medium text-foreground-muted">
                {t('panelData.recentShares')}
              </p>
              <ul className="mt-1.5 flex flex-col gap-1.5">
                {shares.map((share) => (
                  <li
                    key={share.id}
                    className="flex items-start gap-2 rounded-xl bg-surface/60 px-2.5 py-2 text-[10.5px] leading-relaxed"
                  >
                    <Share2 aria-hidden="true" className="mt-0.5 size-3 shrink-0 text-accent" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-foreground">{share.relativePath}</span>
                      <span className="block truncate text-foreground-subtle">
                        {share.actor} · {relativeTime(share.createdAt)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </DataSection>

        <DataSection id="agent-data-memory" icon={Wrench} title={t('panelData.memory')}>
          <div className="rounded-xl bg-surface-hover/50 p-2">
            <AgentMemoryPanel
              agentId={agent.id}
              memoryEnabled={agent.memoryEnabled}
              appearance="classic"
              className="min-w-0"
            />
          </div>
        </DataSection>

        {error ? (
          <p
            role="alert"
            className="ui-info-card rounded-2xl bg-danger-soft/45 px-3 py-2.5 text-[11.5px] leading-relaxed text-danger"
          >
            {error}
          </p>
        ) : null}

        <div className="flex flex-col gap-2 @min-[24rem]:flex-row @min-[24rem]:flex-wrap">
          <Button
            size="sm"
            variant="secondary"
            className="w-full @min-[24rem]:w-auto"
            leftIcon={<Pencil aria-hidden="true" className="size-3.5" />}
            onClick={() => openAgentEditor({ mode: 'edit', agentId: agent.id })}
          >
            {t('panelData.editAgent')}
          </Button>
          {conversation ? (
            <Button
              size="sm"
              variant="ghost"
              className="w-full @min-[24rem]:w-auto"
              leftIcon={<Activity aria-hidden="true" className="size-3.5" />}
              onClick={() => openThread(conversation.id)}
            >
              {t('panelData.openConversation')}
            </Button>
          ) : null}
        </div>
      </div>
      <AgentTaskBoardDialog
        open={boardOpen}
        onOpenChange={setBoardOpen}
        ownerAgentId={context.agent.id}
        title={t('tasks.boardTitle', { name: context.agent.name })}
      />
    </div>
  );
}
