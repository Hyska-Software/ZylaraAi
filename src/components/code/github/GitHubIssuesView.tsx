/**
 * Issues tab: filterable, paginated list of the repository issues.
 *
 * Each row opens its own center tab (`openCodeIssue`), mirroring the file and
 * pull request tabs.
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  CircleCheck,
  CircleDot,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  UserRound,
  UserRoundCheck,
} from 'lucide-react';
import { toast } from 'sonner';

import { AgentIconTile } from '@/components/agents/AgentSurfaces';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuCheckboxItem,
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
  Textarea,
} from '@/components/ui';
import { api } from '@/lib/api';
import {
  describeGitHubError,
  gitHubListKey,
  useGitHubStore,
  useUiStore,
  type CodeIssuesTab,
} from '@/lib/store';
import type { GitHubIssueFilter, GitHubIssueSummary, GitHubItemState } from '@/lib/types';
import { cn } from '@/lib/utils';
import {
  GitHubConnectDialog,
  GitHubEmptyState,
  GitHubErrorState,
  GitHubLabelChips,
  GitHubLoading,
  IssueStatusBadge,
  formatGitHubDate,
  useDebouncedValue,
  useGitHubFocusRefresh,
} from './GitHubShared';

export interface GitHubIssuesViewProps {
  tab: CodeIssuesTab;
  className?: string;
}

export function GitHubIssuesView({ tab, className }: GitHubIssuesViewProps) {
  const { t } = useTranslation('code');
  const workspaceId = tab.workspaceId;
  const connection = useGitHubStore((state) => state.connections[workspaceId]);
  const account = useGitHubStore((state) => state.account);
  const meta = useGitHubStore((state) => state.metas[workspaceId]?.data ?? null);
  const loadConnection = useGitHubStore((state) => state.loadConnection);
  const loadIssues = useGitHubStore((state) => state.loadIssues);
  const loadMeta = useGitHubStore((state) => state.loadMeta);
  const invalidateLists = useGitHubStore((state) => state.invalidateLists);
  const cacheEpoch = useGitHubStore((state) => state.cacheEpoch);
  const openIssue = useUiStore((state) => state.openCodeIssue);

  const [stateFilter, setStateFilter] = useState<GitHubItemState>('open');
  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput, 350);
  const [mine, setMine] = useState(false);
  const [assignedToMe, setAssignedToMe] = useState(false);
  const [label, setLabel] = useState('');
  const [milestone, setMilestone] = useState('');
  const [reason, setReason] = useState('');
  const [sort, setSort] = useState('created');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const labels = meta?.labels ?? [];
  const milestones = meta?.milestones ?? [];

  const filter = useMemo<GitHubIssueFilter>(
    () => ({
      state: stateFilter,
      search: search.trim() ? search.trim() : undefined,
      author: mine ? '@me' : undefined,
      assignee: assignedToMe ? '@me' : undefined,
      label: label || undefined,
      milestone: milestone || undefined,
      milestoneTitle: milestone
        ? milestones.find((entry) => String(entry.number) === milestone)?.title
        : undefined,
      stateReason: reason ? (reason as 'completed' | 'not_planned') : undefined,
      sort,
      page,
      perPage: 30,
    }),
    [stateFilter, search, mine, assignedToMe, label, milestone, milestones, reason, sort, page],
  );
  const listKey = gitHubListKey(workspaceId, filter);
  const list = useGitHubStore((state) => state.issues[listKey]);

  const ready = Boolean(connection?.data?.repo) && !connection?.data?.message;
  const connectionLoading = Boolean(connection?.loading) && !connection?.data;
  const connectionMessage = connection?.error ?? connection?.data?.message ?? null;
  const needsConnect = Boolean(connection?.data) && !connection.data?.account.authenticated;
  const connectionRetry =
    connection?.error || connection?.data?.account.authenticated
      ? () => void loadConnection(workspaceId, { refresh: true })
      : () => setConnectOpen(true);

  useEffect(() => {
    void loadConnection(workspaceId);
  }, [loadConnection, workspaceId]);

  useEffect(() => {
    if (!ready) return;
    void loadMeta(workspaceId);
  }, [cacheEpoch, loadMeta, ready, workspaceId]);

  useEffect(() => {
    if (!ready) return;
    void loadIssues(workspaceId, filter);
    // `filter` is encoded in `listKey`; the key is the real dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheEpoch, loadIssues, workspaceId, listKey, ready]);

  // Back from another window: refresh silently (throttled inside the hook).
  useGitHubFocusRefresh(true, () => {
    void loadIssues(workspaceId, filter, { refresh: true });
  });

  const items = list?.data?.items ?? [];
  const repo = connection?.data?.repo ?? null;
  const login = connection?.data?.account.login ?? account.data?.login ?? null;
  const awaitingList = !connection || connectionLoading || (ready && !list);

  return (
    <section
      className={cn('flex min-h-0 flex-1 flex-col bg-background', className)}
      aria-label={t('code:github.issues.title')}
    >
      <div className="shrink-0 px-4 pt-3">
        <header className="ui-card flex flex-wrap items-center gap-3 rounded-2xl bg-surface px-3.5 py-3">
          <AgentIconTile icon={CircleDot} tone="accent" size="md" className="size-9" />
          <div className="flex min-w-0 flex-1 flex-col">
            <p className="truncate text-[13px] font-semibold text-foreground">
              {t('code:github.issues.title')}
            </p>
            <p className="truncate text-[11px] text-foreground-subtle">
              {repo ? repo.fullName : t('code:github.repoUnknown')}
              {login ? ` · ${login}` : ''}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <IconButton
              label={t('code:github.refresh')}
              size="sm"
              variant="ghost"
              loading={list?.loading ?? false}
              onClick={() => void loadIssues(workspaceId, filter, { refresh: true })}
            >
              <RefreshCw aria-hidden className="size-4" strokeWidth={1.75} />
            </IconButton>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<Plus aria-hidden className="size-3.5" strokeWidth={2} />}
              disabled={!ready}
              onClick={() => setCreateOpen(true)}
            >
              {t('code:github.issues.new')}
            </Button>
          </div>
        </header>
      </div>

      {connectionMessage || needsConnect ? (
        <div className="shrink-0 px-4 pt-2">
          <GitHubErrorState
            message={connectionMessage ?? t('code:github.connect.requiredDescription')}
            onRetry={connectionRetry}
          />
        </div>
      ) : null}

      <div className="shrink-0 px-4 pt-2">
        <div className="ui-card flex flex-wrap items-center gap-2 rounded-2xl bg-surface px-3 py-2.5">
          <SegmentedControl
            size="sm"
            ariaLabel={t('code:github.filters.state')}
            value={stateFilter}
            onChange={(value) => {
              setPage(1);
              setStateFilter(value as GitHubItemState);
              if (value === 'open') setReason('');
            }}
            options={[
              { value: 'open', label: t('code:github.filters.open') },
              { value: 'closed', label: t('code:github.filters.closed') },
              { value: 'all', label: t('code:github.filters.all') },
            ]}
          />
          <div className="relative min-w-36 flex-1">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-foreground-subtle"
              strokeWidth={1.75}
            />
            <Input
              value={searchInput}
              className="h-8 pl-8 text-[12px]"
              placeholder={t('code:github.filters.searchPlaceholder')}
              aria-label={t('code:github.filters.searchPlaceholder')}
              onChange={(event) => {
                setPage(1);
                setSearchInput(event.target.value);
              }}
            />
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="sm"
                variant={label ? 'subtle' : 'ghost'}
                className="h-8 max-w-40 rounded-full px-2.5 text-[11px]"
                rightIcon={<ChevronDown aria-hidden className="size-3.5" strokeWidth={1.75} />}
              >
                <span className="truncate">{label || t('code:github.filters.label')}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-72 min-w-52 overflow-y-auto">
              <DropdownMenuLabel>{t('code:github.filters.label')}</DropdownMenuLabel>
              <DropdownMenuItem
                onSelect={() => {
                  setPage(1);
                  setLabel('');
                }}
              >
                {t('code:github.filters.anyLabel')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {labels.map((entry) => (
                <DropdownMenuCheckboxItem
                  key={entry.name}
                  checked={label === entry.name}
                  onSelect={(event) => event.preventDefault()}
                  onCheckedChange={() => {
                    setPage(1);
                    setLabel((current) => (current === entry.name ? '' : entry.name));
                  }}
                >
                  {entry.name}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Select
            value={milestone}
            onValueChange={(value) => {
              setPage(1);
              setMilestone(value);
            }}
          >
            <SelectTrigger
              size="sm"
              aria-label={t('code:github.filters.milestone')}
              className="w-auto max-w-40 rounded-full text-[11px]"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">{t('code:github.filters.anyMilestone')}</SelectItem>
              {milestones.map((entry) => (
                <SelectItem key={entry.number} value={String(entry.number)}>
                  {entry.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={sort}
            onValueChange={(value) => {
              setPage(1);
              setSort(value);
            }}
          >
            <SelectTrigger
              size="sm"
              aria-label={t('code:github.filters.sort')}
              className="w-auto rounded-full text-[11px]"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="created">{t('code:github.filters.sortCreated')}</SelectItem>
              <SelectItem value="updated">{t('code:github.filters.sortUpdated')}</SelectItem>
              <SelectItem value="comments">{t('code:github.filters.sortComments')}</SelectItem>
            </SelectContent>
          </Select>
          {stateFilter !== 'open' ? (
            <Select
              value={reason}
              onValueChange={(value) => {
                setPage(1);
                setReason(value);
              }}
            >
              <SelectTrigger
                size="sm"
                aria-label={t('code:github.filters.closeReason')}
                className="w-auto rounded-full text-[11px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">{t('code:github.filters.closeReason')}</SelectItem>
                <SelectItem value="completed">{t('code:github.filters.reasonCompleted')}</SelectItem>
                <SelectItem value="not_planned">
                  {t('code:github.filters.reasonNotPlanned')}
                </SelectItem>
              </SelectContent>
            </Select>
          ) : null}
          <Button
            size="sm"
            variant={mine ? 'subtle' : 'ghost'}
            className="h-8 rounded-full px-2.5 text-[11px]"
            leftIcon={<UserRound aria-hidden className="size-3.5" strokeWidth={1.75} />}
            aria-pressed={mine}
            onClick={() => {
              setPage(1);
              setMine((value) => !value);
            }}
          >
            {t('code:github.filters.mine')}
          </Button>
          <Button
            size="sm"
            variant={assignedToMe ? 'subtle' : 'ghost'}
            className="h-8 rounded-full px-2.5 text-[11px]"
            leftIcon={<UserRoundCheck aria-hidden className="size-3.5" strokeWidth={1.75} />}
            aria-pressed={assignedToMe}
            onClick={() => {
              setPage(1);
              setAssignedToMe((value) => !value);
            }}
          >
            {t('code:github.filters.assignedToMe')}
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {awaitingList || (list?.loading && !list.data) ? (
          <GitHubLoading label={t('code:github.loading')} />
        ) : list?.error ? (
          <GitHubErrorState
            message={list.error}
            onRetry={() => void loadIssues(workspaceId, filter, { refresh: true })}
          />
        ) : items.length === 0 ? (
          <GitHubEmptyState
            icon="issue"
            title={t('code:github.issues.emptyTitle')}
            description={t('code:github.issues.emptyDescription')}
          />
        ) : (
          <ul className="flex flex-col gap-2">
            {items.map((issue) => {
              const open = issue.state === 'open';
              return (
                <li
                  key={issue.number}
                  className="ui-card agent-reveal agent-lift group rounded-2xl bg-surface transition-colors hover:bg-surface-hover/80 focus-within:bg-surface-hover/60"
                >
                  <button
                    type="button"
                    onClick={() =>
                      openIssue({ workspaceId, number: issue.number, title: issue.title })
                    }
                    className="flex w-full min-w-0 items-start gap-3 rounded-2xl p-3.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
                  >
                    <AgentIconTile
                      icon={open ? CircleDot : CircleCheck}
                      tone={open ? 'success' : 'accent'}
                      size="md"
                      className="size-9"
                    />
                    <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <span className="flex min-w-0 flex-wrap items-center gap-2">
                        <IssueStatusBadge issue={issue} />
                        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-foreground transition-colors group-hover:text-accent">
                          {issue.title}
                        </span>
                        <span className="shrink-0 text-[11px] tabular-nums text-foreground-subtle">
                          #{issue.number}
                        </span>
                      </span>
                      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-foreground-muted">
                        <span className="truncate">{issue.author.login}</span>
                        {issue.assignees.length ? (
                          <span className="inline-flex min-w-0 items-center gap-1">
                            <UserRound aria-hidden className="size-3" strokeWidth={1.75} />
                            <span className="truncate">
                              {issue.assignees.map((user) => user.login).join(', ')}
                            </span>
                          </span>
                        ) : null}
                        {issue.milestone ? <span className="truncate">{issue.milestone}</span> : null}
                        {issue.comments > 0 ? (
                          <span className="inline-flex shrink-0 items-center gap-1">
                            <MessageSquare aria-hidden className="size-3" strokeWidth={1.75} />
                            <span className="tabular-nums">{issue.comments}</span>
                          </span>
                        ) : null}
                        <span className="ml-auto shrink-0 text-foreground-subtle">
                          {formatGitHubDate(issue.updatedAt)}
                        </span>
                      </span>
                      <GitHubLabelChips labels={issue.labels} max={4} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-border/60 px-4 py-2 text-[11px] text-foreground-muted">
        <span>{t('code:github.pagination.page', { page })}</span>
        <span className="flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            className="h-7 rounded-full px-2.5 text-[11px]"
            disabled={page <= 1 || (list?.loading ?? false)}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
          >
            {t('code:github.pagination.previous')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 rounded-full px-2.5 text-[11px]"
            disabled={!list?.data?.hasNext || (list?.loading ?? false)}
            onClick={() => setPage((value) => value + 1)}
          >
            {t('code:github.pagination.next')}
          </Button>
        </span>
      </footer>

      <GitHubConnectDialog
        open={connectOpen}
        workspaceId={workspaceId}
        onOpenChange={(open) => {
          setConnectOpen(open);
          if (!open) void loadConnection(workspaceId, { refresh: true });
        }}
      />
      <GitHubNewIssueDialog
        open={createOpen}
        workspaceId={workspaceId}
        labels={labels.map((entry) => entry.name)}
        assignees={(meta?.users ?? []).map((user) => user.login)}
        milestones={milestones}
        onOpenChange={setCreateOpen}
        onCreated={(number, title) => {
          invalidateLists(workspaceId);
          void loadIssues(workspaceId, filter, { refresh: true });
          openIssue({ workspaceId, number, title });
        }}
      />
    </section>
  );
}

export interface GitHubNewIssueDialogProps {
  open: boolean;
  workspaceId: string;
  labels: string[];
  assignees: string[];
  milestones: { number: number; title: string }[];
  onOpenChange: (open: boolean) => void;
  onCreated: (number: number, title: string) => void;
}

/** Create flow: title, Markdown body, labels, assignees and milestone. */
export function GitHubNewIssueDialog({
  open,
  workspaceId,
  labels,
  assignees,
  milestones,
  onOpenChange,
  onCreated,
}: GitHubNewIssueDialogProps) {
  const { t } = useTranslation('code');
  const invalidateLists = useGitHubStore((state) => state.invalidateLists);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [selectedLabels, setSelectedLabels] = useState<string[]>([]);
  const [selectedAssignees, setSelectedAssignees] = useState<string[]>([]);
  const [milestone, setMilestone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
  }, [open]);

  const submit = async () => {
    if (busy || !title.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api.githubCreateIssue(workspaceId, {
        title: title.trim(),
        body: body.trim() ? body : null,
        labels: selectedLabels,
        assignees: selectedAssignees,
        milestone: milestone ? Number(milestone) : null,
      });
      toast.success(t('code:github.newIssue.success', { number: created.number }));
      invalidateLists(workspaceId);
      setTitle('');
      setBody('');
      setSelectedLabels([]);
      setSelectedAssignees([]);
      setMilestone('');
      onOpenChange(false);
      onCreated(created.number, created.title);
    } catch (cause) {
      const message = describeGitHubError(cause, t('code:github.newIssue.error'));
      setError(message);
      toast.error(t('code:github.newIssue.error'), { description: message });
    } finally {
      setBusy(false);
    }
  };

  const toggle = (list: string[], value: string) =>
    list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value];

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent size="lg">
        <DialogHeader className="gap-2.5">
          <div className="flex items-start gap-3">
            <AgentIconTile icon={CircleDot} tone="accent" size="md" />
            <div className="min-w-0 flex-1">
              <DialogTitle>{t('code:github.newIssue.title')}</DialogTitle>
              <DialogDescription className="mt-1">
                {t('code:github.newIssue.description')}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-6 pb-5">
          <Label className="flex flex-col gap-1.5 text-[12px] font-medium text-foreground-muted">
            {t('code:github.newPr.fieldTitle')}
            <Input
              value={title}
              maxLength={256}
              aria-label={t('code:github.newPr.fieldTitle')}
              placeholder={t('code:github.newPr.titlePlaceholder')}
              onChange={(event) => setTitle(event.target.value)}
            />
          </Label>
          <Label className="flex flex-col gap-1.5 text-[12px] font-medium text-foreground-muted">
            {t('code:github.newIssue.body')}
            <Textarea
              value={body}
              rows={8}
              aria-label={t('code:github.newIssue.body')}
              placeholder={t('code:github.newIssue.bodyPlaceholder')}
              onChange={(event) => setBody(event.target.value)}
            />
          </Label>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="text-[12px] font-medium text-foreground-muted">
                {t('code:github.newIssue.labels')}
              </span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-9 w-full justify-between px-3"
                    rightIcon={<ChevronDown aria-hidden className="size-3.5" strokeWidth={1.75} />}
                  >
                    <span className="truncate">
                      {selectedLabels.length
                        ? t('code:github.newIssue.labelsCount', { count: selectedLabels.length })
                        : t('code:github.newIssue.labels')}
                    </span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="max-h-72 min-w-52 overflow-y-auto">
                  <DropdownMenuLabel>{t('code:github.newIssue.labels')}</DropdownMenuLabel>
                  {labels.length === 0 ? (
                    <DropdownMenuItem disabled>{t('code:github.emptyOptions')}</DropdownMenuItem>
                  ) : (
                    labels.map((entry) => (
                      <DropdownMenuCheckboxItem
                        key={entry}
                        checked={selectedLabels.includes(entry)}
                        onSelect={(event) => event.preventDefault()}
                        onCheckedChange={() => setSelectedLabels((list) => toggle(list, entry))}
                      >
                        {entry}
                      </DropdownMenuCheckboxItem>
                    ))
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="text-[12px] font-medium text-foreground-muted">
                {t('code:github.newIssue.assignees')}
              </span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-9 w-full justify-between px-3"
                    rightIcon={<ChevronDown aria-hidden className="size-3.5" strokeWidth={1.75} />}
                  >
                    <span className="truncate">
                      {selectedAssignees.length
                        ? t('code:github.newIssue.assigneesCount', {
                            count: selectedAssignees.length,
                          })
                        : t('code:github.newIssue.assignees')}
                    </span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="max-h-72 min-w-52 overflow-y-auto">
                  <DropdownMenuLabel>{t('code:github.newIssue.assignees')}</DropdownMenuLabel>
                  {assignees.length === 0 ? (
                    <DropdownMenuItem disabled>{t('code:github.emptyOptions')}</DropdownMenuItem>
                  ) : (
                    assignees.map((entry) => (
                      <DropdownMenuCheckboxItem
                        key={entry}
                        checked={selectedAssignees.includes(entry)}
                        onSelect={(event) => event.preventDefault()}
                        onCheckedChange={() => setSelectedAssignees((list) => toggle(list, entry))}
                      >
                        {entry}
                      </DropdownMenuCheckboxItem>
                    ))
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label
              htmlFor="github-issue-milestone"
              className="text-[12px] font-medium text-foreground-muted"
            >
              {t('code:github.issue.milestone')}
            </Label>
            <Select value={milestone} onValueChange={(value) => setMilestone(value)}>
              <SelectTrigger id="github-issue-milestone">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">{t('code:github.filters.anyMilestone')}</SelectItem>
                {milestones.map((entry) => (
                  <SelectItem key={entry.number} value={String(entry.number)}>
                    {entry.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {error ? <GitHubErrorState message={error} /> : null}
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
            onClick={() => void submit()}
          >
            {t('code:github.newIssue.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default GitHubIssuesView;
