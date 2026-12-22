import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  ChevronRight,
  Code,
  Download,
  Ellipsis,
  MessageSquare,
  Pencil,
  Pin,
  PinOff,
  Search,
  SquarePen,
  Trash,
  Unlink,
} from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { filterConversationsForLayout } from '@/lib/conversations';
import { usePluginUi } from '@/lib/plugins/ui/registry';
import { usePluginUiPrefs } from '@/lib/plugins/ui/prefs';
import { navEntries, openNavTarget } from '@/lib/plugins/ui/nav';
import { SidebarNavItem } from './SidebarNavItem';
import {
  conversationRowActivity,
  conversationRowModel,
  conversationRowStatus,
  conversationRowTime,
} from './conversationRowMeta';
import { ConversationSubagents } from './ConversationSubagents';
import { runningSubagentCount } from './conversationSubagentRows';
import { useConversationSubagentCount } from './useConversationSubagentCount';
import { PluginSlot } from '@/components/plugins/PluginHosts';
import { Slot } from '@/components/plugins/ui/Slot';
import { ComponentSlot } from '@/components/plugins/ui/Slot';
import type { PluginComponent } from '@/lib/plugins/ui/types';
import {
  PluginSidebarTabHost,
  PluginSidebarTabStrip,
} from '@/components/plugins/ui/PluginSidebarTabHost';
import { useChatStore, useUiStore } from '@/lib/store';
import type { Conversation } from '@/lib/types';
import { cn, groupConversations, modKey } from '@/lib/utils';
import { SidebarChromeRow } from './SidebarChromeRow';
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  Kbd,
  SortableList,
  sortableDropClass,
} from '@/components/ui';
import type { SortableListApi } from '@/components/ui';
import { useIsCompact } from './hooks';
import { SidebarSessionRow } from './SidebarSessionRow';
import {
  SidebarBody,
  SidebarEmptyState,
  SidebarFooter,
  SidebarSectionHeader,
} from './SidebarPrimitives';
import {
  SIDEBAR_ASIDE_CLASS,
  SIDEBAR_CHROME_CLASS,
  SIDEBAR_CTA_CLASS,
  SIDEBAR_MENU_TRIGGER_CLASS,
  SIDEBAR_NAV_CLASS,
  SIDEBAR_NAV_ICON_CLASS,
  SIDEBAR_SCROLLER_CLASS,
} from './sidebarStyles';

export interface SidebarProps {
  className?: string;
  /** Present when the sidebar is rendered as an overlay drawer (< 1024px). */
  onClose?: () => void;
}

interface ConversationRowProps {
  conversation: Conversation;
  active: boolean;
  renaming: boolean;
  renameValue: string;
  sortable: SortableListApi;
  onSelect: () => void;
  onStartRename: () => void;
  onRenameValueChange: (value: string) => void;
  onCommitRename: () => void;
  onCancelRename: () => void;
  onTogglePin: () => void;
  /** Shares the Chat session with the Code layout (or removes that link). */
  onToggleCodeLink: () => void;
  onExport: () => void;
  onDelete: () => void;
  expanded: boolean;
  onToggleExpanded: () => void;
}

function ConversationRow({
  conversation,
  active,
  renaming,
  renameValue,
  sortable,
  onSelect,
  onStartRename,
  onRenameValueChange,
  onCommitRename,
  onCancelRename,
  onTogglePin,
  onToggleCodeLink,
  onExport,
  onDelete,
  expanded,
  onToggleExpanded,
}: ConversationRowProps) {
  const { t } = useTranslation('common');
  const turn = useChatStore((state) => state.streamsByConversation[conversation.id] ?? null);
  const messages = useChatStore((state) => state.messagesByConversation[conversation.id]);
  const status = conversationRowStatus(conversation, turn);
  const activity = conversationRowActivity(conversation, turn, messages);
  const model = conversationRowModel(conversation, messages);
  const time = conversationRowTime(conversation.updatedAt);
  const liveSubagentCount = runningSubagentCount(turn?.subagents);
  const subagentCount = useConversationSubagentCount(conversation.id, conversation.updatedAt);
  if (renaming) {
    return (
      <div
        {...sortable.dropProps(conversation.id)}
        className={cn('relative flex items-center rounded-2xl px-2 py-1', sortableDropClass)}
      >
        <input
          autoFocus
          value={renameValue}
          onChange={(event) => onRenameValueChange(event.target.value)}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={onCommitRename}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              event.stopPropagation();
              onCommitRename();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              onCancelRename();
            }
          }}
          aria-label={t('shell.sidebar.renameAria')}
          className={cn(
            'h-9 w-full min-w-0 rounded-xl bg-surface-raised px-2.5 text-[13px] text-foreground outline-none',
            'ring-1 ring-inset ring-border focus:ring-2 focus:ring-accent/40',
          )}
        />
      </div>
    );
  }

  const nestedId = `conversation-subagents-${conversation.id}`;
  const toggle =
    subagentCount > 0 ? (
      <IconButton
        label={
          expanded
            ? t('shell.sidebar.collapseSubagents')
            : t('shell.sidebar.expandSubagents')
        }
        size="sm"
        variant="ghost"
        aria-expanded={expanded}
        aria-controls={nestedId}
        onClick={onToggleExpanded}
        className="relative size-6 shrink-0 rounded-lg"
      >
        {expanded ? (
          <ChevronDown className="size-3.5" />
        ) : (
          <ChevronRight className="size-3.5" />
        )}
        {liveSubagentCount > 0 ? (
          <span
            title={t('shell.sidebar.runningSubagentsTitle', { count: liveSubagentCount })}
            className="absolute -right-1 -top-1 rounded-full bg-accent-soft px-1 text-[9px] font-medium leading-4 text-accent"
          >
            {liveSubagentCount}
          </span>
        ) : null}
      </IconButton>
    ) : undefined;

  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton
          label={t('shell.sidebar.optionsAria')}
          size="sm"
          variant="ghost"
          onClick={(event) => event.stopPropagation()}
          className={SIDEBAR_MENU_TRIGGER_CLASS}
        >
          <Ellipsis className="size-4" />
        </IconButton>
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
          {conversation.pinned ? t('shell.menu.unpin') : t('shell.menu.pin')}
        </DropdownMenuItem>
        <DropdownMenuItem icon={<Pencil className="size-3.5" />} onSelect={onStartRename}>
          {t('shell.menu.rename')}
        </DropdownMenuItem>
        <DropdownMenuItem icon={<Download className="size-3.5" />} onSelect={onExport}>
          {t('shell.menu.export')}
        </DropdownMenuItem>
        <DropdownMenuItem
          icon={
            conversation.codeLinked ? (
              <Unlink className="size-3.5" />
            ) : (
              <Code className="size-3.5" />
            )
          }
          onSelect={onToggleCodeLink}
        >
          {conversation.codeLinked ? t('shell.menu.removeFromCode') : t('shell.menu.useInCode')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="danger" icon={<Trash className="size-3.5" />} onSelect={onDelete}>
          {t('actions.delete')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <SidebarSessionRow
      conversationId={conversation.id}
      title={conversation.title}
      active={active}
      pinned={conversation.pinned}
      time={time}
      activity={activity}
      model={model}
      status={status}
      sortable={sortable}
      onSelect={onSelect}
      toggle={toggle}
      menu={menu}
      nested={
        expanded && subagentCount > 0 ? (
          <div id={nestedId}>
            <ConversationSubagents conversationId={conversation.id} />
          </div>
        ) : undefined
      }
    />
  );
}

/** Conversation sidebar (DESIGN §5): new chat, search, grouped history and footer. */
export function Sidebar({ className, onClose }: SidebarProps) {
  const { t, i18n } = useTranslation('common');
  const conversations = useChatStore((state) => state.conversations);
  const conversationsLoading = useChatStore((state) => state.conversationsLoading);
  const activeId = useChatStore((state) => state.activeId);
  const setCommandPaletteOpen = useUiStore((state) => state.setCommandPaletteOpen);
  const setSettingsOpen = useUiStore((state) => state.setSettingsOpen);
  const activeView = useUiStore((state) => state.activeView);
  const pluginPages = useUiStore((state) => state.pluginPages.chat);
  const ui = usePluginUi();
  const prefs = usePluginUiPrefs();
  const isCompact = useIsCompact();
  const nav = useMemo(
    () =>
      navEntries('chat', ui.nav, {
        hidden: prefs.navHidden,
        order: prefs.navOrder,
      }),
    [ui.nav, prefs.enabled, prefs.navHidden, prefs.navOrder, i18n.language],
  );

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Conversation | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const cancelRenameRef = useRef(false);

  // The Chat sidebar only lists Chat sessions; Code sessions and shared
  // sessions belong to their own listing (the shared ones still live here).
  const groups = useMemo(
    () => groupConversations(filterConversationsForLayout(conversations, 'chat')),
    // Group labels are translated, so a language switch must rebuild them.
    [conversations, i18n.language],
  );

  const handleNewChat = () => {
    void useChatStore.getState().startNewConversation();
    if (isCompact) onClose?.();
  };

  const handleSelect = (id: string) => {
    void useChatStore.getState().openConversation(id);
    if (isCompact) onClose?.();
  };

  const handleToggleExpanded = (id: string) => {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleStartRename = (conversation: Conversation) => {
    cancelRenameRef.current = false;
    setRenamingId(conversation.id);
    setRenameValue(conversation.title);
  };

  const handleCancelRename = () => {
    cancelRenameRef.current = true;
    setRenamingId(null);
  };

  const handleCommitRename = () => {
    const id = renamingId;
    if (!id) return;
    if (cancelRenameRef.current) {
      cancelRenameRef.current = false;
      return;
    }
    const title = renameValue.trim();
    setRenamingId(null);
    const current = conversations.find((item) => item.id === id);
    if (title && title !== current?.title) {
      void useChatStore.getState().renameConversation(id, title);
    }
  };

  const handleTogglePin = (conversation: Conversation) => {
    void useChatStore.getState().togglePinned(conversation.id);
  };

  const handleToggleCodeLink = async (conversation: Conversation) => {
    const linked = conversation.codeLinked !== true;
    const ok = await useChatStore.getState().setConversationCodeLinked(conversation.id, linked);
    if (!ok) {
      toast.error(
        linked ? t('shell.toasts.codeLinkAddError') : t('shell.toasts.codeLinkRemoveError'),
      );
      return;
    }
    toast.success(
      linked ? t('shell.toasts.codeLinkAdded') : t('shell.toasts.codeLinkRemoved'),
      {
        description: linked
          ? t('shell.toasts.codeLinkAddedDescription')
          : t('shell.toasts.codeLinkRemovedDescription'),
      },
    );
  };

  const handleExport = async (conversation: Conversation) => {
    try {
      const path = await api.exportConversation(conversation.id, 'markdown');
      if (path) toast.success(t('shell.toasts.exported'), { description: path });
    } catch (error) {
      toast.error(t('shell.toasts.exportError'), { description: String(error) });
    }
  };

  const handleConfirmDelete = async () => {
    const target = deleteTarget;
    setDeleteTarget(null);
    if (!target) return;
    await useChatStore.getState().deleteConversation(target.id);
  };

  return (
    <aside aria-label={t('shell.sidebar.aria')} className={cn(SIDEBAR_ASIDE_CLASS, className)}>
      <SidebarChromeRow onClose={onClose} className={SIDEBAR_CHROME_CLASS} />

      <SidebarBody>
        <Button
          variant="secondary"
          size="md"
          onClick={handleNewChat}
          leftIcon={<SquarePen className="size-4 text-accent" strokeWidth={1.75} />}
          className={SIDEBAR_CTA_CLASS}
        >
          {t('shell.sidebar.newChat')}
        </Button>

        {/* Order comes from the plugin navigation registry (host entries first). */}
        <PluginSlot slot="chat.sidebar.header" className="min-w-0" compact />
        <Slot name="sidebar.nav.before" owner={{ layout: 'chat' }} />
        {nav.map((entry) => {
          const active =
            entry.source === 'plugin'
              ? pluginPages?.pluginId === entry.pluginId && pluginPages.pageId === entry.page
              : !pluginPages && activeView === entry.page;
          return (
            <SidebarNavItem
              key={entry.key}
              entry={entry}
              active={active}
              onSelect={() => {
                openNavTarget(entry);
                if (isCompact) onClose?.();
              }}
            />
          );
        })}
        <Slot name="sidebar.nav.after" owner={{ layout: 'chat' }} />
        <PluginSidebarTabStrip layout="chat" appearance="inset" />
        <PluginSidebarTabHost layout="chat" appearance="inset" />

        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className={SIDEBAR_NAV_CLASS}
        >
          <Search aria-hidden className={SIDEBAR_NAV_ICON_CLASS} strokeWidth={1.75} />
          <span className="min-w-0 flex-1 truncate">{t('shell.sidebar.search')}</span>
          <span className="ml-auto flex shrink-0 items-center gap-0.5">
            <Kbd>{modKey}</Kbd>
            <Kbd>K</Kbd>
          </span>
        </button>

        <div className={SIDEBAR_SCROLLER_CLASS}>
          {conversationsLoading && conversations.length === 0 ? (
            <div
              className="flex flex-col gap-1 py-2"
              role="status"
              aria-label={t('shell.sidebar.loading')}
            >
              {[0, 1, 2, 3].map((index) => (
                <div
                  key={index}
                  className="h-[46px] animate-pulse rounded-2xl bg-surface-hover/70 motion-reduce:animate-none"
                />
              ))}
            </div>
          ) : groups.length === 0 ? (
            <SidebarEmptyState
              icon={MessageSquare}
              title={t('shell.sidebar.emptyTitle')}
              description={t('shell.sidebar.emptyHint')}
              className="mt-1"
            />
          ) : (
            groups.map((group) => (
              <section key={group.id} aria-label={group.label} className="mb-1">
                <SidebarSectionHeader label={group.label} className="pb-1 pt-1.5" />
                <SortableList
                  ids={group.conversations.map((conversation) => conversation.id)}
                  label={group.label}
                  itemLabel={(id) =>
                    group.conversations.find((conversation) => conversation.id === id)?.title ?? id
                  }
                  onReorder={(ids) => void useChatStore.getState().reorderConversations(ids)}
                >
                  {(sortable) => (
                    <div ref={sortable.containerRef} className="flex flex-col gap-0.5">
                      {group.conversations.map((conversation) => (
                        <Slot
                          key={conversation.id}
                          name="sidebar.conversation.row.frame"
                          owner={{ conversation, active: conversation.id === activeId }}
                        >
                          <ComponentSlot
                            name="sidebar.conversation.row"
                            fallback={ConversationRow as unknown as PluginComponent}
                            props={{
                              conversation,
                              active: conversation.id === activeId,
                              renaming: renamingId === conversation.id,
                              renameValue,
                              expanded: expandedIds.has(conversation.id),
                              onToggleExpanded: () => handleToggleExpanded(conversation.id),
                              sortable,
                              onSelect: () => handleSelect(conversation.id),
                              onStartRename: () => handleStartRename(conversation),
                              onRenameValueChange: setRenameValue,
                              onCommitRename: handleCommitRename,
                              onCancelRename: handleCancelRename,
                              onTogglePin: () => handleTogglePin(conversation),
                              onToggleCodeLink: () => void handleToggleCodeLink(conversation),
                              onExport: () => void handleExport(conversation),
                              onDelete: () => setDeleteTarget(conversation),
                            }}
                          />
                        </Slot>
                      ))}
                    </div>
                  )}
                </SortableList>
              </section>
            ))
          )}
        </div>

        <SidebarFooter
          settingsLabel={t('shell.sidebar.settings')}
          onOpenSettings={() => {
            setSettingsOpen(true);
            if (isCompact) onClose?.();
          }}
          onSelectLayout={onClose}
        >
          <PluginSlot slot="chat.sidebar.footer" className="px-0" compact />
        </SidebarFooter>
      </SidebarBody>

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => (open ? undefined : setDeleteTarget(null))}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{t('shell.deleteDialog.title')}</DialogTitle>
          </DialogHeader>
          <DialogDescription className="px-6 pb-4">
            {deleteTarget
              ? t('shell.deleteDialog.description', { title: deleteTarget.title })
              : ''}
          </DialogDescription>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(null)}>
              {t('actions.cancel')}
            </Button>
            <Button variant="danger" size="sm" onClick={() => void handleConfirmDelete()}>
              {t('actions.delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </aside>
  );
}
