import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Activity, AlertTriangle, ListChecks, MessageSquare, Server, Square, Timer } from 'lucide-react';

import { AgentAvatar } from './AgentAvatar';
import { AgentDialogBody } from './AgentDialogBody';
import { AgentIconTile } from './AgentSurfaces';
import { CodeSessionCards } from '@/components/code/CodeAgentWidgets';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui';
import { useAgentActivity } from '@/lib/agentActivity';
import { api } from '@/lib/api';
import { useAgentStore, useChatStore, useCodeStore, useUiStore } from '@/lib/store';
import type { Conversation } from '@/lib/types';
import { taskStatusMeta } from './agentTaskStatus';

function elapsedLabel(startedAt: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${seconds % 60}s`;
}

function ActivitySection({
  id,
  title,
  count,
  children,
}: {
  id: string;
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3
          id={id}
          className="text-[11px] font-semibold uppercase tracking-wider text-foreground-subtle"
        >
          {title}
        </h3>
        <span className="rounded-full bg-surface-hover/70 px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-foreground-muted">
          {count}
        </span>
      </div>
      {children}
    </section>
  );
}

/** Global view of active turns, pending approvals/questions and tasks needing a human. */
export function AgentActivityDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('agents');
  const streams = useChatStore((state) => state.streamsByConversation);
  const conversations = useChatStore((state) => state.conversations);
  const openConversation = useChatStore((state) => state.openConversation);
  const stopConversation = useChatStore((state) => state.stopConversation);
  const stopAll = useChatStore((state) => state.stopAllTurns);
  const agents = useAgentStore((state) => state.agentsById);
  const codeSessions = useCodeStore((state) => state.byConversation);
  const { attentionTasks: tasks, activeTurns, error: tasksError } = useAgentActivity(open);
  const [, setClock] = useState(0);

  useEffect(() => {
    if (!open) return;
    const clock = window.setInterval(() => setClock((value) => value + 1), 1000);
    return () => window.clearInterval(clock);
  }, [open]);

  const entries = Object.values(streams);
  const backgroundTurns = activeTurns.filter(
    (turn) => !streams[turn.conversationId],
  );
  const approvals = Object.values(codeSessions).flatMap((session) =>
    session.approvals.map((approval) => ({ conversationId: session.conversationId, approval })),
  );
  const questions = Object.values(codeSessions).flatMap((session) =>
    session.questions.map((question) => ({ conversationId: session.conversationId, question })),
  );
  const mcpSetups = Object.values(codeSessions).flatMap((session) =>
    (session.mcpSetups ?? []).map((setup) => ({
      conversationId: session.conversationId,
      setup,
    })),
  );

  const focusConversation = async (conversationId: string) => {
    const conversation = conversations.find((entry) => entry.id === conversationId)
      ?? (await api.getConversation(conversationId).catch(() => null))?.conversation;
    if (conversation?.mode === 'agent') {
      useUiStore.getState().setLayoutMode('agent');
      useUiStore.getState().setActiveChannelId(null);
      if (conversation.agentId) {
        useUiStore.getState().setActiveAgentId(conversation.agentId);
      }
    } else if (conversation?.mode === 'code') {
      useUiStore.getState().setLayoutMode('code');
    } else if (conversation?.mode === 'chat') {
      useUiStore.getState().setLayoutMode('chat');
    }
    void openConversation(conversationId);
    onOpenChange(false);
  };

  const hasRunning = entries.length + backgroundTurns.length > 0;
  const attentionCount = approvals.length + questions.length + mcpSetups.length;
  const isEmpty =
    entries.length + backgroundTurns.length + attentionCount + tasks.length === 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader className="border-b border-border/70 pb-4 pr-12">
          <div className="flex items-start gap-3">
            <AgentIconTile icon={Activity} tone="accent" size="md" />
            <div className="min-w-0 flex-1">
              <DialogTitle className="text-[16px]">{t('activityDialog.title')}</DialogTitle>
              <DialogDescription className="mt-1 text-[12px] leading-relaxed">
                {t('activityDialog.description')}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <AgentDialogBody className="space-y-5 py-4">
          {hasRunning ? (
            <ActivitySection
              id="activity-running"
              title={t('activityDialog.running')}
              count={entries.length + backgroundTurns.length}
            >
              {entries.map((stream) => {
                const conversation = conversations.find(
                  (entry) => entry.id === stream.conversationId,
                );
                const agent = conversation?.agentId ? agents[conversation.agentId] : undefined;
                return (
                  <article
                    key={stream.turnId}
                    className="flex flex-wrap items-center gap-3 rounded-xl bg-surface/60 px-3 py-2.5 ring-1 ring-inset ring-border/50"
                  >
                    {agent ? (
                      <AgentAvatar avatar={agent.avatar} size="sm" />
                    ) : (
                      <AgentIconTile icon={Activity} tone="neutral" size="sm" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-foreground">
                        {agent?.name ?? t('activityDialog.session')} · {conversation?.title ?? stream.conversationId}
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-foreground-muted">
                        <Timer
                          aria-hidden="true"
                          strokeWidth={1.75}
                          className="size-3.5 shrink-0 text-accent"
                        />
                        <span>
                          {t('activityDialog.streamMeta', {
                            elapsed: elapsedLabel(stream.startedAt),
                            phase: stream.phase,
                            step: stream.step,
                          })}
                          {stream.turnKind === 'goal_round'
                            ? ` ${t('activityDialog.goalRound')}`
                            : ''}
                        </span>
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="shrink-0 hover:text-danger"
                      onClick={() => void stopConversation(stream.conversationId)}
                    >
                      <Square aria-hidden="true" strokeWidth={1.75} className="mr-1.5 size-3.5" />
                      {t('common:actions.stop')}
                    </Button>
                  </article>
                );
              })}
              {backgroundTurns.map((turn) => {
                const conversation = conversations.find(
                  (entry) => entry.id === turn.conversationId,
                );
                const agent = conversation?.agentId ? agents[conversation.agentId] : undefined;
                return (
                  <article
                    key={turn.turnId}
                    className="flex flex-wrap items-center gap-3 rounded-xl bg-surface/60 px-3 py-2.5 ring-1 ring-inset ring-border/50"
                  >
                    {agent ? (
                      <AgentAvatar avatar={agent.avatar} size="sm" />
                    ) : (
                      <AgentIconTile icon={Activity} tone="neutral" size="sm" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-foreground">
                        {agent?.name ?? t('agentFallback')} · {conversation?.title ?? turn.conversationId}
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-foreground-muted">
                        <Timer
                          aria-hidden="true"
                          strokeWidth={1.75}
                          className="size-3.5 shrink-0 text-foreground-muted"
                        />
                        <span>
                          {t('activityDialog.backgroundMeta', {
                            elapsed: elapsedLabel(turn.startedAt),
                          })}
                        </span>
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="shrink-0 hover:text-danger"
                      onClick={() => void stopConversation(turn.conversationId)}
                    >
                      <Square aria-hidden="true" strokeWidth={1.75} className="mr-1.5 size-3.5" />
                      {t('common:actions.stop')}
                    </Button>
                  </article>
                );
              })}
            </ActivitySection>
          ) : null}

          {attentionCount > 0 ? (
            <ActivitySection
              id="activity-attention"
              title={t('activityDialog.needsYou')}
              count={attentionCount}
            >
              {approvals.map(({ conversationId, approval }) => (
                <button
                  key={approval.id}
                  type="button"
                  onClick={() => void focusConversation(conversationId)}
                  className="flex w-full items-center gap-3 rounded-xl bg-warning-soft/55 px-3 py-2.5 text-left ring-1 ring-inset ring-warning/20 transition-colors hover:bg-warning-soft/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <AlertTriangle
                    aria-hidden="true"
                    strokeWidth={1.75}
                    className="size-4 shrink-0 text-warning"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-foreground">
                      {t('activityDialog.approvalTitle', { title: approval.title })}
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] text-foreground-muted">
                      {conversationLabel(conversations, conversationId)}
                    </span>
                  </span>
                  <Badge tone="warning">{t('activityDialog.review')}</Badge>
                </button>
              ))}
              {questions.map(({ conversationId, question }) => (
                <button
                  key={question.id}
                  type="button"
                  onClick={() => focusConversation(conversationId)}
                  className="flex w-full items-center gap-3 rounded-xl bg-surface/60 px-3 py-2.5 text-left ring-1 ring-inset ring-border/50 transition-colors hover:bg-surface-hover/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <MessageSquare
                    aria-hidden="true"
                    strokeWidth={1.75}
                    className="size-4 shrink-0 text-accent"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-foreground">
                      {t('askUser.aria')}
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] text-foreground-muted">
                      {question.questions[0]?.question ?? t('askUser.aria')}
                    </span>
                  </span>
                  <Badge tone="accent">{t('activityDialog.answer')}</Badge>
                </button>
              ))}
              {mcpSetups.map(({ conversationId, setup }) => (
                <button
                  key={setup.id}
                  type="button"
                  onClick={() => void focusConversation(conversationId)}
                  className="flex w-full items-center gap-3 rounded-xl bg-surface/60 px-3 py-2.5 text-left ring-1 ring-inset ring-border/50 transition-colors hover:bg-surface-hover/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <Server
                    aria-hidden="true"
                    strokeWidth={1.75}
                    className="size-4 shrink-0 text-accent"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-foreground">
                      {t('activityDialog.mcpSetupTitle', { name: setup.server.name })}
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] text-foreground-muted">
                      {conversationLabel(conversations, conversationId)}
                    </span>
                  </span>
                  <Badge tone="accent">{t('activityDialog.configure')}</Badge>
                </button>
              ))}
              {[...new Set([...approvals, ...questions, ...mcpSetups].map((entry) => entry.conversationId))].map((id) => (
                <CodeSessionCards key={id} conversationId={id} />
              ))}
            </ActivitySection>
          ) : null}

          {tasksError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl bg-danger-soft/70 px-3.5 py-3 text-[12px] leading-relaxed text-danger ring-1 ring-inset ring-danger/20"
            >
              <AlertTriangle
                aria-hidden="true"
                strokeWidth={1.75}
                className="mt-0.5 size-4 shrink-0"
              />
              <p className="min-w-0 flex-1 break-words">
                {t('activityDialog.tasksError', { error: tasksError })}
              </p>
            </div>
          ) : null}

          {tasks.length > 0 ? (
            <ActivitySection
              id="activity-tasks"
              title={t('activityDialog.tasksWaiting')}
              count={tasks.length}
            >
              {tasks.map((task) => {
                const meta = taskStatusMeta(task.status);
                return (
                  <button
                    key={task.id}
                    type="button"
                    disabled={!task.conversationId}
                    onClick={() => {
                      if (task.conversationId) void focusConversation(task.conversationId);
                    }}
                    className="flex w-full items-center gap-3 rounded-xl bg-surface/60 px-3 py-2.5 text-left ring-1 ring-inset ring-border/50 transition-colors hover:bg-surface-hover/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-default disabled:hover:bg-surface/60"
                  >
                    <ListChecks
                      aria-hidden="true"
                      strokeWidth={1.75}
                      className="size-4 shrink-0 text-accent"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-foreground">
                        {task.title}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-foreground-muted">
                        {agents[task.ownerAgentId]?.name ?? t('agentFallback')} ·{' '}
                        {t(meta.labelKey as never)}
                      </span>
                    </span>
                    <Badge tone={meta.badge}>{t('activityDialog.open')}</Badge>
                  </button>
                );
              })}
            </ActivitySection>
          ) : null}

          {isEmpty ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl bg-surface/60 px-4 py-8 text-center">
              <AgentIconTile icon={Activity} tone="neutral" size="md" />
              <p className="text-[13px] text-foreground-muted">
                {t('activityDialog.empty')}
              </p>
            </div>
          ) : null}
        </AgentDialogBody>

        <DialogFooter>
          <Button
            variant="danger"
            disabled={!hasRunning}
            onClick={() => void stopAll()}
          >
            <Square aria-hidden="true" strokeWidth={1.75} className="mr-1.5 size-4" />
            {t('activityDialog.stopAll')}
          </Button>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common:actions.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function conversationLabel(
  conversations: Conversation[],
  conversationId: string,
): string {
  return conversations.find((entry) => entry.id === conversationId)?.title ?? conversationId;
}
