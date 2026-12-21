import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, FolderKanban, Loader2, Pencil } from 'lucide-react';

import { AgentAvatar } from './AgentAvatar';
import { AgentActivityDots } from './AgentActivityDots';
import { AgentComputerControl } from './AgentComputerControl';
import { AgentConversationWorkspace } from './AgentConversationWorkspace';
import { AgentSubagentsDialog } from './AgentSubagentsDialog';
import { TASK_TERMINAL_STATUSES, taskStatusMeta } from './agentTaskStatus';
import { modelLabel } from './agentUtils';
import { CodeContextMeterChip } from '@/components/code/CodeAgentWidgets';
import { Slot } from '@/components/plugins/ui/Slot';
import { Badge, IconButton } from '@/components/ui';
import { api } from '@/lib/api';
import { useAppStore, useChatStore, useUiStore } from '@/lib/store';
import type {
  Agent,
  AgentTaskStatus,
  AgentTaskUpdatedEvent,
  Conversation,
} from '@/lib/types';

export function AgentThreadHeader({
  agent,
  conversation,
  onBack,
}: {
  agent: Agent;
  conversation: Conversation;
  onBack: () => void;
}) {
  const { t } = useTranslation('agents');
  const providers = useAppStore((state) => state.providers);
  const turnActive = useChatStore(
    (state) =>
      Boolean(state.streamsByConversation[conversation.id]) ||
      Boolean(state.pendingTurnsByConversation[conversation.id]),
  );
  const [taskStatus, setTaskStatus] = useState<AgentTaskStatus | null>(null);
  const taskId = conversation.taskId;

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

  const taskMeta = taskStatus ? taskStatusMeta(taskStatus) : null;
  const taskActive = taskStatus ? !TASK_TERMINAL_STATUSES.includes(taskStatus) : false;
  const openEditor = useUiStore((state) => state.openAgentEditor);
  const setPanelOpen = useUiStore((state) => state.setAgentPanelOpen);
  const rightPanel = useUiStore((state) => state.agentRightPanel);
  const setRightPanel = useUiStore((state) => state.setAgentRightPanel);
  const codePanelOpen = useUiStore((state) => state.codePanelOpen);
  const setCodePanelOpen = useUiStore((state) => state.setCodePanelOpen);
  const workspacePanelActive = codePanelOpen && rightPanel === 'workspace';
  const model = modelLabel(providers, conversation.providerId, conversation.modelId);
  const role = agent.role.trim();
  const subtitle = role ? `${role} · ${model}` : model;
  return (
    <header className="shrink-0 px-3 pb-2 pt-0.5">
      <div className="ui-info-card flex min-h-12 min-w-0 items-center gap-2.5 rounded-2xl bg-surface/70 px-2 py-1 backdrop-blur-sm">
        <IconButton
          label={t('threadHeader.back')}
          title={t('threadHeader.back')}
          size="sm"
          variant="ghost"
          onClick={onBack}
          className="size-8 shrink-0 rounded-xl"
        >
          <ArrowLeft className="size-4" strokeWidth={1.75} />
        </IconButton>
        <AgentAvatar
          avatar={agent.avatar}
          size="md"
          activity={turnActive || taskActive ? 'running' : 'idle'}
        />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              title={agent.name}
              className="min-w-0 truncate text-[13.5px] font-semibold leading-5 tracking-tight text-foreground"
            >
              {agent.name}
            </span>
            {!taskId && turnActive ? (
              <Badge variant="accent" size="sm" className="gap-1 px-2">
                <AgentActivityDots label={t('threadHeader.running')} />
                <span aria-hidden>{t('threadHeader.running')}</span>
              </Badge>
            ) : null}
            {taskMeta ? (
              <Badge variant={taskMeta.badge} size="sm" className="gap-1 px-2">
                {taskActive ? (
                  <Loader2
                    aria-hidden
                    className="size-3 animate-spin motion-reduce:animate-none"
                    strokeWidth={1.75}
                  />
                ) : null}
                {t(taskMeta.labelKey as never)}
              </Badge>
            ) : null}
          </div>
          <p
            title={subtitle}
            className="mt-0.5 truncate text-[11.5px] leading-4 text-foreground-muted"
          >
            {subtitle}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <AgentComputerControl conversationId={conversation.id} />
          <div className="flex shrink-0 items-center gap-0.5">
            <AgentSubagentsDialog conversationId={conversation.id} iconOnly />
            <Slot
              name="agent.header.actions"
              owner={{ agentId: agent.id, conversationId: conversation.id }}
            />
            <AgentConversationWorkspace conversation={conversation} busy={turnActive} onChanged={(updated) => {
              useChatStore.setState((state) => ({
                conversations: state.conversations.map((item) => item.id === updated.id ? updated : item),
              }));
            }} />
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
              className="rounded-xl"
              onClick={() => {
                setRightPanel('workspace');
                setCodePanelOpen(!workspacePanelActive);
                if (!workspacePanelActive) setPanelOpen(false);
              }}
            >
              <FolderKanban className="size-4" strokeWidth={1.75} />
            </IconButton>
          ) : null}
          <span
            aria-hidden
            className="mx-0.5 hidden h-4 w-px rounded-full bg-border sm:block"
          />
          <IconButton
            label={t('threadHeader.editAgent')}
            title={t('threadHeader.editAgent')}
            size="sm"
            className="rounded-xl"
            onClick={() => openEditor({ mode: 'edit', agentId: agent.id })}
          >
            <Pencil className="size-4" aria-hidden strokeWidth={1.75} />
          </IconButton>
        </div>
      </div>
    </header>
  );
}
