/**
 * Chrome row of an active agent conversation (DESIGN §5).
 *
 * Replaces the former thread header with a Code-style tab strip: the selected
 * agent's conversations are tabs, the main conversation is pinned first with
 * the agent avatar, and "+" creates another conversation tab. The right cluster
 * keeps the thread actions (computer control, subagents, workspace, context
 * meter, edit and the single right-panel toggle).
 */
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import { FolderKanban, Loader2, MessagesSquare, Pencil, Plus, X } from 'lucide-react';

import { AgentActivityDots } from './AgentActivityDots';
import { AgentAvatar } from './AgentAvatar';
import { AgentComputerControl } from './AgentComputerControl';
import { AgentConversationWorkspace } from './AgentConversationWorkspace';
import { AgentPanelButton } from './AgentPanelToggle';
import { AgentSubagentsDialog } from './AgentSubagentsDialog';
import { TASK_TERMINAL_STATUSES, taskStatusMeta } from './agentTaskStatus';
import {
  AGENT_CONVERSATION_PANEL_ID,
  removeAgentConversationTab,
  sameAgentConversationTabs,
  syncAgentConversationTabs,
} from './agentTabs';
import { isDefaultMainConversationTitle, modelLabel } from './agentUtils';
import { CodeContextMeterChip } from '@/components/code/CodeAgentWidgets';
import { useHorizontalWheelScroll } from '@/components/code/useHorizontalWheelScroll';
import { LayoutTopRow } from '@/components/layout/LayoutTopRow';
import { Slot } from '@/components/plugins/ui/Slot';
import { IconButton } from '@/components/ui';
import { useSlidingIndicator } from '@/components/ui/sliding-indicator';
import { api } from '@/lib/api';
import { useAppStore, useChatStore, useUiStore } from '@/lib/store';
import type {
  Agent,
  AgentTaskStatus,
  AgentTaskUpdatedEvent,
  Conversation,
} from '@/lib/types';
import { cn } from '@/lib/utils';

/** Very short labels keep the close button in-flow so it never covers the text. */
const SMALL_TAB_TEXT_MAX = 10;

function isSmallTabText(text: string): boolean {
  const length = text.trim().length;
  return length > 0 && length <= SMALL_TAB_TEXT_MAX;
}

export interface AgentTabsHeaderProps {
  agent: Agent;
  /** Active conversation of the agent; drives the thread actions on the right. */
  conversation: Conversation;
  /** Open tab ids stored for this agent, in tab order. */
  openTabIds: readonly string[];
  /** Persists the reconciled tab order for this agent. */
  onOpenTabIdsChange: (ids: string[]) => void;
}

export function AgentTabsHeader({
  agent,
  conversation,
  openTabIds,
  onOpenTabIdsChange,
}: AgentTabsHeaderProps) {
  const { t } = useTranslation('agents');
  const providers = useAppStore((state) => state.providers);
  const conversations = useChatStore((state) => state.conversations);
  const activeId = useChatStore((state) => state.activeId);
  const openConversation = useChatStore((state) => state.openConversation);
  const startNewConversation = useChatStore((state) => state.startNewConversation);
  const streamsByConversation = useChatStore((state) => state.streamsByConversation);
  const pendingTurnsByConversation = useChatStore((state) => state.pendingTurnsByConversation);
  const openEditor = useUiStore((state) => state.openAgentEditor);
  const setPanelOpen = useUiStore((state) => state.setAgentPanelOpen);
  const rightPanel = useUiStore((state) => state.agentRightPanel);
  const setRightPanel = useUiStore((state) => state.setAgentRightPanel);
  const codePanelOpen = useUiStore((state) => state.codePanelOpen);
  const setCodePanelOpen = useUiStore((state) => state.setCodePanelOpen);
  const workspacePanelActive = codePanelOpen && rightPanel === 'workspace';

  const [taskStatus, setTaskStatus] = useState<AgentTaskStatus | null>(null);
  const [creating, setCreating] = useState(false);
  const taskId = conversation.taskId;

  const agentConversations = useMemo(
    () =>
      conversations.filter(
        (entry) =>
          entry.mode === 'agent' && entry.agentId === agent.id && !entry.channelId,
      ),
    [agent.id, conversations],
  );
  const byId = useMemo(
    () => new Map(agentConversations.map((entry) => [entry.id, entry])),
    [agentConversations],
  );
  const validIds = useMemo(() => new Set(byId.keys()), [byId]);
  const mainId = agentConversations.find((entry) => entry.isMain)?.id ?? null;

  const syncedIds = useMemo(
    () =>
      syncAgentConversationTabs({
        openTabs: openTabIds,
        validIds,
        mainId,
        activeId,
      }),
    [activeId, mainId, openTabIds, validIds],
  );

  useEffect(() => {
    if (!sameAgentConversationTabs(openTabIds, syncedIds)) onOpenTabIdsChange(syncedIds);
  }, [onOpenTabIdsChange, openTabIds, syncedIds]);

  const tabs = syncedIds
    .map((id) => byId.get(id))
    .filter((entry): entry is Conversation => Boolean(entry));
  const selectedId = activeId && byId.has(activeId) ? activeId : conversation.id;

  useEffect(() => {
    if (!taskId) {
      setTaskStatus(null);
      return;
    }
    let cancelled = false;
    const load = () => {
      void api
        .getAgentTask(taskId)
        .then((detail) => {
          if (!cancelled) setTaskStatus(detail.task.status);
        })
        .catch(() => {
          /* status is best-effort */
        });
    };
    load();
    const onTaskUpdated = (event: Event) => {
      const detail = (event as CustomEvent<AgentTaskUpdatedEvent>).detail;
      if (detail?.taskId === taskId) setTaskStatus(detail.status as AgentTaskStatus);
    };
    window.addEventListener('zylara:agent-task-updated', onTaskUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener('zylara:agent-task-updated', onTaskUpdated);
    };
  }, [taskId]);

  const turnActive = Boolean(
    streamsByConversation[conversation.id] || pendingTurnsByConversation[conversation.id],
  );
  const isConversationRunning = (id: string) =>
    Boolean(streamsByConversation[id] || pendingTurnsByConversation[id]);
  const taskMeta = taskStatus ? taskStatusMeta(taskStatus) : null;
  const taskActive = taskStatus ? !TASK_TERMINAL_STATUSES.includes(taskStatus) : false;

  const tabRefs = useRef(new Map<string, HTMLButtonElement>());
  const addTabRef = (id: string) => (node: HTMLButtonElement | null) => {
    if (node) tabRefs.current.set(id, node);
    else tabRefs.current.delete(id);
  };
  const plusRef = useRef<HTMLButtonElement | null>(null);
  const tabStripRef = useRef<HTMLDivElement | null>(null);
  useHorizontalWheelScroll(tabStripRef);

  const indicatorKey = `${selectedId}\u0000${syncedIds.join('\u0000')}`;
  const indicator = useSlidingIndicator(
    tabStripRef,
    '[data-agent-tab-selected="true"]',
    indicatorKey,
  );

  const focusTab = (id: string | null) => {
    window.setTimeout(() => {
      if (id) tabRefs.current.get(id)?.focus();
      else plusRef.current?.focus();
    }, 0);
  };

  const selectTab = (id: string) => {
    void openConversation(id);
  };

  const closeTab = (id: string) => {
    if (id === mainId) return;
    const closingSelected = id === selectedId;
    const { tabs: next, neighborId } = removeAgentConversationTab(syncedIds, id);
    onOpenTabIdsChange(next);
    if (closingSelected && neighborId) {
      void openConversation(neighborId);
      focusTab(neighborId);
    } else if (closingSelected) {
      useChatStore.getState().clearActiveConversation();
      focusTab(null);
    }
  };

  const createTab = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const id = await startNewConversation('agent', { agentId: agent.id });
      if (id) focusTab(id);
    } finally {
      setCreating(false);
    }
  };

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLElement>, id: string) => {
    const tablist = event.currentTarget.closest('[role="tablist"]');
    const items = tablist
      ? Array.from(tablist.querySelectorAll<HTMLElement>('[role="tab"]'))
      : [];
    const index = items.indexOf(event.currentTarget);
    const focusAt = (nextIndex: number) => {
      const element = items[nextIndex];
      if (!element) return;
      event.preventDefault();
      element.focus();
    };

    switch (event.key) {
      case 'ArrowRight':
        focusAt((index + 1) % items.length);
        break;
      case 'ArrowLeft':
        focusAt((index - 1 + items.length) % items.length);
        break;
      case 'Home':
        focusAt(0);
        break;
      case 'End':
        focusAt(items.length - 1);
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        selectTab(id);
        break;
      case 'Delete':
      case 'Backspace':
        event.preventDefault();
        closeTab(id);
        break;
      default:
        break;
    }
  };

  const middleClickClose = (id: string) => ({
    onAuxClick: (event: ReactMouseEvent<HTMLElement>) => {
      if (event.button !== 1) return;
      event.preventDefault();
      closeTab(id);
    },
  });

  /** Shared close affordance: overlays the title end and fades in on hover/focus. */
  const closeButtonClass = cn(
    'ui-btn-capsule-hover flex size-7 shrink-0 items-center justify-center rounded-lg text-foreground-subtle',
    'opacity-100',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
    'lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100',
  );

  const tabCloseOverlay = (closeLabel: string, onClose: () => void, compact: boolean) => {
    if (compact) {
      return (
        <button
          type="button"
          aria-label={closeLabel}
          tabIndex={-1}
          onClick={onClose}
          className={cn(closeButtonClass, 'mr-0.5 shrink-0')}
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      );
    }
    return (
      <>
        <span
          aria-hidden
          data-agent-tab-scrim=""
          className={cn(
            'pointer-events-none absolute inset-y-0 right-0 z-[2] w-9 rounded-r-xl bg-linear-to-l from-surface-hover to-transparent',
            'opacity-100 transition-opacity duration-150 motion-reduce:transition-none',
            'lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100',
          )}
        />
        <div className="absolute right-0.5 top-1/2 z-10 -translate-y-1/2">
          <button
            type="button"
            aria-label={closeLabel}
            tabIndex={-1}
            onClick={onClose}
            className={closeButtonClass}
          >
            <X aria-hidden="true" className="size-3.5" />
          </button>
        </div>
      </>
    );
  };

  const model = modelLabel(providers, conversation.providerId, conversation.modelId);
  const role = agent.role.trim();
  const subtitle = role ? `${role} · ${model}` : model;

  const tabTitle = (tab: Conversation) =>
    tab.isMain && isDefaultMainConversationTitle(tab.title, t('threads.main'))
      ? t('threads.main')
      : tab.title;

  const renderTab = (tab: Conversation) => {
    const selected = tab.id === selectedId;
    const isMain = tab.isMain === true || tab.id === mainId;
    const title = tabTitle(tab);
    const compact = !isMain && isSmallTabText(title);
    const running = isConversationRunning(tab.id);
    const activeTask = selected && taskActive;
    const runningActivity = running || activeTask;
    const tooltip = isMain ? `${title} · ${agent.name} — ${subtitle}` : title;

    return (
      <div
        key={tab.id}
        role="presentation"
        data-agent-tab-selected={selected ? 'true' : undefined}
        {...(isMain ? {} : middleClickClose(tab.id))}
        className={cn(
          'group relative z-[1] flex h-8 w-max max-w-44 shrink-0 animate-fade-in items-center rounded-xl transition-colors duration-150 motion-reduce:animate-none',
          selected
            ? 'text-foreground'
            : 'text-foreground-muted hover:bg-surface-hover hover:text-foreground',
        )}
      >
        <button
          type="button"
          role="tab"
          id={`agent-tab-${tab.id}`}
          aria-label={title}
          aria-selected={selected}
          aria-controls={AGENT_CONVERSATION_PANEL_ID}
          title={tooltip}
          tabIndex={selected ? 0 : -1}
          ref={addTabRef(tab.id)}
          onClick={() => selectTab(tab.id)}
          onKeyDown={(event) => handleTabKeyDown(event, tab.id)}
          className={cn(
            'ui-code-tab-trigger flex h-full min-w-0 flex-1 cursor-pointer select-none items-center gap-1.5 text-left text-[12px] font-medium',
            compact ? 'rounded-l-xl pl-2.5 pr-1' : 'rounded-xl px-2.5',
            'outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
          )}
        >
          {isMain ? (
            <AgentAvatar
              avatar={agent.avatar}
              size="xs"
              activity={runningActivity ? 'running' : 'idle'}
            />
          ) : (
            <MessagesSquare
              aria-hidden
              className={cn(
                'size-3.5 shrink-0',
                runningActivity ? 'text-accent' : 'text-foreground-subtle',
              )}
              strokeWidth={1.75}
            />
          )}
          <span className="truncate">{title}</span>
          {running ? (
            <AgentActivityDots label={t('threadHeader.running')} />
          ) : activeTask && taskMeta ? (
            <span role="status" aria-label={t(taskMeta.labelKey as never)}>
              <Loader2
                aria-hidden="true"
                className="size-3 animate-spin motion-reduce:animate-none"
                strokeWidth={1.75}
              />
            </span>
          ) : null}
        </button>
        {isMain
          ? null
          : tabCloseOverlay(
              t('tabs.close', { title }),
              () => closeTab(tab.id),
              compact,
            )}
      </div>
    );
  };

  return (
    <header className="flex shrink-0 flex-col bg-background">
      <LayoutTopRow
        className="px-3"
        leading={
          <div className="flex w-full min-w-0 flex-auto items-center gap-1.5">
            <div
              ref={tabStripRef}
              role="tablist"
              aria-label={t('tabs.label')}
              onMouseDown={(event) => {
                // Suppress WebView2 autoscroll on middle click.
                if (event.button === 1) event.preventDefault();
              }}
              className="scrollbar-none relative flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto px-0.5"
            >
              <span
                aria-hidden="true"
                data-agent-tab-indicator=""
                data-ready={indicator.ready ? 'true' : 'false'}
                className="ui-code-tab-indicator"
                style={
                  indicator.placed
                    ? {
                        width: indicator.width,
                        height: indicator.height,
                        transform: `translate3d(${indicator.left}px, ${indicator.top}px, 0)`,
                        borderRadius: indicator.radius || undefined,
                        opacity: 1,
                      }
                    : { opacity: 0 }
                }
              />
              {tabs.map(renderTab)}
            </div>
            <IconButton
              ref={plusRef}
              label={t('tabs.newConversation')}
              title={t('tabs.newConversation')}
              size="sm"
              variant="ghost"
              disabled={creating}
              onClick={() => void createTab()}
            >
              <Plus aria-hidden="true" className="size-4" strokeWidth={1.75} />
            </IconButton>
          </div>
        }
      >
        <div className="flex shrink-0 items-center gap-1">
          <AgentComputerControl conversationId={conversation.id} />
          <div className="flex shrink-0 items-center gap-0.5">
            <AgentSubagentsDialog conversationId={conversation.id} iconOnly />
            <Slot
              name="agent.header.actions"
              owner={{ agentId: agent.id, conversationId: conversation.id }}
            />
            <AgentConversationWorkspace
              conversation={conversation}
              busy={turnActive}
              onChanged={(updated) => {
                useChatStore.setState((state) => ({
                  conversations: state.conversations.map((item) =>
                    item.id === updated.id ? updated : item,
                  ),
                }));
              }}
            />
          </div>
          {/* Agent threads always use the Code profile, including the internal
              workspace, so context health belongs in the thread header too. */}
          <CodeContextMeterChip conversationId={conversation.id} showCache={false} />
          {conversation.workspaceId ? (
            <IconButton
              label={
                workspacePanelActive
                  ? t('threadHeader.collapseWorkspace')
                  : t('threadHeader.openWorkspace')
              }
              title={
                workspacePanelActive
                  ? t('threadHeader.collapseWorkspace')
                  : t('threadHeader.openWorkspace')
              }
              size="sm"
              variant="ghost"
              active={workspacePanelActive}
              onClick={() => {
                setRightPanel('workspace');
                setCodePanelOpen(!workspacePanelActive);
                if (!workspacePanelActive) setPanelOpen(false);
              }}
            >
              <FolderKanban aria-hidden="true" className="size-4" strokeWidth={1.75} />
            </IconButton>
          ) : null}
          <IconButton
            label={t('threadHeader.editAgent')}
            title={t('threadHeader.editAgent')}
            size="sm"
            onClick={() => openEditor({ mode: 'edit', agentId: agent.id })}
          >
            <Pencil className="size-4" aria-hidden="true" strokeWidth={1.75} />
          </IconButton>
          <AgentPanelButton />
        </div>
      </LayoutTopRow>
    </header>
  );
}

export default AgentTabsHeader;
