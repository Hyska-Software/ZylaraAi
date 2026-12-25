import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import {
  Activity,
  AlertTriangle,
  Bot,
  ChevronRight,
  MessageSquarePlus,
  Pin,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';

import { api } from '@/lib/api';
import { agentBubbleTint } from '@/lib/agentBubble';
import { AgentActivityDialog } from './AgentActivityDialog';
import { AgentConfirmDialog } from './AgentConfirmDialog';
import { AgentChannelDialog } from './AgentChannelDialog';
import { AgentChannelTemplateDialog } from './AgentChannelTemplateDialog';
import { AgentDialogBody } from './AgentDialogBody';
import { AgentRevisionDialog } from './AgentRevisionDialog';
import { AgentTaskBoardDialog } from './AgentTaskBoardDialog';
import { AgentTasksDialog } from './AgentTasksDialog';
import { AgentSidebarMasthead } from './sidebar/AgentSidebarMasthead';
import { AgentSidebarSearch } from './sidebar/AgentSidebarSearch';
import { AgentSidebarSection } from './sidebar/AgentSidebarSection';
import { AgentSidebarAgentRow } from './sidebar/AgentSidebarAgentRow';
import type { AgentSidebarAgentActions } from './sidebar/AgentSidebarAgentMenu';
import { AgentSidebarChannelRow } from './sidebar/AgentSidebarChannelRow';
import { AgentSidebarFooter } from './sidebar/AgentSidebarFooter';
import { AgentSidebarPinnedGrid } from './sidebar/AgentSidebarPinnedGrid';
import { AgentSidebarThreadRow } from './sidebar/AgentSidebarThreadRow';
import { departmentKey, localizedDepartment } from './agentUtils';
import { compareText } from '@/lib/i18n/format';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  SortableList,
  sortableDropClass,
} from '@/components/ui';
import type { SortableListApi } from '@/components/ui';
import { Slot } from '@/components/plugins/ui/Slot';
import { usePluginUi } from '@/lib/plugins/ui/registry';
import { usePluginUiPrefs } from '@/lib/plugins/ui/prefs';
import { navEntries, openNavTarget } from '@/lib/plugins/ui/nav';
import type { NavEntry } from '@/lib/plugins/ui/types';
import { useCompactRailEnabled } from '@/components/layout/hooks';
import {
  selectActiveAgents,
  selectPinnedAgents,
  useAgentStore,
  useChatStore,
  useUiStore,
} from '@/lib/store';
import type { Agent, AgentChannel, Conversation } from '@/lib/types';
import {
  cn,
  compareConversationOrder,
  createSerialRunner,
  modKey,
  sortStableByOrder,
} from '@/lib/utils';
import { SidebarChromeRow } from '@/components/layout/SidebarChromeRow';
import { SidebarBody, SidebarEmptyState } from '@/components/layout/SidebarPrimitives';
import {
  SIDEBAR_ASIDE_CLASS,
  SIDEBAR_CHROME_CLASS,
  SIDEBAR_CTA_CLASS,
  SIDEBAR_SCROLLER_CLASS,
} from '@/components/layout/sidebarStyles';

const runChannelReorder = createSerialRunner();

function sortChannels(channels: AgentChannel[]): AgentChannel[] {
  return [...channels].sort(
    (left, right) =>
      Number(right.pinned) - Number(left.pinned) ||
      (left.sortOrder ?? 0) - (right.sortOrder ?? 0) ||
      right.updatedAt - left.updatedAt ||
      compareText(left.id, right.id),
  );
}

export interface AgentSidebarProps {
  className?: string;
  onClose?: () => void;
}

/**
 * Left sidebar of the Agents layout (DESIGN §5): masthead, primary action,
 * integrated-search launcher, live activity band, grouped agent/thread/channel
 * sections and the footer with navigation, settings and the layout switch. With
 * the compact rail active, search and masthead actions belong to the rail.
 */
export function AgentSidebar({ className, onClose }: AgentSidebarProps) {
  const { t } = useTranslation('agents');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [collapsedDepartments, setCollapsedDepartments] = useState<Set<string>>(new Set());
  const [deleteTarget, setDeleteTarget] = useState<Agent | null>(null);
  const [allThreadsAgent, setAllThreadsAgent] = useState<Agent | null>(null);
  const [revisionAgent, setRevisionAgent] = useState<Agent | null>(null);
  const [tasksAgent, setTasksAgent] = useState<Agent | null>(null);
  const [activityOpen, setActivityOpen] = useState(false);
  const activeTurnCount = useChatStore(
    (state) => Object.keys(state.streamsByConversation).length,
  );
  const setCommandPaletteOpen = useUiStore((state) => state.setCommandPaletteOpen);
  const agentTaskBoardOpen = useUiStore((state) => state.agentTaskBoardOpen);
  const setAgentTaskBoardOpen = useUiStore((state) => state.setAgentTaskBoardOpen);
  const [channels, setChannels] = useState<AgentChannel[]>([]);
  const [inboxCounts, setInboxCounts] = useState<Record<string, number>>({});
  const [channelDialogOpen, setChannelDialogOpen] = useState(false);
  const [channelTemplateDialogOpen, setChannelTemplateDialogOpen] = useState(false);
  const [editingChannel, setEditingChannel] = useState<AgentChannel | null>(null);
  const [deleteChannelTarget, setDeleteChannelTarget] = useState<AgentChannel | null>(null);
  const [renameThreadTarget, setRenameThreadTarget] = useState<Conversation | null>(null);
  const [renameThreadValue, setRenameThreadValue] = useState('');
  const [renameThreadBusy, setRenameThreadBusy] = useState(false);
  const [deleteThreadTarget, setDeleteThreadTarget] = useState<Conversation | null>(null);
  const [deleteThreadBusy, setDeleteThreadBusy] = useState(false);
  const [clearThreadTarget, setClearThreadTarget] = useState<Conversation | null>(null);
  const agents = useAgentStore(useShallow(selectActiveAgents));
  const agentsById = useAgentStore((state) => state.agentsById);
  const status = useAgentStore((state) => state.status);
  const storeError = useAgentStore((state) => state.error);
  const refresh = useAgentStore((state) => state.refresh);
  const pinned = useAgentStore(useShallow(selectPinnedAgents));
  const pin = useAgentStore((state) => state.pin);
  const reorderAgents = useAgentStore((state) => state.reorder);
  const archive = useAgentStore((state) => state.archive);
  const restore = useAgentStore((state) => state.restore);
  const remove = useAgentStore((state) => state.remove);
  const conversations = useChatStore((state) => state.conversations);
  const activeId = useChatStore((state) => state.activeId);
  const activeAgentId = useUiStore((state) => state.activeAgentId);
  const activeChannelId = useUiStore((state) => state.activeChannelId);
  const setActiveAgentId = useUiStore((state) => state.setActiveAgentId);
  const setActiveChannelId = useUiStore((state) => state.setActiveChannelId);
  const agentView = useUiStore((state) => state.agentView);
  const setAgentView = useUiStore((state) => state.setAgentView);
  const openAgentRoutines = useUiStore((state) => state.openAgentRoutines);
  const openEditor = useUiStore((state) => state.openAgentEditor);
  const openAvatarEditor = useUiStore((state) => state.openAgentAvatarEditor);
  const openSettings = useUiStore((state) => state.openSettings);
  const startNewConversation = useChatStore((state) => state.startNewConversation);
  const clearActiveConversation = useChatStore((state) => state.clearActiveConversation);
  const openConversation = useChatStore((state) => state.openConversation);
  const agentDepartmentOrder = useUiStore((state) => state.agentDepartmentOrder);
  const setAgentDepartmentOrder = useUiStore((state) => state.setAgentDepartmentOrder);
  const pluginPages = useUiStore((state) => state.pluginPages.agent);
  const ui = usePluginUi();
  const prefs = usePluginUiPrefs();
  const compactRailEnabled = useCompactRailEnabled();

  const handleChannelCreated = (saved: AgentChannel) => {
    setChannels((current) => {
      const exists = current.some((channel) => channel.id === saved.id);
      return exists
        ? current.map((channel) => (channel.id === saved.id ? saved : channel))
        : [...current, saved];
    });
    setActiveChannelId(saved.id);
    clearActiveConversation();
    window.dispatchEvent(new CustomEvent('zylara:channels-changed'));
  };

  const agentNav = useMemo(
    () =>
      navEntries('agent', ui.nav, {
        hidden: prefs.navHidden,
        order: prefs.navOrder,
      }),
    [ui.nav, prefs.enabled, prefs.navHidden, prefs.navOrder],
  );

  const openRoutines = (agentId: string | null) => {
    setActiveAgentId(null);
    setActiveChannelId(null);
    clearActiveConversation();
    openAgentRoutines(agentId);
    onClose?.();
  };

  const toggleThreads = (agentId: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(agentId)) next.delete(agentId);
      else next.add(agentId);
      return next;
    });
  };

  const loadChannels = useCallback(() => {
    void Promise.all([api.listAgentChannels(), api.listAgentChannelInboxCounts()])
      .then(([list, counts]) => {
        setChannels(sortChannels(list));
        setInboxCounts(
          Object.fromEntries(counts.map((entry) => [entry.channelId, entry.pending])),
        );
      })
      .catch(() => {
        setChannels([]);
        setInboxCounts({});
      });
  }, []);

  useEffect(() => {
    loadChannels();
    window.addEventListener('zylara:channels-changed', loadChannels);
    window.addEventListener('zylara:agent-channel-updated', loadChannels);
    window.addEventListener('zylara:agent-inbox-updated', loadChannels);
    return () => {
      window.removeEventListener('zylara:channels-changed', loadChannels);
      window.removeEventListener('zylara:agent-channel-updated', loadChannels);
      window.removeEventListener('zylara:agent-inbox-updated', loadChannels);
    };
  }, [loadChannels]);

  const threadsFor = (agentId: string) =>
    conversations
      .filter(
        (conversation) =>
          conversation.mode === 'agent' &&
          conversation.agentId === agentId &&
          !conversation.channelId,
      )
      .sort(compareConversationOrder);

  const groups = useMemo(() => {
    const byDepartment = new Map<string, Agent[]>();
    for (const agent of agents) {
      if (agent.pinned) continue;
      const key = departmentKey(agent.department);
      const list = byDepartment.get(key) ?? [];
      list.push(agent);
      byDepartment.set(key, list);
    }
    return [...byDepartment.entries()]
      .sort(([left], [right]) => compareText(left, right))
      .map(([department, groupAgents]) => ({ department, agents: groupAgents }));
  }, [agents]);

  const visiblePinned = pinned;
  const visibleChannels = channels;
  const visibleGroups = groups;
  /* User-dragged department order wins; groups missing from it keep their
     alphabetical factory order (sortStableByOrder anchors them in place). */
  const orderedVisibleGroups = useMemo(() => {
    const byKey = new Map(visibleGroups.map((group) => [group.department, group]));
    return sortStableByOrder(
      visibleGroups.map((group) => group.department),
      agentDepartmentOrder,
    ).flatMap((key) => {
      const group = byKey.get(key);
      return group ? [group] : [];
    });
  }, [visibleGroups, agentDepartmentOrder]);
  const groupsReorderable = orderedVisibleGroups.length > 1;

  const selectAgent = (agent: Agent) => {
    setAgentView('team');
    setActiveAgentId(agent.id);
    setActiveChannelId(null);
    const mainConversation = threadsFor(agent.id).find((thread) => thread.isMain);
    if (mainConversation) void openConversation(mainConversation.id);
    else clearActiveConversation();
    onClose?.();
  };

  const selectChannel = (channel: AgentChannel) => {
    setAgentView('team');
    setActiveChannelId(channel.id);
    clearActiveConversation();
    onClose?.();
  };

  const channelLabel = (channel: AgentChannel) =>
    channel.kind === 'dm'
      ? channel.memberIds
          .map((id) => agents.find((agent) => agent.id === id)?.name)
          .filter(Boolean)
          .join(' ↔ ') || channel.name
      : channel.name;

  const newThread = (agent: Agent) => {
    setAgentView('team');
    setActiveAgentId(agent.id);
    void startNewConversation('agent', { agentId: agent.id });
    onClose?.();
  };

  const openThread = (agent: Agent, threadId: string) => {
    setAgentView('team');
    setActiveAgentId(agent.id);
    void openConversation(threadId);
    onClose?.();
  };

  const toggleThreadPinned = (thread: Conversation) => {
    void useChatStore.getState().togglePinned(thread.id);
  };

  const handleReorderAgents = (ids: string[]) => {
    void reorderAgents(ids).catch((error) => {
      toast.error(t('sidebar.reorderAgentsError'), { description: String(error) });
    });
  };

  const handleReorderPinnedAgents = (ids: string[]) => {
    const pinnedIds = new Set(visiblePinned.map((agent) => agent.id));
    if (ids.length !== pinnedIds.size || ids.some((id) => !pinnedIds.has(id))) return;
    handleReorderAgents(ids);
  };

  const handleReorderDepartments = (ids: string[]) => {
    setAgentDepartmentOrder(ids);
  };

  const handleReorderChannels = (ids: string[]) => {
    const positions = new Map(ids.map((id, index) => [id, index]));
    setChannels((current) =>
      sortChannels(
        current.map((channel) =>
          positions.has(channel.id)
            ? { ...channel, sortOrder: positions.get(channel.id)! }
            : channel,
        ),
      ),
    );
    void runChannelReorder(() => api.reorderAgentChannels(ids)).catch((error) => {
      toast.error(t('sidebar.reorderChannelsError'), { description: String(error) });
      loadChannels();
    });
  };

  const toggleChannelPin = async (channel: AgentChannel) => {
    try {
      const saved = await api.setAgentChannelPinned(channel.id, !channel.pinned);
      setChannels((current) =>
        sortChannels(current.map((item) => (item.id === saved.id ? saved : item))),
      );
    } catch (error) {
      toast.error(t('sidebar.pinError'), { description: String(error) });
    }
  };

  const deleteChannel = async (channel: AgentChannel) => {
    try {
      await api.deleteAgentChannel(channel.id);
      setChannels((current) => current.filter((item) => item.id !== channel.id));
      if (activeChannelId === channel.id) setActiveChannelId(null);
      window.dispatchEvent(new CustomEvent('zylara:channels-changed'));
      toast.success(t('channelDialog.deleted'), { description: channelLabel(channel) });
    } catch (error) {
      toast.error(t('sidebar.deleteChannelError'), { description: String(error) });
    }
  };

  const handleReorderThreads = (agent: Agent, visibleIds: string[]) => {
    const full = threadsFor(agent.id).map((thread) => thread.id);
    const hidden = full.filter((id) => !visibleIds.includes(id));
    void useChatStore.getState().reorderConversations([...visibleIds, ...hidden]);
  };

  const stopThread = (thread: Conversation) => {
    void useChatStore.getState().stopConversation(thread.id);
  };

  const startThreadRename = (thread: Conversation) => {
    setRenameThreadTarget(thread);
    setRenameThreadValue(thread.title);
  };

  const startThreadClear = (thread: Conversation) => {
    if (thread.isMain) setClearThreadTarget(thread);
  };

  const confirmThreadRename = async () => {
    const target = renameThreadTarget;
    const title = renameThreadValue.trim();
    if (!target || !title) return;
    setRenameThreadBusy(true);
    try {
      await useChatStore.getState().renameConversation(target.id, title);
      setRenameThreadTarget(null);
    } catch (error) {
      toast.error(t('sidebar.renameThreadError'), { description: String(error) });
    } finally {
      setRenameThreadBusy(false);
    }
  };

  const exportThread = async (thread: Conversation) => {
    try {
      const path = await api.exportConversation(thread.id, 'markdown');
      if (path) toast.success(t('sidebar.threadExported'), { description: path });
    } catch (error) {
      toast.error(t('sidebar.exportThreadError'), { description: String(error) });
    }
  };

  const confirmThreadDelete = async () => {
    const target = deleteThreadTarget;
    if (!target) return;
    setDeleteThreadBusy(true);
    try {
      await useChatStore.getState().deleteConversation(target.id);
      setDeleteThreadTarget(null);
    } finally {
      setDeleteThreadBusy(false);
    }
  };

  const confirmMainConversationClear = async () => {
    const target = clearThreadTarget;
    if (!target) return;
    try {
      await useChatStore.getState().clearConversation(target.id);
      toast.success(t('sidebar.mainConversationCleared'), { description: target.title });
    } catch (error) {
      const message = String(error);
      toast.error(t('sidebar.clearMainError'), {
        description: message.includes('CONVERSATION_BUSY')
          ? t('sidebar.clearMainBusy')
          : message,
      });
    }
  };

  const duplicateAgent = async (agent: Agent) => {
    try {
      const copy = await api.duplicateAgent(agent.id);
      await refresh();
      await useChatStore.getState().refreshConversations();
      setActiveAgentId(copy.id);
      clearActiveConversation();
      toast.success(t('sidebar.agentDuplicated'), { description: copy.name });
    } catch (error) {
      toast.error(t('sidebar.duplicateError'), { description: String(error) });
    }
  };

  const exportAgent = async (agent: Agent) => {
    try {
      const path = await api.exportAgent(agent.id);
      if (path) toast.success(t('sidebar.agentExported'), { description: path });
    } catch (error) {
      toast.error(t('sidebar.exportAgentError'), { description: String(error) });
    }
  };

  const togglePinned = async (agent: Agent) => {
    try {
      await pin(agent.id, !agent.pinned);
    } catch (error) {
      toast.error(t('sidebar.pinError'), { description: String(error) });
    }
  };

  const archiveAgent = async (agent: Agent) => {
    try {
      await archive(agent.id);
      if (activeAgentId === agent.id) clearActiveConversation();
      toast.success(t('sidebar.agentArchived'), {
        description: agent.name,
        action: {
          label: t('sidebar.undo'),
          onClick: () => void restore(agent.id),
        },
      });
    } catch (error) {
      toast.error(t('sidebar.archiveError'), { description: String(error) });
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await remove(deleteTarget.id);
      await useChatStore.getState().refreshConversations();
      if (activeAgentId === deleteTarget.id) {
        setActiveAgentId(null);
        clearActiveConversation();
      }
      toast.success(t('sidebar.agentDeleted'), { description: deleteTarget.name });
      setDeleteTarget(null);
    } catch (error) {
      toast.error(t('sidebar.deleteError'), { description: String(error) });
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

  const toggleDepartment = (department: string) => {
    setCollapsedDepartments((current) => {
      const next = new Set(current);
      if (next.has(department)) next.delete(department);
      else next.add(department);
      return next;
    });
  };

  const handleSelectNav = (entry: NavEntry) => {
    openNavTarget(entry);
    if (entry.source === 'host') {
      setActiveAgentId(null);
      setActiveChannelId(null);
      clearActiveConversation();
    }
    onClose?.();
  };

  const actionsFor = (agent: Agent): AgentSidebarAgentActions => ({
    onNewThread: () => newThread(agent),
    onShowAllThreads: () => setAllThreadsAgent(agent),
    onRoutines: () => openRoutines(agent.id),
    onTasks: () => setTasksAgent(agent),
    onEdit: () => openEditor({ mode: 'edit', agentId: agent.id }),
    onAvatar: () => openAvatarEditor(agent.id),
    onRevise: () => setRevisionAgent(agent),
    onDuplicate: () => void duplicateAgent(agent),
    onExport: () => void exportAgent(agent),
    onPin: () => void togglePinned(agent),
    onArchive: () => void archiveAgent(agent),
    onDelete: () => setDeleteTarget(agent),
  });

  const renderAgentRow = (agent: Agent, sortable: SortableListApi) => (
    <AgentSidebarAgentRow
      key={agent.id}
      agent={agent}
      active={activeAgentId === agent.id}
      expanded={expanded.has(agent.id)}
      threads={threadsFor(agent.id)}
      activeThreadId={activeId}
      sortable={sortable}
      threadsDisabled={false}
      onReorderThreads={(ids) => handleReorderThreads(agent, ids)}
      onSelect={() => selectAgent(agent)}
      onToggleThreads={() => toggleThreads(agent.id)}
      {...actionsFor(agent)}
      onOpenThread={(threadId) => openThread(agent, threadId)}
      onToggleThreadPin={toggleThreadPinned}
      onStartThreadRename={startThreadRename}
      onExportThread={(thread) => void exportThread(thread)}
      onClearThread={startThreadClear}
      onDeleteThread={setDeleteThreadTarget}
      onStopThread={stopThread}
    />
  );

  return (
    <aside aria-label={t('sidebar.header')} className={cn(SIDEBAR_ASIDE_CLASS, className)}>
      {compactRailEnabled ? null : (
        <SidebarChromeRow onClose={onClose} className={SIDEBAR_CHROME_CLASS} />
      )}

      <SidebarBody>
        <AgentSidebarMasthead
          agentCount={agents.length}
          showActions={!compactRailEnabled}
          onOpenTaskBoard={() => setAgentTaskBoardOpen(true)}
          onNewAgent={() => openEditor({ mode: 'create' })}
        />

        <Button
          variant="secondary"
          size="md"
          className={SIDEBAR_CTA_CLASS}
          disabled={!activeAgentId}
          title={
            activeAgentId ? t('sidebar.newConversationTitle') : t('sidebar.selectAgentTitle')
          }
          onClick={() => {
            if (activeAgentId) {
              void startNewConversation('agent', { agentId: activeAgentId });
              onClose?.();
            }
          }}
          leftIcon={<MessageSquarePlus className="size-4 text-accent" strokeWidth={1.75} />}
        >
          {t('sidebar.newConversation')}
        </Button>

        <Slot name="agent.sidebar.header" owner={{ layout: 'agent' }} />

        {!compactRailEnabled ? (
          <AgentSidebarSearch
            label={t('sidebar.searchAria')}
            shortcut={`${modKey}+K`}
            onOpen={() => setCommandPaletteOpen(true)}
          />
        ) : null}

        {activeTurnCount > 0 ? (
          <button
            type="button"
            onClick={() => setActivityOpen(true)}
            aria-label={t('sidebar.activityAria', { count: activeTurnCount })}
            className={cn(
              'ui-sidebar-row relative flex h-9 w-full min-w-0 shrink-0 items-center gap-2.5 rounded-2xl px-2.5 text-left text-[12px] font-medium text-accent',
              'bg-accent-soft/70 ring-1 ring-inset ring-accent/20 hover:bg-accent-soft',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none',
            )}
          >
            <Activity aria-hidden className="ui-sidebar-nav-icon size-4 shrink-0" strokeWidth={1.75} />
            <span className="min-w-0 flex-1 truncate">
              {t('sidebar.activeRuns', { count: activeTurnCount })}
            </span>
            <ChevronRight aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
          </button>
        ) : null}

        <div className={SIDEBAR_SCROLLER_CLASS}>
        {status === 'loading' && agents.length === 0 ? (
          <div
            className="flex flex-col gap-1.5 py-1"
            role="status"
            aria-label={t('sidebar.loadingAgents')}
          >
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                className="h-[46px] animate-pulse rounded-2xl bg-surface-hover/70 motion-reduce:animate-none"
              />
            ))}
          </div>
        ) : null}

        {status === 'error' ? (
          <SidebarEmptyState
            icon={AlertTriangle}
            tone="danger"
            role="alert"
            title={t('sidebar.loadError')}
            description={storeError ?? t('sidebar.loadErrorHint')}
            action={
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<RefreshCw className="size-3.5" aria-hidden />}
                onClick={() => void refresh()}
              >
                {t('sidebar.retry')}
              </Button>
            }
          />
        ) : null}

        {status === 'ready' && agents.length === 0 ? (
          <SidebarEmptyState
            icon={Bot}
            title={t('sidebar.noAgents')}
            description={t('sidebar.emptyHint')}
            action={
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<Plus className="size-3.5" aria-hidden />}
                onClick={() => openEditor({ mode: 'create' })}
              >
                {t('sidebar.createAgent')}
              </Button>
            }
          />
        ) : null}

        {visiblePinned.length > 0 ? (
          <AgentSidebarSection
            label={t('sidebar.pinned')}
            count={visiblePinned.length}
            icon={<Pin className="size-3.5" strokeWidth={1.75} />}
          >
            <AgentSidebarPinnedGrid
              agents={visiblePinned}
              activeAgentId={activeAgentId}
              threadsFor={threadsFor}
              actionsFor={actionsFor}
              onSelect={selectAgent}
              onReorder={handleReorderPinnedAgents}
            />
          </AgentSidebarSection>
        ) : null}

        {orderedVisibleGroups.length > 0 ? (
          <SortableList
            ids={orderedVisibleGroups.map((group) => group.department)}
            label={t('sidebar.departments')}
            itemLabel={(key) => localizedDepartment(key)}
            disabled={!groupsReorderable}
            onReorder={handleReorderDepartments}
          >
            {(groupSortable) => (
              <div ref={groupSortable.containerRef}>
                {orderedVisibleGroups.map((group) => {
                  const department = localizedDepartment(group.department);
                  const collapsed = collapsedDepartments.has(group.department);
                  const listId = `agent-sidebar-department-${group.department}`;
                  return (
                    <div
                      key={group.department}
                      {...groupSortable.dropProps(group.department)}
                      className={sortableDropClass}
                    >
                      <AgentSidebarSection
                        label={department}
                        count={group.agents.length}
                        collapsible
                        collapsed={collapsed}
                        controlsId={listId}
                        onToggle={() => toggleDepartment(group.department)}
                        headerItemProps={
                          groupsReorderable
                            ? groupSortable.itemProps(group.department)
                            : undefined
                        }
                        reorderable={groupsReorderable}
                      >
                        <div id={listId}>
                          <SortableList
                            ids={group.agents.map((agent) => agent.id)}
                            label={department}
                            itemLabel={(id) =>
                              group.agents.find((agent) => agent.id === id)?.name ?? id
                            }
                            disabled={false}
                            onReorder={handleReorderAgents}
                          >
                            {(sortable) => (
                              <div ref={sortable.containerRef} className="flex flex-col gap-0.5">
                                {group.agents.map((agent) => renderAgentRow(agent, sortable))}
                              </div>
                            )}
                          </SortableList>
                        </div>
                      </AgentSidebarSection>
                    </div>
                  );
                })}
              </div>
            )}
          </SortableList>
        ) : null}

        <AgentSidebarSection
          label={t('sidebar.channels')}
          count={visibleChannels.length}
          action={{
            label: t('sidebar.newChannel'),
            icon: <Plus className="size-3.5" strokeWidth={1.75} />,
            onSelect: () => {
              setEditingChannel(null);
              setChannelDialogOpen(true);
            },
          }}
          secondaryAction={{
            label: t('sidebar.newChannelFromTemplate'),
            icon: <Sparkles className="size-3.5" strokeWidth={1.75} />,
            onSelect: () => setChannelTemplateDialogOpen(true),
          }}
        >
          {visibleChannels.length === 0 ? (
            <p className="px-2.5 py-1 text-[11.5px] text-foreground-subtle">
              {t('sidebar.noChannels')}
            </p>
          ) : (
            <SortableList
              ids={visibleChannels.map((channel) => channel.id)}
              label={t('sidebar.channels')}
              itemLabel={(id) => {
                const channel = visibleChannels.find((item) => item.id === id);
                return channel ? channelLabel(channel) : id;
              }}
              disabled={false}
              onReorder={handleReorderChannels}
            >
              {(sortable) => (
                <div ref={sortable.containerRef} className="flex flex-col gap-0.5">
                  {visibleChannels.map((channel) => (
                    <Slot
                      key={channel.id}
                      name="agent.channel.row.frame"
                      owner={{ channel, active: activeChannelId === channel.id }}
                    >
                      <AgentSidebarChannelRow
                        channel={channel}
                        members={channel.memberIds
                          .map((id) => agentsById[id])
                          .filter((member): member is Agent => Boolean(member))}
                        active={activeChannelId === channel.id}
                        label={channelLabel(channel)}
                        pending={inboxCounts[channel.id] ?? 0}
                        sortable={sortable}
                        onSelect={() => selectChannel(channel)}
                        onTogglePin={() => void toggleChannelPin(channel)}
                        onDelete={() => setDeleteChannelTarget(channel)}
                        onEdit={() => {
                          setEditingChannel(channel);
                          setChannelDialogOpen(true);
                        }}
                      />
                    </Slot>
                  ))}
                </div>
              )}
            </SortableList>
          )}
        </AgentSidebarSection>
        </div>

        <AgentSidebarFooter
          entries={agentNav}
          pluginPages={pluginPages}
          activeAgentId={activeAgentId}
          activeChannelId={activeChannelId}
          agentView={agentView}
          compactRailEnabled={compactRailEnabled}
          onSelectEntry={handleSelectNav}
          onOpenSettings={() => openSettings()}
          onClose={onClose}
        />
      </SidebarBody>

      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader className="pb-4 pr-12">
            <DialogTitle>{t('sidebar.deleteAgentTitle')}</DialogTitle>
            <DialogDescription>
              {deleteTarget
                ? t('sidebar.deleteAgentDescription', { name: deleteTarget.name })
                : t('sidebar.deleteIrreversible')}
            </DialogDescription>
          </DialogHeader>
          {deleteThreads > 0 ? (
            <AgentDialogBody>
              <p className="rounded-lg bg-surface px-3 py-2 text-[12px] text-foreground-muted">
                {t('sidebar.deleteAgentBlocked', { count: deleteThreads })}
              </p>
            </AgentDialogBody>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              {t('common:actions.cancel')}
            </Button>
            <Button variant="danger" disabled={deleteThreads > 0} onClick={() => void confirmDelete()}>
              <Trash2 className="mr-1.5 size-3.5" />
              {t('sidebar.deleteAgentConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={allThreadsAgent !== null}
        onOpenChange={(open) => !open && setAllThreadsAgent(null)}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader className="pb-4 pr-12">
            <DialogTitle>
              {t('sidebar.allThreadsTitle', { name: allThreadsAgent?.name ?? t('agentFallback') })}
            </DialogTitle>
            <DialogDescription>
              {allThreadsAgent
                ? t('sidebar.threadCount', { count: threadsFor(allThreadsAgent.id).length })
                : ''}
            </DialogDescription>
          </DialogHeader>
          <AgentDialogBody className="space-y-0.5">
            {allThreadsAgent && threadsFor(allThreadsAgent.id).length === 0 ? (
              <p className="py-6 text-center text-[12px] text-foreground-muted">
                {t('sidebar.noThreads')}
              </p>
            ) : null}
            {allThreadsAgent ? (
              <SortableList
                ids={threadsFor(allThreadsAgent.id).map((thread) => thread.id)}
                label={t('sidebar.agentThreadsLabel', { name: allThreadsAgent.name })}
                itemLabel={(id) =>
                  threadsFor(allThreadsAgent.id).find((thread) => thread.id === id)?.title ?? id
                }
                onReorder={(ids) => void useChatStore.getState().reorderConversations(ids)}
              >
                {(sortable) => (
                  <div ref={sortable.containerRef} className="space-y-0.5">
                    {threadsFor(allThreadsAgent.id).map((thread) => (
                      <AgentSidebarThreadRow
                        key={thread.id}
                        conversation={thread}
                        active={activeId === thread.id}
                        tint={agentBubbleTint(allThreadsAgent.avatar)?.background ?? null}
                        sortable={sortable}
                        onSelect={() => {
                          openThread(allThreadsAgent, thread.id);
                          setAllThreadsAgent(null);
                        }}
                        onTogglePin={() => toggleThreadPinned(thread)}
                        onStartRename={() => startThreadRename(thread)}
                        onExport={() => void exportThread(thread)}
                        onClear={() => startThreadClear(thread)}
                        onDelete={() => setDeleteThreadTarget(thread)}
                        onStop={() => stopThread(thread)}
                      />
                    ))}
                  </div>
                )}
              </SortableList>
            ) : null}
          </AgentDialogBody>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => {
                if (allThreadsAgent) newThread(allThreadsAgent);
                setAllThreadsAgent(null);
              }}
            >
              <MessageSquarePlus className="mr-1.5 size-4" />
              {t('sidebar.newConversation')}
            </Button>
            <Button variant="ghost" onClick={() => setAllThreadsAgent(null)}>
              {t('common:actions.close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AgentRevisionDialog
        agent={revisionAgent}
        open={revisionAgent !== null}
        onOpenChange={(open) => !open && setRevisionAgent(null)}
      />

      <AgentTasksDialog
        agent={tasksAgent}
        open={tasksAgent !== null}
        onOpenChange={(open) => !open && setTasksAgent(null)}
      />

      <AgentActivityDialog open={activityOpen} onOpenChange={setActivityOpen} />
      <AgentTaskBoardDialog open={agentTaskBoardOpen} onOpenChange={setAgentTaskBoardOpen} />

      <AgentChannelDialog
        channel={editingChannel}
        open={channelDialogOpen}
        onOpenChange={(open) => {
          setChannelDialogOpen(open);
          if (!open) setEditingChannel(null);
        }}
        onSaved={handleChannelCreated}
        onDeleted={(deletedId) => {
          setChannels((current) => current.filter((channel) => channel.id !== deletedId));
          if (activeChannelId === deletedId) setActiveChannelId(null);
          window.dispatchEvent(new CustomEvent('zylara:channels-changed'));
        }}
      />

      <AgentConfirmDialog
        open={deleteChannelTarget !== null}
        title={t('sidebar.deleteChannelTitle')}
        description={
          deleteChannelTarget
            ? t('sidebar.deleteChannelDescription', { name: channelLabel(deleteChannelTarget) })
            : ''
        }
        confirmLabel={t('common:actions.delete')}
        cancelLabel={t('common:actions.cancel')}
        tone="danger"
        onConfirm={() => {
          if (deleteChannelTarget) void deleteChannel(deleteChannelTarget);
        }}
        onOpenChange={(open) => {
          if (!open) setDeleteChannelTarget(null);
        }}
      />

      <AgentChannelTemplateDialog
        open={channelTemplateDialogOpen}
        onOpenChange={setChannelTemplateDialogOpen}
        onCreated={handleChannelCreated}
      />

      <Dialog
        open={renameThreadTarget !== null}
        onOpenChange={(open) => !open && setRenameThreadTarget(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader className="pb-4 pr-12">
            <DialogTitle>{t('sidebar.renameTitle')}</DialogTitle>
            <DialogDescription>{t('sidebar.renameDescription')}</DialogDescription>
          </DialogHeader>
          <AgentDialogBody>
            <Input
              value={renameThreadValue}
              maxLength={120}
              aria-label={t('sidebar.threadTitleAria')}
              onChange={(event) => setRenameThreadValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void confirmThreadRename();
              }}
            />
          </AgentDialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRenameThreadTarget(null)}>
              {t('common:actions.cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={renameThreadBusy || !renameThreadValue.trim()}
              onClick={() => void confirmThreadRename()}
            >
              {t('sidebar.saveThread')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteThreadTarget !== null}
        onOpenChange={(open) => !open && setDeleteThreadTarget(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader className="pb-4 pr-12">
            <DialogTitle>{t('sidebar.deleteThreadTitle')}</DialogTitle>
            <DialogDescription>
              {deleteThreadTarget
                ? t('sidebar.deleteThreadDescription', { title: deleteThreadTarget.title })
                : t('sidebar.deleteIrreversible')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteThreadTarget(null)}>
              {t('common:actions.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={deleteThreadBusy}
              onClick={() => void confirmThreadDelete()}
            >
              <Trash2 className="mr-1.5 size-3.5" />
              {t('sidebar.deleteThreadConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AgentConfirmDialog
        open={clearThreadTarget !== null}
        title={t('sidebar.clearMainTitle')}
        description={
          clearThreadTarget
            ? t('sidebar.clearMainDescription', { title: clearThreadTarget.title })
            : ''
        }
        confirmLabel={t('sidebar.clearMainConfirm')}
        cancelLabel={t('common:actions.cancel')}
        tone="danger"
        onConfirm={() => void confirmMainConversationClear()}
        onOpenChange={(open) => {
          if (!open) setClearThreadTarget(null);
        }}
      />
    </aside>
  );
}
