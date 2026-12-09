import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Ellipsis,
  ExternalLink,
  Folder,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  SquarePen,
  SquareTerminal,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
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
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  SortableList,
  sortableDropClass,
} from '@/components/ui';
import type { SortableListApi } from '@/components/ui';
import { SidebarChromeRow } from '@/components/layout/SidebarChromeRow';
import { api } from '@/lib/api';
import { localeLowerCase } from '@/lib/i18n/format';
import { usePluginUi } from '@/lib/plugins/ui/registry';
import { usePluginUiPrefs } from '@/lib/plugins/ui/prefs';
import { navEntries, openNavTarget } from '@/lib/plugins/ui/nav';
import { Slot, useSlotContributions } from '@/components/plugins/ui/Slot';
import {
  PluginSidebarTabHost,
  PluginSidebarTabStrip,
} from '@/components/plugins/ui/PluginSidebarTabHost';
import { pluginIcon } from '@/lib/plugins/icons';
import { selectConversationStream, useChatStore, useUiStore } from '@/lib/store';
import { filterConversationsForLayout } from '@/lib/conversations';
import type { Conversation, Workspace } from '@/lib/types';
import { cn, compareConversationPosition, copyText } from '@/lib/utils';
import {
  conversationRowActivity,
  conversationRowModel,
  conversationRowStatus,
  conversationRowTime,
  type ConversationRowTurn,
} from '@/components/layout/conversationRowMeta';
import { ConversationRowStatusChip } from '@/components/layout/ConversationRowStatusChip';
import { ConversationSubagents } from '@/components/layout/ConversationSubagents';
import { runningSubagentCount } from '@/components/layout/conversationSubagentRows';
import { useConversationSubagentCount } from '@/components/layout/useConversationSubagentCount';
import { LayoutModeSwitch } from '@/components/layout/LayoutModeSwitch';
import { FamilyAvatar } from '@/components/models/FamilyAvatar';
import { useCompactRailEnabled, useIsCompact } from '@/components/layout/hooks';
import { terminalManager } from './terminalManager';
import { openWorkspaceTerminal } from './terminalOpen';
import { NO_WORKSPACE_KEY, useWorkspaces } from './useWorkspaces';

export interface CodeSidebarProps {
  className?: string;
  /** Present when the sidebar is rendered as an overlay drawer (< 1024px). */
  onClose?: () => void;
}

interface SidebarActionProps {
  icon: ReactNode;
  label: string;
  /** Accessible name; defaults to the visible label. */
  ariaLabel?: string;
  /** Marks the entry as the current page (Skills view). */
  current?: boolean;
  disabled?: boolean;
  trailing?: ReactNode;
  onSelect: () => void;
}

/** Compact Paseo-style action row (PLAN §3.2). */
function SidebarAction({
  icon,
  label,
  ariaLabel,
  current,
  disabled,
  trailing,
  onSelect,
}: SidebarActionProps) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={ariaLabel}
      aria-current={current ? 'page' : undefined}
      disabled={disabled}
      className={cn(
        'mx-3 mt-1 flex h-8 items-center gap-2 rounded-lg px-2 text-[13px]',
        'transition-colors duration-150',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
        'disabled:pointer-events-none disabled:opacity-50',
        current
          ? 'bg-surface-active text-foreground'
          : 'text-foreground-muted hover:bg-surface-hover hover:text-foreground',
      )}
    >
      <span className={cn('shrink-0', current ? 'text-accent' : 'text-foreground-subtle')}>{icon}</span>
      <span className="min-w-0 truncate">{label}</span>
      {trailing ? (
        <span className="ml-auto flex shrink-0 items-center gap-0.5">{trailing}</span>
      ) : null}
    </button>
  );
}

/** Sessions rendered per workspace before the "show more" control (WORKBENCH §3). */
const SESSIONS_PAGE_SIZE = 10;

interface SessionRowProps {
  conversation: Conversation;
  active: boolean;
  /** Chat session explicitly added to the Code layout (docs/goals/chat-code-sessions). */
  shared: boolean;
  sortable: SortableListApi;
  onSelect: () => void;
  onTogglePin: () => void;
  onStartRename: () => void;
  onExport: () => void;
  /** Only meaningful for shared sessions ("Remover do Code"). */
  onRemoveFromCode: () => void;
  onDelete: () => void;
}

/**
 * One real Code session row: title + time above a preview/live-activity line and
 * the persisted turn status. An active turn keeps the "…" trigger subdued until
 * hover; the active row is still marked by its surface and `aria-current`.
 */
function SessionRow({
  conversation,
  active,
  shared,
  sortable,
  onSelect,
  onTogglePin,
  onStartRename,
  onExport,
  onRemoveFromCode,
  onDelete,
}: SessionRowProps) {
  return (
    <Slot
      name="sidebar.conversation.row.frame"
      owner={{ conversation, active }}
    >
      <SessionRowContent
        conversation={conversation}
        active={active}
        shared={shared}
        sortable={sortable}
        onSelect={onSelect}
        onTogglePin={onTogglePin}
        onStartRename={onStartRename}
        onExport={onExport}
        onRemoveFromCode={onRemoveFromCode}
        onDelete={onDelete}
      />
    </Slot>
  );
}

function SessionRowContent({
  conversation,
  active,
  shared,
  sortable,
  onSelect,
  onTogglePin,
  onStartRename,
  onExport,
  onRemoveFromCode,
  onDelete,
}: SessionRowProps) {
  const { t } = useTranslation('code');
  const stream = useChatStore((state) => selectConversationStream(state, conversation.id));
  const pending = useChatStore((state) =>
    Boolean(state.pendingTurnsByConversation[conversation.id]),
  );
  const messages = useChatStore((state) => state.messagesByConversation[conversation.id]);
  // A turn admitted by Rust has no assistant row yet: still show it as starting.
  const turn: ConversationRowTurn | null =
    stream ?? (pending ? { assistantId: '', phase: 'starting' } : null);
  const status = conversationRowStatus(conversation, turn);
  const activity = conversationRowActivity(conversation, turn, messages);
  const model = conversationRowModel(conversation, messages);
  const time = conversationRowTime(conversation.updatedAt);
  const running = turn !== null;
  const liveSubagentCount = runningSubagentCount(stream?.subagents);
  const subagentCount = useConversationSubagentCount(conversation.id, conversation.updatedAt);
  const [subagentsExpanded, setSubagentsExpanded] = useState(false);
  const nestedId = `code-session-subagents-${conversation.id}`;

  return (
    <div
      {...sortable.dropProps(conversation.id)}
      className={cn('group relative', subagentCount === 0 && 'ml-2', sortableDropClass)}
    >
      <div className="relative flex items-center">
        {subagentCount > 0 ? (
          <button
            type="button"
            aria-label={
              subagentsExpanded
                ? t('common:shell.sidebar.collapseSubagents')
                : t('common:shell.sidebar.expandSubagents')
            }
            aria-expanded={subagentsExpanded}
            aria-controls={nestedId}
            onClick={() => setSubagentsExpanded((value) => !value)}
            className={cn(
              'relative flex size-5 shrink-0 items-center justify-center rounded-md text-foreground-subtle',
              'transition-colors hover:bg-surface-hover hover:text-foreground',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
            )}
          >
            {subagentsExpanded ? (
              <ChevronDown className="size-3.5" />
            ) : (
              <ChevronRight className="size-3.5" />
            )}
            {liveSubagentCount > 0 ? (
              <span
                title={t('common:shell.sidebar.runningSubagentsTitle', { count: liveSubagentCount })}
                className="absolute -right-1 -top-1 rounded-full bg-accent-soft px-1 text-[9px] font-medium leading-4 text-accent"
              >
                {liveSubagentCount}
              </span>
            ) : null}
          </button>
        ) : null}
        <button
          type="button"
          {...sortable.itemProps(conversation.id)}
          onClick={onSelect}
          aria-current={active ? 'true' : undefined}
          aria-label={
            shared
              ? t('code:sidebar.session.sharedAria', { title: conversation.title })
              : conversation.title
          }
          title={conversation.title}
          className={cn(
            'flex min-h-[52px] w-full min-w-0 flex-col gap-1 rounded-lg py-1.5 pl-2 pr-2 text-left',
            'transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
            !sortable.disabled && 'cursor-grab active:cursor-grabbing',
            active
              ? 'bg-surface-active text-foreground'
              : 'text-foreground-muted hover:bg-surface-hover hover:text-foreground',
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            {conversation.pinned ? (
              <Pin aria-hidden className="size-3 shrink-0 text-foreground-subtle" strokeWidth={1.75} />
            ) : null}
            <span className="truncate text-xs font-medium">{conversation.title}</span>
            <span className="ml-auto shrink-0 text-[11px] tabular-nums text-foreground-subtle">
              {time}
            </span>
            {shared ? (
              <span
                title={t('code:sidebar.session.sharedTitle')}
                className="flex shrink-0 items-center gap-1 text-foreground-subtle"
              >
                <MessageSquare aria-hidden className="size-3" strokeWidth={1.75} />
                <span className="text-[10px] font-medium leading-none">
                  {t('code:sidebar.session.fromChat')}
                </span>
              </span>
            ) : null}
          </span>
          <span className="flex min-w-0 items-center gap-1.5">
            <FamilyAvatar family={model.family} name={model.name} size={12} title={model.name} />
            <span className="min-w-0 flex-1 truncate text-[11px] text-foreground-muted">
              {activity}
            </span>
            <ConversationRowStatusChip status={status} />
          </span>
        </button>

        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-y-1 right-0 z-0 w-11 rounded-lg bg-linear-to-l to-transparent transition-opacity duration-150',
            'opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100 lg:group-has-[[data-state=open]]:opacity-100',
            active ? 'from-surface-active' : 'from-surface group-hover:from-surface-hover',
          )}
        />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={t('code:sidebar.session.options', { title: conversation.title })}
              onClick={(event) => event.stopPropagation()}
              className={cn(
                'absolute right-1 top-1/2 z-10 flex size-6 -translate-y-1/2 items-center justify-center rounded-md',
                'text-foreground-subtle transition-colors duration-150 hover:bg-surface-active hover:text-foreground',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                'opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100 lg:data-[state=open]:opacity-100',
              )}
            >
              <Ellipsis className={cn('size-4', running && 'hidden lg:block')} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44">
            <DropdownMenuItem
              icon={
                conversation.pinned ? (
                  <PinOff className="size-3.5" />
                ) : (
                  <Pin className="size-3.5" />
                )
              }
              onSelect={onTogglePin}
            >
              {conversation.pinned
                ? t('code:sidebar.session.unpin')
                : t('code:sidebar.session.pin')}
            </DropdownMenuItem>
            <DropdownMenuItem icon={<Pencil className="size-3.5" />} onSelect={onStartRename}>
              {t('code:sidebar.session.rename')}
            </DropdownMenuItem>
            <DropdownMenuItem icon={<Download className="size-3.5" />} onSelect={onExport}>
              {t('code:sidebar.session.export')}
            </DropdownMenuItem>
            {shared ? (
              <DropdownMenuItem icon={<Unlink className="size-3.5" />} onSelect={onRemoveFromCode}>
                {t('code:sidebar.session.removeFromCode')}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="danger" icon={<Trash2 className="size-3.5" />} onSelect={onDelete}>
              {t('code:sidebar.session.delete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {subagentsExpanded && subagentCount > 0 ? (
        <div id={nestedId}>
          <ConversationSubagents conversationId={conversation.id} />
        </div>
      ) : null}
    </div>
  );
}

/** Renders the stored project icon, falling back to the folder/git glyph. */
function WorkspaceIcon({ workspace }: { workspace: Workspace }) {
  const Fallback = workspace.git ? FolderGit2 : Folder;
  if (workspace.icon?.startsWith('data:image/')) {
    return (
      <img
        src={workspace.icon}
        alt=""
        aria-hidden
        className="size-3.5 shrink-0 rounded-[3px] object-contain"
      />
    );
  }
  return <Fallback aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />;
}

interface WorkspaceMenuProps {
  workspace: Workspace;
  onNewSession: () => void;
  onOpenTerminal: () => void;
  onEdit: () => void;
  onOpenExplorer: () => void;
  onCopyPath: () => void;
  onRefresh: () => void;
  onRemove: () => void;
}

/** Menu de contexto de um workspace (WORKBENCH §3): ações reais, sem becos. */
function WorkspaceMenu({
  workspace,
  onNewSession,
  onOpenTerminal,
  onEdit,
  onOpenExplorer,
  onCopyPath,
  onRefresh,
  onRemove,
}: WorkspaceMenuProps) {
  const { t } = useTranslation('code');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t('code:sidebar.workspace.optionsAria', { name: workspace.name })}
          title={t('code:sidebar.workspace.optionsTitle')}
          className={cn(
            'flex size-6 shrink-0 items-center justify-center rounded-md text-foreground-subtle',
            'transition-colors duration-150 hover:bg-surface-active hover:text-foreground',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
            'lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100 lg:data-[state=open]:opacity-100',
          )}
        >
          <Ellipsis aria-hidden className="size-4" strokeWidth={1.75} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        <DropdownMenuLabel className="max-w-48 truncate normal-case tracking-normal text-foreground-muted">
          {workspace.name}
        </DropdownMenuLabel>
        <DropdownMenuItem icon={<SquarePen className="size-4" />} onSelect={onNewSession}>
          {t('code:sidebar.workspace.newSession')}
        </DropdownMenuItem>
        <DropdownMenuItem icon={<SquareTerminal className="size-4" />} onSelect={onOpenTerminal}>
          {t('code:sidebar.workspace.openTerminal')}
        </DropdownMenuItem>
        <DropdownMenuItem icon={<RefreshCw className="size-4" />} onSelect={onRefresh}>
          {t('code:sidebar.workspace.refresh')}
        </DropdownMenuItem>
        <DropdownMenuItem icon={<ExternalLink className="size-4" />} onSelect={onOpenExplorer}>
          {t('code:sidebar.workspace.openExplorer')}
        </DropdownMenuItem>
        <DropdownMenuItem icon={<Copy className="size-4" />} onSelect={onCopyPath}>
          {t('code:sidebar.workspace.copyPath')}
        </DropdownMenuItem>
        <DropdownMenuItem icon={<ImageIcon className="size-4" />} onSelect={onEdit}>
          {t('code:sidebar.workspace.edit')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="danger" icon={<Trash2 className="size-4" />} onSelect={onRemove}>
          {t('code:sidebar.workspace.remove')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface WorkspaceRowProps {
  workspace: Workspace;
  sessions: Conversation[];
  active: boolean;
  expanded: boolean;
  activeConversationId: string | null;
  /** Rows rendered for this workspace before the "show more" control. */
  sessionLimit: number;
  /** Reveals the next page of sessions. */
  onLoadMore: () => void;
  sortable: SortableListApi;
  sessionsDisabled: boolean;
  onReorderSessions: (ids: string[]) => void;
  onToggle: () => void;
  onSelect: () => void;
  onNewSession: () => void;
  onOpenTerminal: () => void;
  onEdit: () => void;
  onOpenExplorer: () => void;
  onCopyPath: () => void;
  onRefresh: () => void;
  onRemove: () => void;
  onOpenConversation: (conversation: Conversation) => void;
  onSessionPin: (conversation: Conversation) => void;
  onSessionRename: (conversation: Conversation) => void;
  onSessionExport: (conversation: Conversation) => void;
  onSessionRemoveFromCode: (conversation: Conversation) => void;
  onSessionDelete: (conversation: Conversation) => void;
}

function WorkspaceRow({
  workspace,
  sessions,
  active,
  expanded,
  activeConversationId,
  sessionLimit,
  onLoadMore,
  sortable,
  sessionsDisabled,
  onReorderSessions,
  onToggle,
  onSelect,
  onNewSession,
  onOpenTerminal,
  onEdit,
  onOpenExplorer,
  onCopyPath,
  onRefresh,
  onRemove,
  onOpenConversation,
  onSessionPin,
  onSessionRename,
  onSessionExport,
  onSessionRemoveFromCode,
  onSessionDelete,
}: WorkspaceRowProps) {
  const { t } = useTranslation('code');
  const branch = workspace.git?.branch;
  const canExpand = sessions.length > 0;
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const sessionsListId = useId();
  const activeIndex = activeConversationId
    ? sessions.findIndex((conversation) => conversation.id === activeConversationId)
    : -1;
  /** The active session is always revealed, even past the current page. */
  const visibleCount = Math.min(sessions.length, Math.max(sessionLimit, activeIndex + 1));
  const visibleSessions = sessions.slice(0, visibleCount);
  const hiddenCount = sessions.length - visibleCount;

  const handleLoadMore = () => {
    onLoadMore();
    // The control unmounts on the last page: keep keyboard focus inside the group.
    if (hiddenCount <= SESSIONS_PAGE_SIZE) toggleRef.current?.focus();
  };

  return (
    <div
      {...sortable.dropProps(workspace.id)}
      className={cn('rounded-lg', sortableDropClass)}
    >
      <div className="group flex h-8 min-w-0 items-center gap-0.5 rounded-lg pr-0.5">
        <button
          ref={toggleRef}
          type="button"
          aria-label={
            canExpand
              ? expanded
                ? t('code:sidebar.workspace.collapse', { name: workspace.name })
                : t('code:sidebar.workspace.expand', { name: workspace.name })
              : t('code:sidebar.workspace.noSessions', { name: workspace.name })
          }
          aria-expanded={canExpand ? expanded : undefined}
          disabled={!canExpand}
          onClick={onToggle}
          className={cn(
            'flex size-6 shrink-0 items-center justify-center rounded-md text-foreground-subtle',
            'transition-colors duration-150 hover:bg-surface-hover hover:text-foreground',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
            'disabled:pointer-events-none disabled:opacity-40',
          )}
        >
          {expanded && canExpand ? (
            <ChevronDown aria-hidden className="size-3.5" strokeWidth={1.75} />
          ) : (
            <ChevronRight aria-hidden className="size-3.5" strokeWidth={1.75} />
          )}
        </button>

        <button
          type="button"
          {...sortable.itemProps(workspace.id)}
          onClick={onSelect}
          aria-current={active ? 'true' : undefined}
          aria-label={workspace.name}
          title={`${workspace.name} — ${workspace.path}`}
          className={cn(
            'flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 text-left text-[13px]',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
            !sortable.disabled && 'cursor-grab active:cursor-grabbing',
            active
              ? 'text-foreground'
              : 'text-foreground-muted hover:bg-surface-hover hover:text-foreground',
          )}
        >
          <WorkspaceIcon workspace={workspace} />
          <span className="min-w-0 truncate font-medium">{workspace.name}</span>
          {branch ? (
            <span className="flex min-w-0 shrink items-center gap-0.5 text-[10.5px] text-foreground-subtle">
              <GitBranch aria-hidden className="size-2.5 shrink-0" strokeWidth={1.75} />
              <span className="max-w-16 truncate">{branch}</span>
              {workspace.git?.dirty ? (
                <span
                  aria-hidden
                  title={t('code:sidebar.workspace.dirty')}
                  className="size-1 shrink-0 rounded-full bg-warning"
                />
              ) : null}
            </span>
          ) : null}
          {workspace.trusted === false ? (
            <span
              title={t('code:sidebar.workspace.untrustedTitle')}
              className="shrink-0 rounded bg-warning-soft px-1 text-[9.5px] font-medium uppercase tracking-wide text-warning"
            >
              {t('code:sidebar.workspace.readOnlyBadge')}
            </span>
          ) : null}
          <span
            aria-hidden
            title={t('code:sidebar.sessions', { count: sessions.length })}
            className="ml-auto shrink-0 text-[10px] tabular-nums text-foreground-subtle"
          >
            {sessions.length}
          </span>
        </button>

        <WorkspaceMenu
          workspace={workspace}
          onNewSession={onNewSession}
          onOpenTerminal={onOpenTerminal}
          onEdit={onEdit}
          onOpenExplorer={onOpenExplorer}
          onCopyPath={onCopyPath}
          onRefresh={onRefresh}
          onRemove={onRemove}
        />
      </div>

      {expanded && canExpand ? (
        <div className="mb-1 mt-0.5">
          <SortableList
            ids={visibleSessions.map((conversation) => conversation.id)}
            label={t('code:sidebar.workspace.sessionsAria', { name: workspace.name })}
            itemLabel={(id) => sessions.find((conversation) => conversation.id === id)?.title ?? id}
            disabled={sessionsDisabled}
            // Rows hidden by the page limit keep their relative order after the
            // reordered window, so the persisted positions never collide.
            onReorder={(ids) =>
              onReorderSessions([
                ...ids,
                ...sessions.slice(visibleSessions.length).map((conversation) => conversation.id),
              ])
            }
          >
            {(sessionSortable) => (
              <div
                ref={sessionSortable.containerRef}
                id={sessionsListId}
                className="flex flex-col gap-0.5"
              >
                {visibleSessions.map((conversation) => (
                  <SessionRow
                    key={conversation.id}
                    conversation={conversation}
                    active={conversation.id === activeConversationId}
                    shared={conversation.codeLinked === true}
                    sortable={sessionSortable}
                    onSelect={() => onOpenConversation(conversation)}
                    onTogglePin={() => onSessionPin(conversation)}
                    onStartRename={() => onSessionRename(conversation)}
                    onExport={() => onSessionExport(conversation)}
                    onRemoveFromCode={() => onSessionRemoveFromCode(conversation)}
                    onDelete={() => onSessionDelete(conversation)}
                  />
                ))}
              </div>
            )}
          </SortableList>
          {hiddenCount > 0 ? (
            <button
              type="button"
              aria-controls={sessionsListId}
              onClick={handleLoadMore}
              className={cn(
                'mt-0.5 flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-left text-[11.5px]',
                'text-foreground-subtle transition-colors duration-150 hover:bg-surface-hover hover:text-foreground',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
              )}
            >
              <ChevronDown aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
              <span className="min-w-0 truncate">
                {t('code:sidebar.workspace.loadMore', { count: hiddenCount })}
              </span>
            </button>
          ) : null}
        </div>
      ) : null}

      {expanded && !canExpand ? (
        <p className="mb-1 ml-6 text-[11px] leading-relaxed text-foreground-subtle">
          {t('code:sidebar.workspace.emptySessions')}
        </p>
      ) : null}
    </div>
  );
}

interface EditWorkspaceDialogProps {
  workspace: Workspace | null;
  name: string;
  iconUrl: string | null;
  busy: boolean;
  onNameChange: (value: string) => void;
  onPickIcon: () => void;
  onRemoveIcon: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}

function EditWorkspaceDialog({
  workspace,
  name,
  iconUrl,
  busy,
  onNameChange,
  onPickIcon,
  onRemoveIcon,
  onCancel,
  onConfirm,
}: EditWorkspaceDialogProps) {
  const { t } = useTranslation('code');
  if (!workspace) return null;
  const hasIcon = Boolean(iconUrl?.startsWith('data:image/'));
  return (
    <Dialog open onOpenChange={(next) => (!next && !busy ? onCancel() : undefined)}>
      <DialogContent size="sm" className="gap-0">
        <DialogHeader>
          <DialogTitle>{t('code:sidebar.editWorkspace.title')}</DialogTitle>
          <DialogDescription>
            {t('code:sidebar.editWorkspace.description')}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 px-6 pb-4">
          <div className="flex items-center gap-3">
            <span
              aria-label={t('code:sidebar.editWorkspace.previewAria')}
              className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-hover"
            >
              {hasIcon ? (
                <img src={iconUrl ?? undefined} alt="" aria-hidden className="size-6 rounded object-contain" />
              ) : (
                <Folder aria-hidden className="size-5 text-foreground-subtle" strokeWidth={1.75} />
              )}
            </span>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={onPickIcon}
              >
                <ImageIcon aria-hidden className="size-4" strokeWidth={1.75} />
                {t('code:sidebar.editWorkspace.chooseIcon')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy || !hasIcon}
                onClick={onRemoveIcon}
              >
                {t('code:sidebar.editWorkspace.removeIcon')}
              </Button>
            </div>
          </div>
          <Input
            autoFocus
            aria-label={t('code:sidebar.editWorkspace.nameAria')}
            value={name}
            disabled={busy}
            onChange={(event) => onNameChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                onConfirm();
              } else if (event.key === 'Escape') {
                event.preventDefault();
                onCancel();
              }
            }}
          />
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
            {t('common:actions.cancel')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={busy || name.trim().length === 0}
            loading={busy}
            onClick={onConfirm}
          >
            {t('common:actions.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Filtros do cabeçalho da lista de workspaces (WORKBENCH §3). */
type WorkspaceFilter = 'all' | 'git' | 'no-git' | 'untrusted' | 'with-sessions' | 'empty';

const WORKSPACE_FILTERS = [
  { id: 'all', labelKey: 'code:sidebar.filters.all' },
  { id: 'git', labelKey: 'code:sidebar.filters.git' },
  { id: 'no-git', labelKey: 'code:sidebar.filters.noGit' },
  { id: 'untrusted', labelKey: 'code:sidebar.filters.untrusted' },
  { id: 'with-sessions', labelKey: 'code:sidebar.filters.withSessions' },
  { id: 'empty', labelKey: 'code:sidebar.filters.empty' },
] as const;

function normalizeSearch(value: string): string {
  return localeLowerCase(value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')).trim();
}

/** Botão de ícone compacto do cabeçalho da seção (32px de área de toque via padding). */
function SectionIconButton({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active ? true : undefined}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex size-6 items-center justify-center rounded-md transition-colors duration-150',
        'text-foreground-subtle hover:bg-surface-hover hover:text-foreground',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
        'disabled:pointer-events-none disabled:opacity-40',
        active && 'bg-surface-hover text-foreground',
      )}
    >
      {children}
    </button>
  );
}

interface RemoveWorkspaceDialogProps {
  workspace: Workspace | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

function RemoveWorkspaceDialog({ workspace, busy, onCancel, onConfirm }: RemoveWorkspaceDialogProps) {
  const { t } = useTranslation('code');
  if (!workspace) return null;
  return (
    <Dialog open onOpenChange={(next) => (!next && !busy ? onCancel() : undefined)}>
      <DialogContent size="sm" className="gap-0">
        <DialogHeader>
          <DialogTitle>{t('code:sidebar.removeWorkspace.title')}</DialogTitle>
          <DialogDescription>
            <Trans
              ns="code"
              i18nKey="sidebar.removeWorkspace.description"
              values={{ path: workspace.path }}
              components={{ path: <span className="font-mono text-[11.5px]" /> }}
            />
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
            {t('common:actions.cancel')}
          </Button>
          <Button variant="danger" size="sm" loading={busy} onClick={onConfirm}>
            {t('code:sidebar.removeWorkspace.remove')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Code layout sidebar (WORKBENCH §3): ações compactas, a seção **Workspaces**
 * real (pastas do backend) com sessões agrupadas por workspace, o grupo
 * "Sem workspace" para sessões da fase 1 e o rodapé existente.
 *
 * Nada de dado falso: vazio/erro/carregando são estados explícitos e as ações
 * só existem quando o backend suporta (abrir pasta, renomear, remover sem
 * apagar a pasta, abrir no Explorer, copiar caminho).
 */
export function CodeSidebar({ className, onClose }: CodeSidebarProps) {
  const { t } = useTranslation('code');
  const conversations = useChatStore((state) => state.conversations);
  const activeId = useChatStore((state) => state.activeId);
  const codeView = useUiStore((state) => state.codeView);
  const setCodeView = useUiStore((state) => state.setCodeView);
  const setSettingsOpen = useUiStore((state) => state.setSettingsOpen);
  const activeWorkspaceId = useUiStore((state) => state.activeWorkspaceId);
  const setActiveWorkspace = useUiStore((state) => state.setActiveWorkspace);
  const pluginPages = useUiStore((state) => state.pluginPages.code);
  const ui = usePluginUi();
  const prefs = usePluginUiPrefs();
  const isCompact = useIsCompact();
  const compactRailEnabled = useCompactRailEnabled();
  const codeNav = useMemo(
    () =>
      navEntries('code', ui.nav, {
        hidden: prefs.navHidden,
        order: prefs.navOrder,
      }),
    [ui.nav, prefs.enabled, prefs.navHidden, prefs.navOrder],
  );
  /** The compact rail already hosts the host entries, so the sidebar drops them there. */
  const visibleCodeNav = useMemo(
    () => (compactRailEnabled ? codeNav.filter((entry) => entry.source !== 'host') : codeNav),
    [codeNav, compactRailEnabled],
  );
  /** Nothing sits above the workspaces section without nav/plugin entries. */
  const hasRowAboveWorkspaces = visibleCodeNav.length > 0;
  /** The rail already owns the settings/layout controls, so the footer collapses to plugins. */
  const footerContributions = useSlotContributions('code.sidebar.footer', { layout: 'code' });
  const showSidebarFooter = !compactRailEnabled || footerContributions.length > 0;

  const {
    workspaces,
    loading: workspacesLoading,
    loaded: workspacesLoaded,
    error: workspacesError,
    reload,
    openFolder,
    startSession,
    edit,
    reorder,
    remove,
    refreshContext,
  } = useWorkspaces();

  const codeWorkspaceCollapsedById = useUiStore((state) => state.codeWorkspaceCollapsedById);
  const codeUnassignedCollapsed = useUiStore((state) => state.codeUnassignedCollapsed);
  const codeSessionPagesByWorkspace = useUiStore((state) => state.codeSessionPagesByWorkspace);
  const [openingFolder, setOpeningFolder] = useState(false);
  const [creatingSession, setCreatingSession] = useState(false);
  const [workspaceQuery, setWorkspaceQuery] = useState('');
  const [workspaceSearchOpen, setWorkspaceSearchOpen] = useState(false);
  const [workspaceFilter, setWorkspaceFilter] = useState<WorkspaceFilter>('all');
  const [editTarget, setEditTarget] = useState<Workspace | null>(null);
  const [editName, setEditName] = useState('');
  const [editIcon, setEditIcon] = useState<string | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<Workspace | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [renameSessionTarget, setRenameSessionTarget] = useState<Conversation | null>(null);
  const [renameSessionValue, setRenameSessionValue] = useState('');
  const [renameSessionBusy, setRenameSessionBusy] = useState(false);
  const [deleteSessionTarget, setDeleteSessionTarget] = useState<Conversation | null>(null);
  const [deleteSessionBusy, setDeleteSessionBusy] = useState(false);

  /* Ações da sessão (mesmo menu das conversas no layout Chat). */
  const handleSessionPin = (conversation: Conversation) => {
    void useChatStore.getState().togglePinned(conversation.id);
  };

  const handleSessionRenameStart = (conversation: Conversation) => {
    setRenameSessionTarget(conversation);
    setRenameSessionValue(conversation.title);
  };

  const handleSessionRenameConfirm = async () => {
    const target = renameSessionTarget;
    const title = renameSessionValue.trim();
    if (!target || !title) return;
    setRenameSessionBusy(true);
    try {
      await useChatStore.getState().renameConversation(target.id, title);
      setRenameSessionTarget(null);
    } finally {
      setRenameSessionBusy(false);
    }
  };

  const handleSessionExport = async (conversation: Conversation) => {
    try {
      const path = await api.exportConversation(conversation.id, 'markdown');
      if (path) toast.success(t('code:sidebar.toast.exportSuccess'), { description: path });
    } catch (error) {
      toast.error(t('code:sidebar.toast.exportError'), { description: String(error) });
    }
  };

  const handleSessionRemoveFromCode = async (conversation: Conversation) => {
    const ok = await useChatStore.getState().setConversationCodeLinked(conversation.id, false);
    if (!ok) {
      toast.error(t('code:sidebar.toast.removeFromCodeError'));
      return;
    }
    await terminalManager.closeConversation(conversation.id);
    toast.success(t('code:sidebar.toast.removeFromCodeSuccess'), {
      description: t('code:sidebar.toast.removeFromCodeDescription'),
    });
  };

  const handleSessionDeleteConfirm = async () => {
    const target = deleteSessionTarget;
    if (!target) return;
    setDeleteSessionBusy(true);
    try {
      await useChatStore.getState().deleteConversation(target.id);
      await terminalManager.closeConversation(target.id);
      setDeleteSessionTarget(null);
    } finally {
      setDeleteSessionBusy(false);
    }
  };

  const handleLoadMoreSessions = (workspaceId: string) => {
    useUiStore.getState().loadMoreCodeSessions(workspaceId);
  };

  const codeConversations = useMemo(
    () => filterConversationsForLayout(conversations, 'code'),
    [conversations],
  );

  const workspaceIds = useMemo(
    () => new Set(workspaces.map((workspace) => workspace.id)),
    [workspaces],
  );

  /** Sessões por workspace + sessões sem workspace (ou de workspace removido). */
  const { sessionsByWorkspace, unassignedSessions } = useMemo(() => {
    const byWorkspace = new Map<string, Conversation[]>();
    const unassigned: Conversation[] = [];
    for (const conversation of codeConversations) {
      const workspaceId = conversation.workspaceId;
      if (workspaceId && workspaceIds.has(workspaceId)) {
        const list = byWorkspace.get(workspaceId) ?? [];
        list.push(conversation);
        byWorkspace.set(workspaceId, list);
      } else {
        unassigned.push(conversation);
      }
    }
    for (const list of byWorkspace.values()) {
      list.sort(compareConversationPosition);
    }
    unassigned.sort(compareConversationPosition);
    return { sessionsByWorkspace: byWorkspace, unassignedSessions: unassigned };
  }, [codeConversations, workspaceIds]);

  /** Pesquisa + filtros reais do cabeçalho "Workspaces" (nome, caminho, branch,
   * título de sessão; com/sem git, não confiáveis, com/sem sessões). */
  const normalizedQuery = normalizeSearch(workspaceQuery);
  const visibleWorkspaces = useMemo(() => {
    const sessionsOf = (workspaceId: string) => sessionsByWorkspace.get(workspaceId) ?? [];
    return workspaces.filter((workspace) => {
      const sessions = sessionsOf(workspace.id);
      if (normalizedQuery) {
        const haystack = [
          workspace.name,
          workspace.path,
          workspace.git?.branch ?? '',
          ...sessions.map((session) => session.title),
        ]
          .map(normalizeSearch)
          .join(' ');
        if (!haystack.includes(normalizedQuery)) return false;
      }
      switch (workspaceFilter) {
        case 'git':
          return workspace.git != null;
        case 'no-git':
          return workspace.git == null;
        case 'untrusted':
          return workspace.trusted === false;
        case 'with-sessions':
          return sessions.length > 0;
        case 'empty':
          return sessions.length === 0;
        default:
          return true;
      }
    });
  }, [workspaces, sessionsByWorkspace, normalizedQuery, workspaceFilter]);

  const visibleUnassignedSessions = useMemo(() => {
    if (!normalizedQuery) return unassignedSessions;
    return unassignedSessions.filter((session) =>
      normalizeSearch(session.title).includes(normalizedQuery),
    );
  }, [unassignedSessions, normalizedQuery]);

  const hasWorkspaceFilters = workspaceFilter !== 'all' || normalizedQuery.length > 0;
  const clearWorkspaceFilters = () => {
    setWorkspaceFilter('all');
    setWorkspaceQuery('');
    setWorkspaceSearchOpen(false);
  };

  const isExpanded = (workspaceId: string) => !codeWorkspaceCollapsedById[workspaceId];

  const toggleWorkspace = (workspaceId: string) => {
    useUiStore.getState().toggleCodeWorkspaceCollapsed(workspaceId);
  };

  const openConversation = (conversation: Conversation) => {
    useUiStore.getState().setCodeView('session');
    void useChatStore.getState().openConversation(conversation.id);
    useUiStore
      .getState()
      .openWorkspaceSession(conversation.workspaceId ?? NO_WORKSPACE_KEY, conversation.id);
    if (isCompact) onClose?.();
  };

  const handleNewAgent = async () => {
    if (creatingSession || openingFolder) return;
    useUiStore.getState().setCodeView('session');
    if (activeWorkspaceId) {
      setCreatingSession(true);
      try {
        await startSession(activeWorkspaceId);
      } finally {
        setCreatingSession(false);
      }
      if (isCompact) onClose?.();
      return;
    }
    // Sem workspace ativo o fluxo honesto é abrir uma pasta (WORKBENCH §8.1).
    setOpeningFolder(true);
    try {
      const workspace = await openFolder();
      if (workspace && isCompact) onClose?.();
    } finally {
      setOpeningFolder(false);
    }
  };

  const handleOpenFolder = async () => {
    if (openingFolder) return;
    setOpeningFolder(true);
    try {
      const workspace = await openFolder();
      if (workspace) {
        useUiStore.getState().setCodeView('session');
        if (isCompact) onClose?.();
      }
    } finally {
      setOpeningFolder(false);
    }
  };

  const handleNewSessionIn = async (workspace: Workspace) => {
    useUiStore.getState().setCodeView('session');
    setActiveWorkspace(workspace.id);
    await startSession(workspace.id);
    if (isCompact) onClose?.();
  };

  /** Starts a session in the "No workspace" scope, regardless of the active workspace. */
  const handleNewUnassignedSession = async () => {
    if (creatingSession || openingFolder) return;
    useUiStore.getState().setCodeView('session');
    useUiStore.getState().setActiveWorkspace(null);
    setCreatingSession(true);
    try {
      const conversationId = await startSession(null);
      if (conversationId) useUiStore.getState().setCodeUnassignedCollapsed(false);
    } finally {
      setCreatingSession(false);
    }
    if (isCompact) onClose?.();
  };

  /**
   * Opens a terminal in the workspace folder without creating a session: the
   * PTY runs in the project path and its tab joins the central tab strip.
   */
  const handleOpenTerminalIn = async (workspace: Workspace) => {
    const terminalId = await openWorkspaceTerminal(workspace.id);
    if (terminalId && isCompact) onClose?.();
  };

  const handleSelectWorkspace = (workspace: Workspace) => {
    setActiveWorkspace(workspace.id);
    if (codeWorkspaceCollapsedById[workspace.id]) toggleWorkspace(workspace.id);
  };

  const handleOpenExplorer = async (workspace: Workspace) => {
    try {
      await api.openWorkspaceInExplorer(workspace.id);
    } catch (error) {
      toast.error(t('code:sidebar.toast.explorerError'), {
        description: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const handleCopyPath = async (workspace: Workspace) => {
    if (await copyText(workspace.path)) toast.success(t('code:sidebar.toast.pathCopied'));
    else toast.error(t('code:sidebar.toast.copyPathError'));
  };

  const handleStartEdit = (workspace: Workspace) => {
    setEditTarget(workspace);
    setEditName(workspace.name);
    setEditIcon(workspace.icon ?? null);
  };

  const handlePickIcon = async () => {
    setEditBusy(true);
    try {
      const picked = await api.pickWorkspaceIcon();
      if (picked) setEditIcon(picked);
    } catch (error) {
      toast.error(t('code:workspaces.toast.iconError'), {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setEditBusy(false);
    }
  };

  const handleConfirmEdit = async () => {
    if (!editTarget || editBusy) return;
    setEditBusy(true);
    try {
      await edit(editTarget, editName, editIcon);
      setEditTarget(null);
    } finally {
      setEditBusy(false);
    }
  };

  const handleConfirmRemove = async () => {
    if (!removeTarget || removeBusy) return;
    setRemoveBusy(true);
    try {
      await remove(removeTarget);
      setRemoveTarget(null);
    } finally {
      setRemoveBusy(false);
    }
  };

  const handleOpenSettings = () => {
    setSettingsOpen(true);
    if (isCompact) onClose?.();
  };

  return (
    <aside
      aria-label={t('code:sidebar.aria')}
      className={cn('flex h-full w-full min-w-0 flex-col bg-surface', className)}
    >
      {compactRailEnabled ? null : <SidebarChromeRow onClose={onClose} />}

      <Slot name="code.sidebar.header" owner={{ layout: 'code' }} />
      <Slot name="sidebar.nav.before" owner={{ layout: 'code' }} />
      {visibleCodeNav.map(
        (entry) => {
          const Icon = pluginIcon(entry.icon);
          const current =
            entry.source === 'plugin'
              ? pluginPages?.pluginId === entry.pluginId && pluginPages.pageId === entry.page
              : !pluginPages && codeView === entry.page;
          return (
            <SidebarAction
              key={entry.key}
              icon={<Icon className="size-4" />}
              label={entry.title}
              ariaLabel={entry.ariaLabel ?? entry.title}
              current={current}
              onSelect={() => {
                openNavTarget(entry);
                if (isCompact) onClose?.();
              }}
            />
          );
        },
      )}
      <Slot name="sidebar.nav.after" owner={{ layout: 'code' }} />
      <PluginSidebarTabStrip layout="code" />
      <PluginSidebarTabHost layout="code" />

      <div
        className={cn(
          'flex min-h-0 flex-1 flex-col overflow-hidden',
          // Without nav/plugin entries above there is nothing to separate from.
          hasRowAboveWorkspaces && 'mt-2',
        )}
      >
        <section
          aria-labelledby="code-workspaces-heading"
          className={cn(
            'flex min-h-0 flex-1 flex-col pr-2 pb-1',
            // With nav/plugin entries above the divider separates them from the header;
            // without them the header keeps the same 8px inset as the compact rail.
            hasRowAboveWorkspaces ? 'border-t border-border pt-3' : 'pt-2',
          )}
        >
          <div className="flex items-center justify-between gap-1 pl-2">
            <h2
              id="code-workspaces-heading"
              className="text-[11px] font-medium tracking-tight text-foreground-subtle"
            >
              {t('code:sidebar.workspacesHeading')}
            </h2>
            <div className="flex items-center gap-0.5">
              <SectionIconButton
                label={t('code:sidebar.newSession')}
                disabled={creatingSession || openingFolder}
                onClick={() => void handleNewAgent()}
              >
                {creatingSession || openingFolder ? (
                  <Loader2
                    aria-hidden
                    className="size-3.5 animate-spin motion-reduce:animate-none"
                    strokeWidth={1.75}
                  />
                ) : (
                  <SquarePen aria-hidden className="size-3.5" strokeWidth={1.75} />
                )}
              </SectionIconButton>
              <SectionIconButton
                label={t('code:sidebar.searchWorkspaces')}
                active={workspaceSearchOpen || normalizedQuery.length > 0}
                onClick={() => {
                  if (workspaceSearchOpen) {
                    setWorkspaceSearchOpen(false);
                    setWorkspaceQuery('');
                  } else {
                    setWorkspaceSearchOpen(true);
                  }
                }}
              >
                <Search aria-hidden className="size-3.5" strokeWidth={1.75} />
              </SectionIconButton>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={t('code:sidebar.filter')}
                    title={t('code:sidebar.filter')}
                    aria-pressed={workspaceFilter !== 'all' ? true : undefined}
                    className={cn(
                      'flex size-6 items-center justify-center rounded-md transition-colors duration-150',
                      'text-foreground-subtle hover:bg-surface-hover hover:text-foreground',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                      workspaceFilter !== 'all' && 'bg-surface-hover text-foreground',
                    )}
                  >
                    <SlidersHorizontal aria-hidden className="size-3.5" strokeWidth={1.75} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-44">
                  <DropdownMenuLabel>{t('code:sidebar.filter')}</DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    value={workspaceFilter}
                    onValueChange={(value) => setWorkspaceFilter(value as WorkspaceFilter)}
                  >
                    {WORKSPACE_FILTERS.map((filter) => (
                      <DropdownMenuRadioItem key={filter.id} value={filter.id}>
                        {t(filter.labelKey)}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                  {hasWorkspaceFilters ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem icon={<X className="size-4" />} onSelect={clearWorkspaceFilters}>
                        {t('code:sidebar.clearFilters')}
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
              <SectionIconButton
                label={t('code:sidebar.addWorkspace')}
                disabled={openingFolder}
                onClick={() => void handleOpenFolder()}
              >
                <FolderPlus aria-hidden className="size-3.5" strokeWidth={1.75} />
              </SectionIconButton>
            </div>
          </div>

          {workspaceSearchOpen ? (
            <div className="relative mt-1.5">
              <Input
                autoFocus
                value={workspaceQuery}
                onChange={(event) => setWorkspaceQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    setWorkspaceQuery('');
                    setWorkspaceSearchOpen(false);
                  }
                }}
                aria-label={t('code:sidebar.searchAria')}
                placeholder={t('code:sidebar.searchPlaceholder')}
                className="h-7 rounded-md pr-7 text-[12px]"
              />
              {workspaceQuery ? (
                <button
                  type="button"
                  aria-label={t('code:sidebar.clearSearch')}
                  onClick={() => setWorkspaceQuery('')}
                  className="absolute right-1.5 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded text-foreground-subtle hover:text-foreground"
                >
                  <X aria-hidden className="size-3.5" />
                </button>
              ) : null}
            </div>
          ) : null}

          {hasWorkspaceFilters ? (
            <p className="mt-1 px-1 text-[10.5px] tabular-nums text-foreground-subtle">
              {t('code:sidebar.count', { visible: visibleWorkspaces.length, total: workspaces.length })}
            </p>
          ) : null}

          <div className="scrollbar-none mt-1 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2">
            {workspacesLoading && !workspacesLoaded ? (
              <div
                role="status"
                aria-label={t('code:sidebar.loading')}
                className="flex flex-col gap-2 px-1 py-2"
              >
                {[0, 1].map((index) => (
                  <div
                    key={index}
                    className="h-8 animate-pulse rounded-lg bg-surface-hover motion-reduce:animate-none"
                  />
                ))}
              </div>
            ) : workspacesError ? (
              <div role="alert" className="px-1 py-2">
                <p className="text-[12px] leading-relaxed text-danger">
                  {t('code:sidebar.loadError')}
                </p>
                <p className="mt-1 break-words text-[11px] leading-relaxed text-foreground-subtle">
                  {workspacesError}
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-2"
                  leftIcon={<RefreshCw className="size-3.5" />}
                  onClick={() => void reload()}
                >
                  {t('common:actions.retry')}
                </Button>
              </div>
            ) : workspaces.length === 0 ? (
              <div className="px-1 py-2">
                <p className="text-[12.5px] font-medium text-foreground-muted">
                  {t('code:sidebar.empty.title')}
                </p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-foreground-subtle">
                  {t('code:sidebar.empty.description')}
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-2"
                  disabled={openingFolder}
                  loading={openingFolder}
                  leftIcon={<FolderOpen className="size-3.5" />}
                  onClick={() => void handleOpenFolder()}
                >
                  {t('code:sidebar.openFolderCta')}
                </Button>
              </div>
            ) : visibleWorkspaces.length === 0 ? (
              <div className="px-1 py-2">
                <p className="text-[12.5px] font-medium text-foreground-muted">
                  {t('code:sidebar.noResults.title')}
                </p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-foreground-subtle">
                  {t('code:sidebar.noResults.description')}
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-2"
                  leftIcon={<X className="size-3.5" />}
                  onClick={clearWorkspaceFilters}
                >
                  {t('code:sidebar.clearFilters')}
                </Button>
              </div>
            ) : (
              <SortableList
                ids={visibleWorkspaces.map((workspace) => workspace.id)}
                label={t('code:sidebar.workspacesHeading')}
                itemLabel={(id) => workspaces.find((workspace) => workspace.id === id)?.name ?? id}
                disabled={hasWorkspaceFilters}
                onReorder={(ids) => void reorder(ids)}
              >
                {(sortable) => (
                  <div ref={sortable.containerRef} className="flex flex-col gap-0.5">
                    {visibleWorkspaces.map((workspace) => (
                      <WorkspaceRow
                        key={workspace.id}
                        workspace={workspace}
                        sessions={sessionsByWorkspace.get(workspace.id) ?? []}
                        active={workspace.id === activeWorkspaceId}
                        expanded={isExpanded(workspace.id)}
                        activeConversationId={activeId}
                        sessionLimit={
                          normalizedQuery
                            ? Number.POSITIVE_INFINITY
                            : (codeSessionPagesByWorkspace[workspace.id] ?? 1) * SESSIONS_PAGE_SIZE
                        }
                        onLoadMore={() => handleLoadMoreSessions(workspace.id)}
                        sortable={sortable}
                        sessionsDisabled={hasWorkspaceFilters}
                        onReorderSessions={(ids) =>
                          void useChatStore.getState().reorderConversations(ids)
                        }
                        onToggle={() => toggleWorkspace(workspace.id)}
                        onSelect={() => handleSelectWorkspace(workspace)}
                        onNewSession={() => void handleNewSessionIn(workspace)}
                        onOpenTerminal={() => void handleOpenTerminalIn(workspace)}
                        onEdit={() => handleStartEdit(workspace)}
                        onOpenExplorer={() => void handleOpenExplorer(workspace)}
                        onCopyPath={() => void handleCopyPath(workspace)}
                        onRefresh={() => void refreshContext(workspace.id)}
                        onRemove={() => setRemoveTarget(workspace)}
                        onOpenConversation={openConversation}
                        onSessionPin={handleSessionPin}
                        onSessionRename={handleSessionRenameStart}
                        onSessionExport={(conversation) => void handleSessionExport(conversation)}
                        onSessionRemoveFromCode={(conversation) =>
                          void handleSessionRemoveFromCode(conversation)
                        }
                        onSessionDelete={setDeleteSessionTarget}
                      />
                    ))}
                  </div>
                )}
              </SortableList>
            )}
          </div>
        </section>

        {visibleUnassignedSessions.length > 0 ? (
          <section
            aria-labelledby="code-unassigned-heading"
            className="shrink-0 pr-2 pb-1 pt-2"
          >
            <div className="flex h-7 min-w-0 items-center gap-0.5">
              <button
                type="button"
                aria-label={
                  codeUnassignedCollapsed
                    ? t('code:sidebar.expandUnassigned')
                    : t('code:sidebar.collapseUnassigned')
                }
                aria-expanded={!codeUnassignedCollapsed}
                aria-controls="code-unassigned-sessions"
                onClick={() =>
                  useUiStore.getState().setCodeUnassignedCollapsed(!codeUnassignedCollapsed)
                }
                className={cn(
                  'flex size-6 shrink-0 items-center justify-center rounded-md text-foreground-subtle',
                  'transition-colors duration-150 hover:bg-surface-hover hover:text-foreground',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                )}
              >
                {codeUnassignedCollapsed ? (
                  <ChevronRight aria-hidden className="size-3.5" strokeWidth={1.75} />
                ) : (
                  <ChevronDown aria-hidden className="size-3.5" strokeWidth={1.75} />
                )}
              </button>
              <h2
                id="code-unassigned-heading"
                className="min-w-0 flex-1 truncate text-[11px] font-medium tracking-tight text-foreground-subtle"
              >
                {t('code:sidebar.unassigned')}
              </h2>
              <SectionIconButton
                label={t('code:sidebar.newUnassignedSession')}
                disabled={creatingSession || openingFolder}
                onClick={() => void handleNewUnassignedSession()}
              >
                <Plus aria-hidden className="size-3.5" strokeWidth={1.75} />
              </SectionIconButton>
            </div>
            <div
              id="code-unassigned-sessions"
              hidden={codeUnassignedCollapsed}
              className="scrollbar-none mt-1 max-h-44 overflow-y-auto overscroll-contain pb-1"
            >
              <SortableList
                ids={visibleUnassignedSessions.map((conversation) => conversation.id)}
                label={t('code:sidebar.unassigned')}
                itemLabel={(id) =>
                  visibleUnassignedSessions.find((conversation) => conversation.id === id)?.title ?? id
                }
                disabled={normalizedQuery.length > 0}
                onReorder={(ids) => void useChatStore.getState().reorderConversations(ids)}
              >
                {(sortable) => (
                  <div ref={sortable.containerRef} className="flex flex-col gap-0.5">
                    {visibleUnassignedSessions.map((conversation) => (
                      <SessionRow
                        key={conversation.id}
                        conversation={conversation}
                        active={conversation.id === activeId}
                        shared={conversation.codeLinked === true}
                        sortable={sortable}
                        onSelect={() => openConversation(conversation)}
                        onTogglePin={() => handleSessionPin(conversation)}
                        onStartRename={() => handleSessionRenameStart(conversation)}
                        onExport={() => void handleSessionExport(conversation)}
                        onRemoveFromCode={() => void handleSessionRemoveFromCode(conversation)}
                        onDelete={() => setDeleteSessionTarget(conversation)}
                      />
                    ))}
                  </div>
                )}
              </SortableList>
            </div>
          </section>
        ) : null}
      </div>

      {showSidebarFooter ? (
        <div className="border-t border-border px-2 py-2">
          {compactRailEnabled ? null : (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleOpenSettings}
                className={cn(
                  'flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-[13px] text-foreground-muted',
                  'transition-colors duration-150 hover:bg-surface-hover hover:text-foreground',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                )}
              >
                <Settings className="size-4" />
                <span className="truncate">{t('code:sidebar.settings')}</span>
              </button>
              <LayoutModeSwitch onSelect={onClose} />
            </div>
          )}
          <Slot name="code.sidebar.footer" owner={{ layout: 'code' }} />
        </div>
      ) : null}

      <EditWorkspaceDialog
        workspace={editTarget}
        name={editName}
        iconUrl={editIcon}
        busy={editBusy}
        onNameChange={setEditName}
        onPickIcon={() => void handlePickIcon()}
        onRemoveIcon={() => setEditIcon(null)}
        onCancel={() => !editBusy && setEditTarget(null)}
        onConfirm={() => void handleConfirmEdit()}
      />
      <RemoveWorkspaceDialog
        workspace={removeTarget}
        busy={removeBusy}
        onCancel={() => !removeBusy && setRemoveTarget(null)}
        onConfirm={() => void handleConfirmRemove()}
      />
      <Dialog
        open={renameSessionTarget !== null}
        onOpenChange={(open) => {
          if (!open && !renameSessionBusy) setRenameSessionTarget(null);
        }}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{t('code:sidebar.renameSession.title')}</DialogTitle>
          </DialogHeader>
          <div className="px-6 py-2">
            <Input
              autoFocus
              value={renameSessionValue}
              onChange={(event) => setRenameSessionValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void handleSessionRenameConfirm();
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  if (!renameSessionBusy) setRenameSessionTarget(null);
                }
              }}
              aria-label={t('code:sidebar.renameSession.aria')}
              placeholder={t('code:sidebar.renameSession.placeholder')}
            />
          </div>
          <DialogFooter>
            <Button
              variant="ghost"
              size="sm"
              disabled={renameSessionBusy}
              onClick={() => setRenameSessionTarget(null)}
            >
              {t('common:actions.cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={renameSessionBusy || renameSessionValue.trim().length === 0}
              loading={renameSessionBusy}
              onClick={() => void handleSessionRenameConfirm()}
            >
              {t('common:actions.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={deleteSessionTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleteSessionBusy) setDeleteSessionTarget(null);
        }}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{t('code:sidebar.deleteSession.title')}</DialogTitle>
          </DialogHeader>
          <DialogDescription className="px-6 pb-4">
            {deleteSessionTarget
              ? t('code:sidebar.deleteSession.description', { title: deleteSessionTarget.title })
              : t('code:sidebar.deleteSession.descriptionNoTitle')}
          </DialogDescription>
          <DialogFooter>
            <Button
              variant="ghost"
              size="sm"
              disabled={deleteSessionBusy}
              onClick={() => setDeleteSessionTarget(null)}
            >
              {t('common:actions.cancel')}
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleteSessionBusy}
              onClick={() => void handleSessionDeleteConfirm()}
            >
              {t('common:actions.delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </aside>
  );
}

export default CodeSidebar;
