import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ArchiveRestore, ArrowLeft, MessagesSquare } from 'lucide-react';

import { AgentChannelDialog } from './AgentChannelDialog';
import { AgentChannelView } from './AgentChannelView';
import { AgentEditorPage } from './AgentEditorPage';
import { AgentHome, AgentWelcome } from './AgentHome';
import { AgentOverviewView } from './AgentOverviewView';
import { AgentRoutinesView } from './AgentRoutinesView';
import { AgentSuggestionStrip } from './AgentSuggestionStrip';
import { AgentStatsView } from './AgentStatsView';
import { AgentTabsHeader } from './AgentTabsHeader';
import { AgentTopBar } from './AgentTopBar';
import { AgentWorkView } from './AgentWorkView';
import { TeamView } from './TeamView';
import { AGENT_CONVERSATION_PANEL_ID } from './agentTabs';
import { isDefaultMainConversationTitle } from './agentUtils';
import { ChatView } from '@/components/chat/ChatView';
import {
  CodeCommitHistoryView,
  CodeDiffView,
  CodeFileView,
  CodePlanView,
} from '@/components/code';
import { GoalPanel } from '@/components/code/GoalPanel';
import { Button, IconButton } from '@/components/ui';
import {
  selectAgent,
  useAgentStore,
  useChatStore,
  useUiStore,
} from '@/lib/store';
import type { Agent, AgentChannel } from '@/lib/types';

function ArchivedAgentHome({ agent }: { agent: Agent }) {
  const { t } = useTranslation('agents');
  const restore = useAgentStore((state) => state.restore);
  const conversations = useChatStore((state) => state.conversations);
  const threads = conversations.filter(
    (conversation) =>
      conversation.mode === 'agent' &&
      conversation.agentId === agent.id &&
      !conversation.channelId,
  );
  return (
    <div className="flex h-full min-h-0 items-center justify-center overflow-y-auto px-6 py-10">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-surface-hover text-foreground-muted">
          <MessagesSquare className="size-6" />
        </div>
        <h1 className="mt-5 text-xl font-semibold tracking-tight">{agent.name}</h1>
        <p className="mt-1 text-[13px] text-foreground-muted">
          {t('workspaceView.archivedRole', { role: agent.role })}
        </p>
        <p className="mt-4 text-[13px] leading-relaxed text-foreground-muted">
          {t('workspaceView.archivedDescription', { count: threads.length })}
        </p>
        <Button className="mt-6" onClick={() => void restore(agent.id)}>
          <ArchiveRestore className="mr-1.5 size-4" />
          {t('workspaceView.restoreAgent')}
        </Button>
      </div>
    </div>
  );
}

/** Central Code views opened from the agent workspace panel (diff/file/plan/
 * commits/goal). The conversation itself stays mounted underneath so returning
 * never loses the draft or scroll position. */
function AgentCodeView({ conversationId }: { conversationId: string }) {
  const { t } = useTranslation('agents');
  const codeView = useUiStore((state) => state.codeView);
  const setCodeView = useUiStore((state) => state.setCodeView);
  const diffTab = useUiStore((state) => state.codeDiffTab);
  const fileTab = useUiStore((state) => state.codeFileTab);
  const planTab = useUiStore((state) => state.codePlanTab);
  const commitsTab = useUiStore((state) => state.codeCommitsTab);
  const selectCommit = useUiStore((state) => state.selectCodeCommit);

  if (codeView === 'diff' && diffTab) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <AgentCodeViewHeader title={t('workspaceView.changes')} onBack={() => setCodeView('session')} />
        <CodeDiffView target={diffTab} className="min-h-0 flex-1" />
      </div>
    );
  }
  if (codeView === 'file' && fileTab) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <AgentCodeViewHeader title={fileTab.path} onBack={() => setCodeView('session')} />
        <CodeFileView target={fileTab} className="min-h-0 flex-1" />
      </div>
    );
  }
  if (codeView === 'plan' && planTab) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <AgentCodeViewHeader title={t('workspaceView.plan')} onBack={() => setCodeView('session')} />
        <CodePlanView tab={planTab} className="min-h-0 flex-1" />
      </div>
    );
  }
  if (codeView === 'commits' && commitsTab) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <AgentCodeViewHeader title={t('workspaceView.history')} onBack={() => setCodeView('session')} />
        <CodeCommitHistoryView
          target={commitsTab}
          onSelect={(revision) => selectCommit(revision)}
          className="min-h-0 flex-1"
        />
      </div>
    );
  }
  if (codeView === 'goal') {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <AgentCodeViewHeader title={t('workspaceView.goal')} onBack={() => setCodeView('session')} />
        <GoalPanel conversationId={conversationId} className="min-h-0 flex-1" />
      </div>
    );
  }
  return null;
}

function AgentCodeViewHeader({ title, onBack }: { title: string; onBack: () => void }) {
  const { t } = useTranslation('agents');
  return (
    <header className="shrink-0 px-3 pb-2 pt-0.5">
      <div className="ui-info-card flex min-h-12 min-w-0 items-center gap-2.5 rounded-2xl bg-surface/70 px-2 py-1 backdrop-blur-sm">
        <IconButton
          label={t('workspaceView.backToConversation')}
          title={t('workspaceView.backToConversation')}
          size="sm"
          variant="ghost"
          onClick={onBack}
          className="size-8 shrink-0 rounded-xl"
        >
          <ArrowLeft className="size-4" strokeWidth={1.75} />
        </IconButton>
        <p
          title={title}
          className="min-w-0 flex-1 truncate text-[13px] font-semibold tracking-tight text-foreground"
        >
          {title}
        </p>
      </div>
    </header>
  );
}

/**
 * Adds the layout's single 40px chrome row above an agent surface. Every
 * Agentes state goes through it so the brand, the global actions and the
 * reserved window-controls corner are always present. Active agent
 * conversations pass the Code-style tab header (`AgentTabsHeader`); other
 * surfaces use `AgentTopBar`.
 */
function AgentSurface({
  title,
  header,
  children,
}: {
  title?: string;
  header?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      {header ?? <AgentTopBar title={title} />}
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </div>
  );
}

export function AgentWorkspace() {
  const { t } = useTranslation('agents');
  const activeAgentId = useUiStore((state) => state.activeAgentId);
  const activeChannelId = useUiStore((state) => state.activeChannelId);
  const agentView = useUiStore((state) => state.agentView);
  const agentEditor = useUiStore((state) => state.agentEditor);
  const setActiveChannelId = useUiStore((state) => state.setActiveChannelId);
  const [editingChannel, setEditingChannel] = useState<AgentChannel | null>(null);
  const [channelRevision, setChannelRevision] = useState(0);
  const [tabsByAgent, setTabsByAgent] = useState<Record<string, string[]>>({});
  const agent = useAgentStore((state) => selectAgent(state, activeAgentId));
  const agentId = agent?.id ?? null;
  const handleOpenTabIdsChange = useCallback(
    (ids: string[]) => {
      if (!agentId) return;
      setTabsByAgent((current) => ({ ...current, [agentId]: ids }));
    },
    [agentId],
  );
  const editorAgent = useAgentStore((state) =>
    agentEditor?.mode === 'edit' ? selectAgent(state, agentEditor.agentId) : null,
  );
  const conversations = useChatStore((state) => state.conversations);
  const activeId = useChatStore((state) => state.activeId);
  const clearActiveConversation = useChatStore((state) => state.clearActiveConversation);
  const openConversation = useChatStore((state) => state.openConversation);
  const startNewConversation = useChatStore((state) => state.startNewConversation);
  const streaming = useChatStore((state) => state.streaming);
  const processQueue = useChatStore((state) => state.processQueue);
  const openEditor = useUiStore((state) => state.openAgentEditor);
  const codeView = useUiStore((state) => state.codeView);
  const codeDiffTab = useUiStore((state) => state.codeDiffTab);
  const codeFileTab = useUiStore((state) => state.codeFileTab);
  const codePlanTab = useUiStore((state) => state.codePlanTab);
  const codeCommitsTab = useUiStore((state) => state.codeCommitsTab);
  const activeConversation = activeId
    ? conversations.find((conversation) => conversation.id === activeId)
    : undefined;
  const isThread =
    Boolean(agent) &&
    activeConversation?.mode === 'agent' &&
    !activeConversation.channelId &&
    activeConversation.agentId === agent?.id;
  const mainConversation = agent
    ? conversations.find(
        (conversation) =>
          conversation.mode === 'agent' &&
          conversation.agentId === agent.id &&
          !conversation.channelId &&
          conversation.isMain,
      )
    : undefined;
  const showCodeCenter =
    Boolean(activeConversation?.workspaceId) &&
    ((codeView === 'diff' && codeDiffTab !== null) ||
      (codeView === 'file' && codeFileTab !== null) ||
      (codeView === 'plan' && codePlanTab !== null) ||
      (codeView === 'commits' && codeCommitsTab !== null) ||
      codeView === 'goal');

  /* Title of the layout's chrome row: non-conversation surfaces use
     `AgentTopBar` with the agent or view name; active agent conversations use
     `AgentTabsHeader`, where the title lives in the selected tab. */
  const chromeTitle = agentEditor
    ? (editorAgent?.name ??
      t(agentEditor.mode === 'create' ? 'editor.titleCreate' : 'editor.titleEdit'))
    : activeChannelId
      ? undefined
      : isThread && activeConversation
        ? activeConversation.isMain &&
          isDefaultMainConversationTitle(activeConversation.title, t('threads.main'))
          ? t('threads.main')
          : activeConversation.title
        : agent
          ? agent.name
          : agentView === 'overview'
            ? t('overview.title')
            : agentView === 'stats'
              ? t('team.stats')
              : agentView === 'work'
                ? t('workView.title')
                : agentView === 'routines'
                  ? t('panel.tabs.routines')
                  : t('team.title');

  // A layout switch can leave the Chat/Code active id around for one paint. It
  // must never leak into the Agentes composer as an invisible send target.
  useEffect(() => {
    if (agent && activeId && !isThread) clearActiveConversation();
  }, [agent, activeId, isThread, clearActiveConversation]);

  // Clicking a persona (or returning from the editor/palette with no active
  // thread) lands on the pinned main conversation, which seeds the first tab.
  useEffect(() => {
    if (!agent || agent.archivedAt !== null) return;
    if (agentEditor || activeChannelId) return;
    if (isThread || !mainConversation) return;
    void openConversation(mainConversation.id);
  }, [activeChannelId, agent, agentEditor, isThread, mainConversation, openConversation]);

  // A queue that survived a layout switch drains when the thread is opened
  // again, as long as no other turn is running.
  useEffect(() => {
    if (streaming) return;
    if (!activeId || activeConversation?.mode !== 'agent') return;
    void processQueue(activeId);
  }, [activeConversation?.mode, activeId, processQueue, streaming]);

  if (agentEditor) {
    return (
      <AgentSurface title={chromeTitle}>
        <div className="min-h-0 flex-1">
          <AgentEditorPage />
        </div>
      </AgentSurface>
    );
  }

  if (activeChannelId) {
    return (
      <AgentSurface title={chromeTitle}>
        <AgentChannelView
          key={`${activeChannelId}-${channelRevision}`}
          channelId={activeChannelId}
          onBack={() => setActiveChannelId(null)}
          onEdit={(channel) => setEditingChannel(channel)}
        />
        <AgentChannelDialog
          channel={editingChannel}
          open={editingChannel !== null}
          onOpenChange={(open) => !open && setEditingChannel(null)}
          onSaved={() => {
            setEditingChannel(null);
            setChannelRevision((current) => current + 1);
            window.dispatchEvent(new CustomEvent('zylara:channels-changed'));
          }}
          onDeleted={() => {
            setEditingChannel(null);
            setActiveChannelId(null);
            window.dispatchEvent(new CustomEvent('zylara:channels-changed'));
          }}
        />
      </AgentSurface>
    );
  }

  if (!agent) {
    return (
      <AgentSurface title={chromeTitle}>
        {agentView === 'overview' ? (
          <AgentOverviewView />
        ) : agentView === 'stats' ? (
          <AgentStatsView />
        ) : agentView === 'work' ? (
          <AgentWorkView />
        ) : agentView === 'routines' ? (
          <AgentRoutinesView />
        ) : (
          <TeamView />
        )}
      </AgentSurface>
    );
  }
  if (agent.archivedAt !== null) {
    return (
      <AgentSurface title={chromeTitle}>
        <div className="relative min-h-0 flex-1">
          <ArchivedAgentHome agent={agent} />
        </div>
      </AgentSurface>
    );
  }

  const tabsHeader = activeConversation ? (
    <AgentTabsHeader
      agent={agent}
      conversation={activeConversation}
      openTabIds={tabsByAgent[agent.id] ?? []}
      onOpenTabIdsChange={handleOpenTabIdsChange}
    />
  ) : null;

  if (isThread && activeConversation && showCodeCenter) {
    return (
      <AgentSurface title={chromeTitle} header={tabsHeader}>
        <div
          id={AGENT_CONVERSATION_PANEL_ID}
          role="tabpanel"
          className="min-h-0 flex-1"
        >
          <AgentCodeView conversationId={activeConversation.id} />
        </div>
      </AgentSurface>
    );
  }

  if (isThread && activeConversation) {
    return (
      <AgentSurface title={chromeTitle} header={tabsHeader}>
        <div
          id={AGENT_CONVERSATION_PANEL_ID}
          role="tabpanel"
          className="flex min-h-0 flex-1 flex-col"
        >
          <AgentSuggestionStrip conversationId={activeConversation.id} />
          <div className="min-h-0 flex-1">
            <ChatView
              key={activeConversation.id}
              welcome={
                <AgentWelcome
                  agent={agent}
                  threads={[]}
                  onNewConversation={() =>
                    void startNewConversation('agent', { agentId: agent.id })
                  }
                  onEdit={() => openEditor({ mode: 'edit', agentId: agent.id })}
                  onOpenThread={(id) => void openConversation(id)}
                />
              }
            />
          </div>
        </div>
      </AgentSurface>
    );
  }

  return (
    <AgentSurface title={chromeTitle}>
      <div className="relative min-h-0 flex-1">
        <AgentHome agent={agent} />
      </div>
    </AgentSurface>
  );
}
