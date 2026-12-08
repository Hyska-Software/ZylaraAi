/**
 * Aba central de **histórico de commits** do layout Code (estilo Zed).
 *
 * Lista os commits do workspace (`git_log`) e, ao abrir um commit, mostra
 * metadados + a lista de arquivos com o **diff completo** por arquivo
 * (`git_commit_detail`, com syntax highlight do `DiffView`). A navegação
 * lista ↔ commit fica no `uiStore` (`codeCommitsTab`), então fechar e reabrir
 * a aba não perde o commit selecionado na mesma sessão.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  ChevronDown,
  CircleAlert,
  Clock,
  Copy,
  FileDiff,
  Filter,
  GitBranch,
  GitBranchPlus,
  History,
  List,
  Network,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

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
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  Input,
  SegmentedControl,
  Spinner,
  Tooltip,
} from '@/components/ui';
import { api } from '@/lib/api';
import { buildGitGraph } from '@/lib/gitGraph';
import { t } from '@/lib/i18n';
import { formatDate as formatIntlDate } from '@/lib/i18n/format';
import type {
  WorkspaceCommitDetail,
  WorkspaceCommitFile,
  WorkspaceGitBranches,
  WorkspaceGitGraphCommit,
} from '@/lib/types';
import { cn, copyText } from '@/lib/utils';
import { CommitGraphView } from './CommitGraphView';
import { DiffView } from './DiffView';

export interface CodeCommitsTabTarget {
  workspaceId: string;
  /** `null` mostra a lista; um hash mostra o commit. */
  revision: string | null;
}

export interface CodeCommitHistoryViewProps {
  target: CodeCommitsTabTarget;
  /** Abre a lista (`null`) ou um commit. */
  onSelect: (revision: string | null) => void;
  className?: string;
}

const STATUS_STYLES: Record<string, string> = {
  A: 'text-success',
  M: 'text-warning',
  D: 'text-danger',
  R: 'text-accent',
  C: 'text-accent',
  T: 'text-foreground-subtle',
};

function statusLabel(status: string): string {
  switch (status) {
    case 'A':
      return t('code:commits.status.A');
    case 'M':
      return t('code:commits.status.M');
    case 'D':
      return t('code:commits.status.D');
    case 'R':
      return t('code:commits.status.R');
    case 'C':
      return t('code:commits.status.C');
    case 'T':
      return t('code:commits.status.T');
    default:
      return status;
  }
}

function describeError(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error.trim()) return error;
  return fallback;
}

function shortHash(hash: string): string {
  return hash.slice(0, 7);
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return formatIntlDate(date, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Presentational commit list; data and filters live in `CodeCommitHistoryView`. */
function CommitList({
  commits,
  onSelect,
  selectedHash,
}: {
  commits: WorkspaceGitGraphCommit[];
  onSelect: (revision: string) => void;
  selectedHash?: string | null;
}) {
  const { t: translate } = useTranslation('code');
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <ul role="list" aria-label={translate('code:commits.listAria')} className="divide-y divide-border">
        {commits.map((commit) => (
          <li key={commit.hash}>
            <button
              type="button"
              onClick={() => onSelect(commit.hash)}
              title={commit.subject}
              className={cn(
                'flex w-full min-w-0 flex-col gap-0.5 px-3 py-2 text-left transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40',
                selectedHash === commit.hash && 'bg-surface-hover',
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="shrink-0 font-mono text-[11px] text-accent">{shortHash(commit.hash)}</span>
                <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-foreground">
                  {commit.subject}
                </span>
                {commit.refs.map((ref, index) => (
                  <Badge key={`${ref}-${index}`} size="sm" title={ref}>
                    {ref}
                  </Badge>
                ))}
              </span>
              <span className="flex min-w-0 items-center gap-2 text-[11px] text-foreground-subtle">
                <span className="truncate">{commit.author}</span>
                {commit.date ? (
                  <>
                    <span aria-hidden>·</span>
                    <span className="shrink-0">{formatDate(commit.date)}</span>
                  </>
                ) : null}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export type CommitHistoryViewMode = 'list' | 'graph';
export const ALL_REFS = '__all__';
const HEAD_REF = 'HEAD';

interface HistoryToolbarProps {
  query: string;
  onQueryChange: (value: string) => void;
  authors: string[];
  selectedAuthors: string[];
  onAuthorsChange: (value: string[]) => void;
  branches: WorkspaceGitBranches | null;
  revision: string | null;
  onRevisionChange: (value: string | null) => void;
  mergesOnly: boolean;
  onMergesOnlyChange: (value: boolean) => void;
  view: CommitHistoryViewMode;
  onViewChange: (value: CommitHistoryViewMode) => void;
  onRefresh: () => void;
  refreshing: boolean;
}

/** Search, filters, refresh and List/Graph switch for the history tab. */
function HistoryToolbar({
  query,
  onQueryChange,
  authors,
  selectedAuthors,
  onAuthorsChange,
  branches,
  revision,
  onRevisionChange,
  mergesOnly,
  onMergesOnlyChange,
  view,
  onViewChange,
  onRefresh,
  refreshing,
}: HistoryToolbarProps) {
  const { t: translate } = useTranslation('code');

  return (
    <div
      role="toolbar"
      aria-label={translate('code:commits.toolbarAria')}
      className="flex h-9 shrink-0 items-center gap-1.5 border-b border-border px-3"
    >
      <div className="relative shrink-0">
        <Search
          aria-hidden
          className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-foreground-subtle"
          strokeWidth={1.75}
        />
        <Input
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={translate('code:commits.searchPlaceholder')}
          aria-label={translate('code:commits.searchAria')}
          spellCheck={false}
          autoComplete="off"
          className="h-7 w-52 rounded-lg pl-7 pr-7 text-[11.5px]"
        />
        {query ? (
          <button
            type="button"
            aria-label={translate('code:commits.clearSearch')}
            onClick={() => onQueryChange('')}
            className="absolute right-0.5 top-0.5 flex size-6 items-center justify-center rounded text-foreground-subtle hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <X aria-hidden className="size-3" strokeWidth={1.75} />
          </button>
        ) : null}
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            aria-label={translate('code:commits.filterAria')}
            title={translate('code:commits.filterAria')}
            leftIcon={<Filter aria-hidden className="size-3.5" strokeWidth={1.75} />}
            className="h-7 shrink-0 px-2 text-[11.5px]"
          >
            {translate('code:commits.filterAuthorTitle')}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuLabel>{translate('code:commits.filterAuthorTitle')}</DropdownMenuLabel>
          {authors.length === 0 ? (
            <DropdownMenuCheckboxItem checked={false} disabled>
              {translate('code:commits.filterAllAuthors')}
            </DropdownMenuCheckboxItem>
          ) : (
            authors.map((author) => (
              <DropdownMenuCheckboxItem
                key={author}
                checked={selectedAuthors.includes(author)}
                onCheckedChange={(checked) =>
                  onAuthorsChange(
                    checked
                      ? [...selectedAuthors, author]
                      : selectedAuthors.filter((selected) => selected !== author),
                  )
                }
              >
                {author}
              </DropdownMenuCheckboxItem>
            ))
          )}
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem checked={mergesOnly} onCheckedChange={onMergesOnlyChange}>
            {translate('code:commits.filterMergesOnly')}
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            aria-label={translate('code:commits.filterRefTitle')}
            title={translate('code:commits.filterRefTitle')}
            leftIcon={<GitBranch aria-hidden className="size-3.5" strokeWidth={1.75} />}
            className="h-7 max-w-44 shrink-0 px-2 text-[11.5px]"
          >
            <span className="truncate">{revision === ALL_REFS ? translate('code:commits.filterAllBranches') : revision ?? translate('code:commits.filterAllRefs')}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuLabel>{translate('code:commits.filterRefTitle')}</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={revision ?? HEAD_REF}
            onValueChange={(value) => onRevisionChange(value === HEAD_REF ? null : value)}
          >
            <DropdownMenuRadioItem value={HEAD_REF}>
              {translate('code:commits.filterAllRefs')}
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value={ALL_REFS}>
              {translate('code:commits.filterAllBranches')}
            </DropdownMenuRadioItem>
            {(branches?.all ?? []).slice(0, 20).map((branch) => (
              <DropdownMenuRadioItem key={branch.name} value={branch.name}>
                {branch.name}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      <Tooltip content={translate('code:commits.refresh')} side="bottom">
        <IconButton label={translate('code:commits.refresh')} size="sm" loading={refreshing} onClick={onRefresh}>
          <RefreshCw aria-hidden className="size-3.5" strokeWidth={1.75} />
        </IconButton>
      </Tooltip>

      <SegmentedControl
        ariaLabel={translate('code:commits.viewAria')}
        size="sm"
        value={view}
        onChange={(value) => onViewChange(value as CommitHistoryViewMode)}
        options={[
          {
            value: 'list',
            label: (
              <span className="inline-flex items-center gap-1">
                <List aria-hidden className="size-3.5" strokeWidth={1.75} />
                {translate('code:commits.viewList')}
              </span>
            ),
          },
          {
            value: 'graph',
            label: (
              <span className="inline-flex items-center gap-1">
                <Network aria-hidden className="size-3.5" strokeWidth={1.75} />
                {translate('code:commits.viewGraph')}
              </span>
            ),
          },
        ]}
        className="ml-auto shrink-0"
      />
    </div>
  );
}

/** Arquivo alterado no commit, com o patch completo expansível. */
function CommitFileSection({
  file,
  expanded,
  onToggle,
}: {
  file: WorkspaceCommitFile;
  expanded: boolean;
  onToggle: () => void;
}) {
  const { t: translate } = useTranslation('code');
  const title =
    file.oldPath && file.oldPath !== file.path
      ? `${file.oldPath} → ${file.path}`
      : file.path;
  const status = statusLabel(file.status);
  const statusClass = STATUS_STYLES[file.status] ?? 'text-foreground-subtle';
  return (
    <section aria-label={translate('code:commits.fileAria', { path: file.path })} className="border-b border-border">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggle}
        className="flex h-9 w-full min-w-0 items-center gap-2 px-3 text-left transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
      >
        <ChevronDown
          aria-hidden
          className={cn(
            'size-3.5 shrink-0 text-foreground-subtle transition-transform duration-150 motion-reduce:transition-none',
            !expanded && '-rotate-90',
          )}
          strokeWidth={1.75}
        />
        <span aria-hidden className={cn('shrink-0 font-mono text-[11px] font-semibold', statusClass)}>
          {file.status}
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-foreground" title={title}>
          {title}
        </span>
        {file.binary ? (
          <Badge tone="neutral" size="sm" className="shrink-0">
            {translate('code:commits.binaryBadge')}
          </Badge>
        ) : (
          <span className="shrink-0 text-[11px] tabular-nums">
            <span className="text-success">+{file.added}</span>{' '}
            <span className="text-danger">−{file.removed}</span>
          </span>
        )}
      </button>
      {expanded ? (
        <div className="h-72 min-h-0 border-t border-border">
          {file.binary ? (
            <p className="px-4 py-6 text-center text-[12px] text-foreground-muted">
              {translate('code:commits.binaryDiff')}
            </p>
          ) : (
            <DiffView path={file.path} diff={file.diff} className="h-full" />
          )}
        </div>
      ) : null}
      <span className="sr-only">{status}</span>
    </section>
  );
}

/** Creates a local branch at the selected commit without rewriting history. */
function CreateBranchDialog({
  open,
  onOpenChange,
  workspaceId,
  revision,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  revision: string;
  onCreated?: (name: string) => void;
}) {
  const { t: translate } = useTranslation('code');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setName('');
      setBusy(false);
    }
  }, [open]);

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      await api.gitCreateBranch(workspaceId, trimmed, revision);
      toast.success(translate('code:commits.branchSuccess', { name: trimmed }));
      onCreated?.(trimmed);
      onOpenChange(false);
    } catch {
      toast.error(translate('code:commits.branchError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!busy ? onOpenChange(next) : undefined)}>
      <DialogContent size="sm">
        <DialogHeader className="gap-1.5 pr-12">
          <DialogTitle>{translate('code:commits.branchDialogTitle')}</DialogTitle>
          <DialogDescription>
            {translate('code:commits.branchDialogDescription', { hash: shortHash(revision) })}
          </DialogDescription>
        </DialogHeader>
        <div className="px-6 pb-2">
          <label htmlFor="commit-branch-name" className="mb-1.5 block text-[12px] font-medium text-foreground-muted">
            {translate('code:commits.branchNameLabel')}
          </label>
          <Input
            id="commit-branch-name"
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={translate('code:commits.branchNamePlaceholder')}
            spellCheck={false}
            autoComplete="off"
            onKeyDown={(event) => {
              if (event.key === 'Enter') void submit();
            }}
          />
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>
            {translate('code:commits.branchCancel')}
          </Button>
          <Button variant="primary" size="sm" loading={busy} disabled={!name.trim()} onClick={() => void submit()}>
            {translate('code:commits.branchCreate')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Tela do commit selecionado: metadados + arquivos + diffs completos. */
function CommitDetail({
  workspaceId,
  revision,
  onBack,
}: {
  workspaceId: string;
  revision: string;
  onBack: () => void;
}) {
  const { t: translate } = useTranslation('code');
  const [detail, setDetail] = useState<WorkspaceCommitDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [branchDialogOpen, setBranchDialogOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.gitCommitDetail(workspaceId, revision);
      setDetail(result);
      // O primeiro arquivo já vem aberto (como no Zed); o resto sob demanda.
      setExpanded(new Set(result?.files[0] ? [result.files[0].path] : []));
    } catch (loadError) {
      setError(describeError(loadError, translate('code:commits.loadDetailError')));
      setDetail(null);
    } finally {
      setLoading(false);
    }
  }, [workspaceId, revision]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !detail) {
    return (
      <div role="status" aria-label={translate('code:commits.loadingDetail')} className="flex flex-1 items-center justify-center gap-2 text-[12px] text-foreground-muted">
        <Spinner size="sm" /> {translate('code:commits.loadingDetailText')}
      </div>
    );
  }

  if (error) {
    return (
      <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-8 text-center">
        <span className="flex size-9 items-center justify-center rounded-xl bg-danger-soft text-danger">
          <CircleAlert aria-hidden className="size-4" strokeWidth={1.75} />
        </span>
        <p className="text-[12.5px] font-medium text-foreground">{translate('code:commits.detailErrorTitle')}</p>
        <p className="max-w-80 text-[12px] leading-relaxed text-foreground-muted">{error}</p>
        <div className="mt-1 flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => void load()} leftIcon={<RefreshCw className="size-3.5" />}>
            {translate('common:actions.retry')}
          </Button>
          <Button variant="ghost" size="sm" onClick={onBack}>
            {translate('code:commits.backToCommits')}
          </Button>
        </div>
      </div>
    );
  }

  if (!detail) return null;

  const allExpanded = detail.files.length > 0 && detail.files.every((file) => expanded.has(file.path));
  const toggleAll = () => {
    setExpanded(allExpanded ? new Set() : new Set(detail.files.map((file) => file.path)));
  };

  return (
    <div
      role="region"
      aria-label={translate('code:commits.detailAria')}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
    >
      <div className="border-b border-border bg-surface px-3 py-2">
        <div className="flex items-center gap-1">
          <IconButton label={translate('code:commits.backToCommits')} size="sm" onClick={onBack}>
            <ArrowLeft aria-hidden className="size-4" strokeWidth={1.75} />
          </IconButton>
          <h3 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-foreground" title={detail.subject}>
            {detail.subject}
          </h3>
          <span className="shrink-0 font-mono text-[11px] text-accent" title={detail.hash}>
            {shortHash(detail.hash)}
          </span>
          <Tooltip content={translate('code:commits.copySha')} side="bottom">
            <IconButton
              label={translate('code:commits.copySha')}
              size="sm"
              onClick={() => {
                void copyText(detail.hash).then((copied) => {
                  if (copied) toast.success(translate('code:commits.shaCopied'));
                  else toast.error(translate('code:commits.shaCopyError'));
                });
              }}
            >
              <Copy aria-hidden className="size-3.5" />
            </IconButton>
          </Tooltip>
          <Tooltip content={translate('code:commits.openDiff')} side="bottom">
            <IconButton
              label={translate('code:commits.openDiff')}
              size="sm"
              disabled={detail.files.length === 0}
              onClick={() => setExpanded(new Set(detail.files.map((file) => file.path)))}
            >
              <FileDiff aria-hidden className="size-3.5" strokeWidth={1.75} />
            </IconButton>
          </Tooltip>
          <Tooltip content={translate('code:commits.createBranch')} side="bottom">
            <IconButton
              label={translate('code:commits.createBranch')}
              size="sm"
              onClick={() => setBranchDialogOpen(true)}
            >
              <GitBranchPlus aria-hidden className="size-3.5" strokeWidth={1.75} />
            </IconButton>
          </Tooltip>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 pl-1 text-[11px] text-foreground-subtle">
          <span className="truncate text-foreground-muted">
            {detail.author}
            {detail.email ? ` · ${detail.email}` : ''}
          </span>
          {detail.date ? (
            <span className="inline-flex items-center gap-1">
              <Clock aria-hidden className="size-3" />
              {formatDate(detail.date)}
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1">
            <FileDiff aria-hidden className="size-3" />
            {translate('code:commits.files', { count: detail.files.length })}
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto h-6 px-1.5 text-[11px]"
            onClick={toggleAll}
          >
            {allExpanded ? translate('code:commits.collapseDiffs') : translate('code:commits.expandDiffs')}
          </Button>
        </div>
        {detail.body ? (
          // Mensagem longa tem rolagem própria para nunca empurrar os arquivos
          // para fora da área visível do commit.
          <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap break-words px-1 py-1 text-[11.5px] leading-relaxed text-foreground-muted">
            {detail.body}
          </p>
        ) : null}
        {detail.truncated ? (
          <p role="note" className="mt-1 rounded-md bg-warning-soft px-2 py-1 text-[11px] text-warning">
            {translate('code:commits.truncated')}
          </p>
        ) : null}
      </div>
      <div>
        {detail.files.length === 0 ? (
          <p className="px-4 py-6 text-center text-[12px] text-foreground-muted">
            {translate('code:commits.noFiles')}
          </p>
        ) : (
          detail.files.map((file) => (
            <CommitFileSection
              key={file.path}
              file={file}
              expanded={expanded.has(file.path)}
              onToggle={() =>
                setExpanded((current) => {
                  const next = new Set(current);
                  if (next.has(file.path)) next.delete(file.path);
                  else next.add(file.path);
                  return next;
                })
              }
            />
          ))
        )}
      </div>
      <CreateBranchDialog
        open={branchDialogOpen}
        onOpenChange={setBranchDialogOpen}
        workspaceId={workspaceId}
        revision={revision}
      />
    </div>
  );
}

/** Aba central do histórico de commits: lista/grafo ↔ commit completo. */
export function CodeCommitHistoryView({ target, onSelect, className }: CodeCommitHistoryViewProps) {
  const { t: translate } = useTranslation('code');
  const [commits, setCommits] = useState<WorkspaceGitGraphCommit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [branches, setBranches] = useState<WorkspaceGitBranches | null>(null);
  const [query, setQuery] = useState('');
  const [authors, setAuthors] = useState<string[]>([]);
  const [revision, setRevision] = useState<string | null>(ALL_REFS);
  const [mergesOnly, setMergesOnly] = useState(false);
  const [view, setView] = useState<CommitHistoryViewMode>('list');

  const load = useCallback(async () => {
    if (target.revision) return;
    setLoading(true);
    setError(null);
    try {
      const list = await api.gitLogGraph(target.workspaceId, revision, 100);
      setCommits(Array.isArray(list) ? list : []);
    } catch (loadError) {
      setError(describeError(loadError, t('code:commits.loadListError')));
      setCommits([]);
    } finally {
      setLoading(false);
    }
  }, [revision, target.revision, target.workspaceId]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  useEffect(() => {
    let cancelled = false;
    api
      .gitBranches(target.workspaceId)
      .then((list) => {
        if (!cancelled) setBranches(list);
      })
      .catch(() => {
        if (!cancelled) setBranches(null);
      });
    return () => {
      cancelled = true;
    };
  }, [target.workspaceId]);

  const availableAuthors = useMemo(
    () => Array.from(new Set(commits.map((commit) => commit.author))).filter(Boolean),
    [commits],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return commits.filter((commit) => {
      if (needle && !`${commit.subject} ${commit.author} ${commit.hash}`.toLowerCase().includes(needle)) {
        return false;
      }
      if (authors.length > 0 && !authors.includes(commit.author)) return false;
      if (mergesOnly && commit.parents.length < 2) return false;
      return true;
    });
  }, [authors, commits, mergesOnly, query]);

  const layout = useMemo(() => buildGitGraph(filtered), [filtered]);

  let body;
  if (loading && commits.length === 0) {
    body = (
      <div role="status" aria-label={translate('code:commits.loadingList')} className="flex flex-1 items-center justify-center gap-2 text-[12px] text-foreground-muted">
        <Spinner size="sm" /> {translate('code:commits.loadingListText')}
      </div>
    );
  } else if (error) {
    body = (
      <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-8 text-center">
        <span className="flex size-9 items-center justify-center rounded-xl bg-danger-soft text-danger">
          <CircleAlert aria-hidden className="size-4" strokeWidth={1.75} />
        </span>
        <p className="text-[12.5px] font-medium text-foreground">{translate('code:commits.errorTitle')}</p>
        <p className="max-w-80 text-[12px] leading-relaxed text-foreground-muted">{error}</p>
        <Button variant="secondary" size="sm" onClick={() => setReloadKey((key) => key + 1)} leftIcon={<RefreshCw className="size-3.5" />}>
          {translate('common:actions.retry')}
        </Button>
      </div>
    );
  } else if (commits.length === 0) {
    body = (
      <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-6 py-8 text-center">
        <History aria-hidden className="size-5 text-foreground-subtle" strokeWidth={1.75} />
        <p className="text-[12.5px] font-medium text-foreground">{translate('code:commits.empty.title')}</p>
        <p className="max-w-72 text-[12px] leading-relaxed text-foreground-muted">
          {translate('code:commits.empty.description')}
        </p>
      </div>
    );
  } else if (filtered.length === 0) {
    body = (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-8 text-center">
        <Filter aria-hidden className="size-5 text-foreground-subtle" strokeWidth={1.75} />
        <p className="text-[12.5px] font-medium text-foreground">{translate('code:commits.filterNoResults')}</p>
      </div>
    );
  } else if (view === 'graph') {
    body = (
      <CommitGraphView
        rows={layout.rows}
        laneCount={layout.laneCount}
        onSelect={(hash) => onSelect(hash)}
      />
    );
  } else {
    body = <CommitList commits={filtered} onSelect={(hash) => onSelect(hash)} />;
  }

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col', className)}>
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border px-3">
        <History aria-hidden className="size-3.5 shrink-0 text-foreground-subtle" strokeWidth={1.75} />
        <span className="min-w-0 flex-1 truncate text-[12px] text-foreground-muted">
          {translate('code:commits.header')}
        </span>
        <span className="inline-flex items-center gap-1 text-[11px] text-foreground-subtle">
          <GitBranch aria-hidden className="size-3" />
          {target.revision
            ? shortHash(target.revision)
            : revision === ALL_REFS
              ? translate('code:commits.filterAllBranches')
              : revision ?? translate('code:commits.filterAllRefs')}
        </span>
      </div>
      {target.revision ? (
        <CommitDetail
          workspaceId={target.workspaceId}
          revision={target.revision}
          onBack={() => onSelect(null)}
        />
      ) : (
        <>
          <HistoryToolbar
            query={query}
            onQueryChange={setQuery}
            authors={availableAuthors}
            selectedAuthors={authors}
            onAuthorsChange={setAuthors}
            branches={branches}
            revision={revision}
            onRevisionChange={setRevision}
            mergesOnly={mergesOnly}
            onMergesOnlyChange={setMergesOnly}
            view={view}
            onViewChange={setView}
            onRefresh={() => setReloadKey((key) => key + 1)}
            refreshing={loading}
          />
          {body}
        </>
      )}
    </div>
  );
}

export default CodeCommitHistoryView;
