/**
 * Issue tab: header + actions (edit, close with reason, reopen), labels,
 * assignees, milestone, body, linked pull requests, activity timeline and
 * comments. Same interaction model as the pull request detail.
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CircleCheck,
  CircleDot,
  ExternalLink,
  FileText,
  GitCommit,
  GitPullRequest,
  History,
  Link2,
  Lock,
  Milestone,
  MoreHorizontal,
  Pencil,
  Pin,
  RefreshCw,
  Tag,
  Unlock,
  UserRound,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';

import { AgentIconTile } from '@/components/agents/AgentSurfaces';
import { Markdown } from '@/components/chat/Markdown';
import { openExternalUrl } from '@/components/chat/external';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  Input,
  Label,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
} from '@/components/ui';
import { api } from '@/lib/api';
import {
  describeGitHubError,
  gitHubItemKey,
  useGitHubStore,
  useUiStore,
  type AsyncData,
  type CodeIssueTab,
} from '@/lib/store';
import type {
  GitHubIssueDetail,
  GitHubIssueReference,
  GitHubIssueTimeline,
  GitHubIssueTimelineEvent,
} from '@/lib/types';
import { cn } from '@/lib/utils';
import {
  GitHubComments,
  GitHubEmptyState,
  GitHubErrorState,
  GitHubLabelChips,
  GitHubLoading,
  GitHubMultiPicker,
  GitHubSinglePicker,
  IssueStatusBadge,
  PullRequestStatusBadge,
  formatGitHubDate,
  useGitHubFocusRefresh,
} from './GitHubShared';

type IssueSection = 'conversation' | 'activity';

const ACTIVITY_ICONS: Record<string, LucideIcon> = {
  labeled: Tag,
  unlabeled: Tag,
  assigned: UserRound,
  unassigned: UserRound,
  milestoned: Milestone,
  demilestoned: Milestone,
  closed: CircleCheck,
  reopened: CircleDot,
  renamed: Pencil,
  referenced: GitCommit,
  'cross-referenced': Link2,
  locked: Lock,
  unlocked: Unlock,
  pinned: Pin,
  unpinned: Pin,
};

export interface GitHubIssueViewProps {
  tab: CodeIssueTab;
  className?: string;
}

export function GitHubIssueView({ tab, className }: GitHubIssueViewProps) {
  const { t } = useTranslation('code');
  const workspaceId = tab.workspaceId;
  const itemKey = gitHubItemKey(workspaceId, tab.number);
  const detailState = useGitHubStore((state) => state.issueDetails[itemKey]);
  const timelineState = useGitHubStore((state) => state.issueTimelines[itemKey]);
  const meta = useGitHubStore((state) => state.metas[workspaceId]?.data ?? null);
  const login = useGitHubStore(
    (state) =>
      state.connections[workspaceId]?.data?.account.login ?? state.account.data?.login ?? null,
  );
  const loadIssue = useGitHubStore((state) => state.loadIssue);
  const loadTimeline = useGitHubStore((state) => state.loadIssueTimeline);
  const loadMeta = useGitHubStore((state) => state.loadMeta);
  const loadConnection = useGitHubStore((state) => state.loadConnection);
  const invalidateLists = useGitHubStore((state) => state.invalidateLists);
  const cacheEpoch = useGitHubStore((state) => state.cacheEpoch);
  const openPullRequest = useUiStore((state) => state.openCodePullRequest);
  const openIssueTab = useUiStore((state) => state.openCodeIssue);

  const [busy, setBusy] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [section, setSection] = useState<IssueSection>('conversation');

  const detail = detailState?.data ?? null;

  useEffect(() => {
    void loadConnection(workspaceId);
  }, [loadConnection, workspaceId]);

  useEffect(() => {
    void loadIssue(workspaceId, tab.number);
    void loadTimeline(workspaceId, tab.number);
    void loadMeta(workspaceId);
  }, [cacheEpoch, loadIssue, loadMeta, loadTimeline, tab.number, workspaceId]);

  const refresh = async () => {
    await Promise.all([
      loadIssue(workspaceId, tab.number, { refresh: true }),
      loadTimeline(workspaceId, tab.number, { refresh: true }),
    ]);
  };

  // Back from another window: refresh silently (cached content stays visible).
  useGitHubFocusRefresh(true, () => {
    void refresh();
  });

  const run = async (key: string, action: () => Promise<unknown>, success?: string) => {
    if (busy) return;
    setBusy(key);
    try {
      await action();
      invalidateLists(workspaceId);
      if (success) toast.success(success);
      await refresh();
    } catch (error) {
      toast.error(describeGitHubError(error, t('code:github.actionError')));
    } finally {
      setBusy(null);
    }
  };

  const labelOptions = useMemo(
    () => (meta?.labels ?? []).map((label) => ({ value: label.name, label: label.name })),
    [meta?.labels],
  );
  const userOptions = useMemo(
    () => (meta?.users ?? []).map((user) => ({ value: user.login, label: user.login })),
    [meta?.users],
  );
  const milestoneOptions = useMemo(() => {
    const options = (meta?.milestones ?? []).map((milestone) => ({
      value: String(milestone.number),
      label: milestone.title,
    }));
    // The metadata only lists open milestones; keep a closed one attached to
    // the issue visible instead of showing an empty trigger.
    const current = detail?.milestone;
    if (current && !options.some((option) => option.value === String(current.number))) {
      options.unshift({ value: String(current.number), label: current.title });
    }
    return options;
  }, [detail?.milestone, meta?.milestones]);

  if (!detailState || (detailState.loading && !detail)) {
    return (
      <div className={cn('flex min-h-0 flex-1 flex-col bg-background', className)}>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <GitHubLoading label={t('code:github.loading')} />
        </div>
      </div>
    );
  }

  if (detailState?.error && !detail) {
    return (
      <div className={cn('flex min-h-0 flex-1 flex-col bg-background', className)}>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <GitHubErrorState message={detailState.error} onRetry={() => void refresh()} />
        </div>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className={cn('flex min-h-0 flex-1 flex-col bg-background', className)}>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <GitHubEmptyState icon="issue" title={t('code:github.issue.notFound')} />
        </div>
      </div>
    );
  }

  const issue = detail.summary;
  const isOpen = issue.state === 'open';

  const toggleLock = () =>
    run(
      'lock',
      () => api.githubSetIssueLocked(workspaceId, issue.number, !detail.locked),
      detail.locked
        ? t('code:github.issue.unlockedSuccess')
        : t('code:github.issue.lockedSuccess'),
    );

  const changeMilestone = (value: string | null) =>
    run(
      'milestone',
      () =>
        api.githubUpdateIssue(workspaceId, issue.number, {
          milestone: value ? Number(value) : null,
          clearMilestone: !value,
        }),
      t('code:github.pr.saved'),
    );

  const openReference = (reference: GitHubIssueReference) => {
    if (!reference.sameRepository) {
      void openExternalUrl(reference.htmlUrl);
      return;
    }
    if (reference.pullRequest) {
      openPullRequest({ workspaceId, number: reference.number, title: reference.title });
    } else {
      openIssueTab({ workspaceId, number: reference.number, title: reference.title });
    }
  };

  return (
    <section
      className={cn('flex min-h-0 flex-1 flex-col bg-background', className)}
      aria-label={t('code:github.issue.aria', { number: issue.number })}
    >
      <div className="shrink-0 px-4 pt-3">
        <header className="ui-card flex flex-col gap-3 rounded-2xl bg-surface px-3.5 py-3">
          <div className="flex min-w-0 items-start gap-3">
            <AgentIconTile
              icon={isOpen ? CircleDot : CircleCheck}
              tone={isOpen ? 'success' : 'accent'}
              size="md"
              className="size-9"
            />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <IssueStatusBadge issue={issue} />
                <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-foreground">
                  {issue.title}{' '}
                  <span className="font-normal text-foreground-subtle">#{issue.number}</span>
                </h2>
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-[11px] text-foreground-muted">
                <span className="inline-flex items-center gap-1">
                  <UserRound aria-hidden className="size-3.5" strokeWidth={1.75} />
                  {issue.author.login}
                </span>
                <span className="ml-auto shrink-0 text-foreground-subtle">
                  {formatGitHubDate(issue.updatedAt)}
                </span>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <IconButton
                label={t('code:github.refresh')}
                size="sm"
                variant="ghost"
                loading={busy === 'refresh'}
                onClick={() => void run('refresh', () => Promise.resolve())}
              >
                <RefreshCw aria-hidden className="size-4" strokeWidth={1.75} />
              </IconButton>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <IconButton label={t('code:github.actions')} size="sm" variant="ghost">
                    <MoreHorizontal aria-hidden className="size-4" strokeWidth={1.75} />
                  </IconButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-56">
                  <DropdownMenuLabel>{t('code:github.actions')}</DropdownMenuLabel>
                  <DropdownMenuItem
                    icon={<ExternalLink aria-hidden className="size-4" strokeWidth={1.75} />}
                    onSelect={() => void openExternalUrl(issue.htmlUrl)}
                  >
                    {t('code:github.openOnGitHub')}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    icon={<Pencil aria-hidden className="size-4" strokeWidth={1.75} />}
                    disabled={busy !== null}
                    onSelect={() => setEditOpen(true)}
                  >
                    {t('code:github.issue.edit')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    icon={
                      isOpen ? (
                        <XCircle aria-hidden className="size-4" strokeWidth={1.75} />
                      ) : (
                        <CircleDot aria-hidden className="size-4" strokeWidth={1.75} />
                      )
                    }
                    disabled={busy !== null}
                    onSelect={() => {
                      if (isOpen) {
                        setCloseOpen(true);
                        return;
                      }
                      void run(
                        'state',
                        () =>
                          api.githubUpdateIssue(workspaceId, issue.number, { stateValue: 'open' }),
                        t('code:github.issue.reopened'),
                      );
                    }}
                  >
                    {isOpen ? t('code:github.issue.closeAction') : t('code:github.issue.reopenAction')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    icon={
                      detail.locked ? (
                        <Unlock aria-hidden className="size-4" strokeWidth={1.75} />
                      ) : (
                        <Lock aria-hidden className="size-4" strokeWidth={1.75} />
                      )
                    }
                    disabled={busy !== null}
                    onSelect={() => void toggleLock()}
                  >
                    {detail.locked ? t('code:github.issue.unlock') : t('code:github.issue.lock')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-1">
            <GitHubLabelChips labels={issue.labels} max={6} />
            <GitHubMultiPicker
              label={t('code:github.pr.labels')}
              emptyLabel={t('code:github.pr.clearLabels')}
              options={labelOptions}
              selected={issue.labels.map((label) => label.name)}
              disabled={busy !== null}
              onApply={(values) =>
                run(
                  'labels',
                  () => api.githubSetLabels(workspaceId, issue.number, values),
                  t('code:github.pr.saved'),
                )
              }
            />
            <GitHubMultiPicker
              label={t('code:github.pr.assignees')}
              emptyLabel={t('code:github.pr.clearAssignees')}
              options={userOptions}
              selected={issue.assignees.map((user) => user.login)}
              disabled={busy !== null}
              onApply={(values) =>
                run(
                  'assignees',
                  () => api.githubSetAssignees(workspaceId, issue.number, values),
                  t('code:github.pr.saved'),
                )
              }
            />
            <GitHubSinglePicker
              label={t('code:github.issue.milestone')}
              emptyLabel={t('code:github.issue.noMilestone')}
              options={milestoneOptions}
              selected={detail.milestone ? String(detail.milestone.number) : null}
              disabled={busy !== null}
              onApply={(value) => void changeMilestone(value)}
            />
          </div>
        </header>
      </div>

      <Tabs
        value={section}
        onValueChange={(value) => setSection(value as IssueSection)}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="flex shrink-0 items-center gap-2 px-4 pt-3">
          <TabsList aria-label={t('code:github.issue.sections')} className="w-fit shrink-0">
            <TabsTrigger value="conversation">
              {t('code:github.issue.tabs.conversation')}
            </TabsTrigger>
            <TabsTrigger value="activity">{t('code:github.issue.tabs.activity')}</TabsTrigger>
          </TabsList>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          <TabsContent value="conversation" className="flex flex-col gap-3">
            <div className="ui-card flex flex-col gap-2.5 rounded-2xl bg-surface p-3.5">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <AgentIconTile icon={FileText} tone="neutral" size="sm" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-foreground-subtle">
                  {t('code:github.form.body')}
                </span>
                {detail.locked ? (
                  <Badge tone="warning">{t('code:github.issue.locked')}</Badge>
                ) : null}
                <span className="ml-auto shrink-0 text-[11px] text-foreground-subtle">
                  {formatGitHubDate(issue.createdAt)}
                </span>
              </div>
              {detail.body.trim() ? (
                <Markdown content={detail.body} className="text-[13px]" />
              ) : (
                <p className="text-[12px] text-foreground-subtle">{t('code:github.issue.noBody')}</p>
              )}
            </div>
            <LinkedPulls
              references={timelineState?.data?.linkedPulls ?? []}
              onOpen={openReference}
            />
            <GitHubComments
              comments={detail.comments}
              currentLogin={login}
              emptyTitle={t('code:github.comments.empty')}
              onSubmit={async (body) => {
                try {
                  await api.githubAddComment(workspaceId, issue.number, body);
                  invalidateLists(workspaceId);
                  await refresh();
                } catch (error) {
                  toast.error(describeGitHubError(error, t('code:github.comments.error')));
                  throw error;
                }
              }}
              onUpdate={async (commentId, body) => {
                try {
                  await api.githubUpdateComment(workspaceId, commentId, body);
                  toast.success(t('code:github.comments.updated'));
                  await refresh();
                } catch (error) {
                  toast.error(describeGitHubError(error, t('code:github.comments.error')));
                  throw error;
                }
              }}
              onDelete={async (commentId) => {
                try {
                  await api.githubDeleteComment(workspaceId, commentId);
                  toast.success(t('code:github.comments.deleted'));
                  invalidateLists(workspaceId);
                  await refresh();
                } catch (error) {
                  toast.error(describeGitHubError(error, t('code:github.comments.error')));
                  throw error;
                }
              }}
            />
          </TabsContent>
          <TabsContent value="activity" className="flex flex-col gap-3">
            <ActivitySection
              state={timelineState}
              onRetry={() => void loadTimeline(workspaceId, tab.number, { refresh: true })}
              onOpenReference={openReference}
            />
          </TabsContent>
        </div>
      </Tabs>

      <EditIssueDialog
        open={editOpen}
        detail={detail}
        milestones={meta?.milestones ?? []}
        onOpenChange={setEditOpen}
        onSubmit={async (patch) => {
          try {
            await api.githubUpdateIssue(workspaceId, issue.number, patch);
            toast.success(t('code:github.pr.saved'));
            invalidateLists(workspaceId);
            setEditOpen(false);
            await refresh();
          } catch (error) {
            toast.error(describeGitHubError(error, t('code:github.issue.updateError')));
          }
        }}
      />

      <CloseIssueDialog
        open={closeOpen}
        onOpenChange={setCloseOpen}
        onSubmit={async (reason) => {
          try {
            await api.githubUpdateIssue(workspaceId, issue.number, {
              stateValue: 'closed',
              stateReason: reason,
            });
            toast.success(t('code:github.issue.closed'));
            invalidateLists(workspaceId);
            setCloseOpen(false);
            await refresh();
          } catch (error) {
            toast.error(describeGitHubError(error, t('code:github.issue.updateError')));
          }
        }}
      />
    </section>
  );
}

/** Pull requests that cross-referenced the issue (from the timeline). */
function LinkedPulls({
  references,
  onOpen,
}: {
  references: GitHubIssueReference[];
  onOpen: (reference: GitHubIssueReference) => void;
}) {
  const { t } = useTranslation('code');
  if (references.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center gap-2 px-1">
        <AgentIconTile icon={GitPullRequest} tone="neutral" size="sm" />
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-foreground-subtle">
          {t('code:github.issue.linkedPulls')}
        </h3>
      </div>
      <ul className="ui-info-card flex flex-col divide-y divide-border/60 overflow-hidden rounded-2xl bg-surface/80">
        {references.map((reference) => (
          <li key={reference.number}>
            <button
              type="button"
              onClick={() => onOpen(reference)}
              className="flex w-full min-w-0 items-center gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-surface-hover/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
            >
              <PullRequestStatusBadge
                pr={{
                  state: reference.state === 'open' ? 'open' : 'closed',
                  draft: reference.draft,
                  merged: reference.merged,
                }}
              />
              <span className="min-w-0 flex-1 truncate text-[12px] text-foreground">
                #{reference.number} {reference.title}
              </span>
              {reference.sameRepository ? null : (
                <ExternalLink
                  aria-hidden
                  className="size-3.5 shrink-0 text-foreground-subtle"
                  strokeWidth={1.75}
                />
              )}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ActivitySection({
  state,
  onRetry,
  onOpenReference,
}: {
  state?: AsyncData<GitHubIssueTimeline>;
  onRetry: () => void;
  onOpenReference: (reference: GitHubIssueReference) => void;
}) {
  const { t } = useTranslation('code');
  if (!state || (state.loading && !state.data)) {
    return <GitHubLoading label={t('code:github.loading')} />;
  }
  if (state.error) return <GitHubErrorState message={state.error} onRetry={onRetry} />;
  const timeline = state.data;
  if (!timeline || timeline.events.length === 0) {
    return <GitHubEmptyState icon="activity" title={t('code:github.issue.activity.empty')} />;
  }
  return (
    <div className="flex flex-col gap-2.5">
      <ul className="ui-info-card flex flex-col divide-y divide-border/60 overflow-hidden rounded-2xl bg-surface/80">
        {timeline.events.map((event) => (
          <ActivityRow key={event.id} event={event} onOpenReference={onOpenReference} />
        ))}
      </ul>
      {timeline.truncated ? (
        <div className="ui-info-card flex items-start gap-2.5 rounded-2xl bg-surface/80 px-3.5 py-2.5 text-[11px] leading-relaxed text-foreground-muted">
          <AgentIconTile icon={History} tone="neutral" size="sm" />
          <span>{t('code:github.issue.activity.truncated')}</span>
        </div>
      ) : null}
    </div>
  );
}

function ActivityRow({
  event,
  onOpenReference,
}: {
  event: GitHubIssueTimelineEvent;
  onOpenReference: (reference: GitHubIssueReference) => void;
}) {
  const { t } = useTranslation('code');
  const Icon = ACTIVITY_ICONS[event.kind] ?? CircleDot;
  let copy: string;
  switch (event.kind) {
    case 'labeled':
      copy = t('code:github.issue.activity.labeled', { label: event.label ?? '' });
      break;
    case 'unlabeled':
      copy = t('code:github.issue.activity.unlabeled', { label: event.label ?? '' });
      break;
    case 'assigned':
      copy = t('code:github.issue.activity.assigned', { assignee: event.assignee ?? '' });
      break;
    case 'unassigned':
      copy = t('code:github.issue.activity.unassigned', { assignee: event.assignee ?? '' });
      break;
    case 'milestoned':
      copy = t('code:github.issue.activity.milestoned', { milestone: event.milestone ?? '' });
      break;
    case 'demilestoned':
      copy = t('code:github.issue.activity.demilestoned', { milestone: event.milestone ?? '' });
      break;
    case 'closed':
      copy = t('code:github.issue.activity.closed');
      break;
    case 'reopened':
      copy = t('code:github.issue.activity.reopened');
      break;
    case 'renamed':
      copy = t('code:github.issue.activity.renamed', {
        from: event.renameFrom ?? '',
        to: event.renameTo ?? '',
      });
      break;
    case 'referenced':
      copy = t('code:github.issue.activity.referenced');
      break;
    case 'cross-referenced':
      copy = t('code:github.issue.activity.crossReferenced');
      break;
    case 'locked':
      copy = t('code:github.issue.activity.locked');
      break;
    case 'unlocked':
      copy = t('code:github.issue.activity.unlocked');
      break;
    case 'pinned':
      copy = t('code:github.issue.activity.pinned');
      break;
    case 'unpinned':
      copy = t('code:github.issue.activity.unpinned');
      break;
    default:
      copy = event.kind;
  }
  return (
    <li className="flex min-w-0 items-start gap-2.5 px-3.5 py-2.5">
      <AgentIconTile icon={Icon} tone="neutral" size="sm" />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-[12px] leading-relaxed text-foreground-muted">
        {event.actor?.login ? (
          <span className="font-medium text-foreground">{event.actor.login}</span>
        ) : null}
        <span className="min-w-0">{copy}</span>
        {event.reference ? (
          <button
            type="button"
            onClick={() => onOpenReference(event.reference as GitHubIssueReference)}
            className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-md text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
          >
            <span className="truncate">
              #{event.reference.number} {event.reference.title}
            </span>
            {event.reference.sameRepository ? null : (
              <ExternalLink aria-hidden className="size-3 shrink-0" strokeWidth={1.75} />
            )}
          </button>
        ) : null}
        {event.commitSha ? (
          event.commitUrl ? (
            <button
              type="button"
              onClick={() => void openExternalUrl(event.commitUrl as string)}
              className="rounded-md font-mono text-[11px] text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
            >
              {event.commitSha.slice(0, 7)}
            </button>
          ) : (
            <span className="font-mono text-[11px] text-foreground-subtle">
              {event.commitSha.slice(0, 7)}
            </span>
          )
        ) : null}
      </div>
      <span className="shrink-0 text-[11px] text-foreground-subtle">
        {formatGitHubDate(event.createdAt)}
      </span>
    </li>
  );
}

function EditIssueDialog({
  open,
  detail,
  milestones,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  detail: GitHubIssueDetail;
  milestones: { number: number; title: string }[];
  onOpenChange: (open: boolean) => void;
  onSubmit: (patch: {
    title?: string | null;
    body?: string | null;
    milestone?: number | null;
    clearMilestone?: boolean;
  }) => Promise<void>;
}) {
  const { t } = useTranslation('code');
  const [title, setTitle] = useState(detail.summary.title);
  const [body, setBody] = useState(detail.body);
  const [milestone, setMilestone] = useState(
    detail.milestone ? String(detail.milestone.number) : '',
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(detail.summary.title);
    setBody(detail.body);
    setMilestone(detail.milestone ? String(detail.milestone.number) : '');
  }, [detail.body, detail.milestone, detail.summary.title, open]);

  // The metadata only lists open milestones; a closed one already attached to
  // the issue must remain selectable instead of rendering a blank select.
  const milestoneOptions = useMemo(() => {
    const current = detail.milestone;
    if (current && !milestones.some((entry) => entry.number === current.number)) {
      return [{ number: current.number, title: current.title }, ...milestones];
    }
    return milestones;
  }, [detail.milestone, milestones]);

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent size="lg">
        <DialogHeader className="gap-2.5">
          <div className="flex items-start gap-3">
            <AgentIconTile icon={Pencil} tone="accent" size="md" />
            <div className="min-w-0 flex-1">
              <DialogTitle>{t('code:github.issue.edit')}</DialogTitle>
              <DialogDescription className="mt-1">
                {t('code:github.issue.editDescription')}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-6 pb-5">
          <Label className="flex flex-col gap-1.5 text-[12px] font-medium text-foreground-muted">
            {t('code:github.newPr.fieldTitle')}
            <Input value={title} onChange={(event) => setTitle(event.target.value)} />
          </Label>
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label
              htmlFor="github-issue-edit-milestone"
              className="text-[12px] font-medium text-foreground-muted"
            >
              {t('code:github.issue.milestone')}
            </Label>
            <Select value={milestone} onValueChange={(value) => setMilestone(value)}>
              <SelectTrigger id="github-issue-edit-milestone">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">{t('code:github.filters.anyMilestone')}</SelectItem>
                {milestoneOptions.map((entry) => (
                  <SelectItem key={entry.number} value={String(entry.number)}>
                    {entry.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Label className="flex flex-col gap-1.5 text-[12px] font-medium text-foreground-muted">
            {t('code:github.newIssue.body')}
            <Textarea rows={10} value={body} onChange={(event) => setBody(event.target.value)} />
          </Label>
        </div>
        <DialogFooter>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>
            {t('code:github.cancel')}
          </Button>
          <Button
            size="sm"
            variant="primary"
            loading={busy}
            disabled={!title.trim()}
            onClick={() => {
              setBusy(true);
              void onSubmit({
                title,
                body,
                milestone: milestone ? Number(milestone) : null,
                clearMilestone: !milestone,
              }).finally(() => setBusy(false));
            }}
          >
            {t('code:github.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CloseIssueDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (reason: 'completed' | 'not_planned') => Promise<void>;
}) {
  const { t } = useTranslation('code');
  const [reason, setReason] = useState<'completed' | 'not_planned'>('completed');
  const [busy, setBusy] = useState(false);

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent size="sm">
        <DialogHeader className="gap-2.5">
          <div className="flex items-start gap-3">
            <AgentIconTile icon={XCircle} tone="accent" size="md" />
            <div className="min-w-0 flex-1">
              <DialogTitle>{t('code:github.issue.closeAction')}</DialogTitle>
              <DialogDescription className="mt-1">
                {t('code:github.issue.closeDescription')}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className="px-6 pb-5">
          <SegmentedControl
            size="sm"
            ariaLabel={t('code:github.issue.closeReason')}
            value={reason}
            onChange={(value) => setReason(value as typeof reason)}
            options={[
              { value: 'completed', label: t('code:github.issue.closeCompleted') },
              { value: 'not_planned', label: t('code:github.issue.closeNotPlanned') },
            ]}
          />
        </div>
        <DialogFooter>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>
            {t('code:github.cancel')}
          </Button>
          <Button
            size="sm"
            variant="primary"
            loading={busy}
            onClick={() => {
              setBusy(true);
              void onSubmit(reason).finally(() => setBusy(false));
            }}
          >
            {t('code:github.issue.closeAction')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default GitHubIssueView;
