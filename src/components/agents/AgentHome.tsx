import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  ArrowUpRight,
  Cpu,
  Gauge,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  Pin,
  Sparkles,
} from 'lucide-react';

import { AgentAvatar } from './AgentAvatar';
import { AgentIconTile, AgentSurface } from './AgentSurfaces';
import { useReduceMotion } from '@/components/layout/hooks';
import { Slot } from '@/components/plugins/ui/Slot';
import { ComponentSlot } from '@/components/plugins/ui/Slot';
import type { PluginComponent } from '@/lib/plugins/ui/types';
import {
  formatUsageCost,
  formatUsageTokens,
  localizedDepartment,
  modelLabel,
  relativeTime,
} from './agentUtils';
import { ChatView } from '@/components/chat/ChatView';
import { Button } from '@/components/ui';
import { api } from '@/lib/api';
import { useAppStore, useChatStore, useUiStore } from '@/lib/store';
import type { Agent, AgentUsage, Conversation } from '@/lib/types';
import { compareConversationOrder, cn } from '@/lib/utils';

type Translate = TFunction<'agents'>;

function permissionLabel(mode: string, t: Translate): string {
  switch (mode) {
    case 'read_only':
      return t('permissions.readOnly');
    case 'review':
      return t('permissions.review');
    case 'edit':
      return t('permissions.edit');
    case 'autonomous':
      return t('permissions.autonomous');
    default:
      return mode;
  }
}

function fillComposer(text: string) {
  window.dispatchEvent(new CustomEvent<string>('zylara:suggest', { detail: text }));
}

/** Billing snapshot of the persona; refreshed after edits and agent switches. */
function useAgentUsage(agentId: string, updatedAt: number): AgentUsage | null {
  const [usage, setUsage] = useState<AgentUsage | null>(null);
  useEffect(() => {
    let disposed = false;
    void api
      .getAgentUsage(agentId)
      .then((value) => {
        if (!disposed) setUsage(value);
      })
      .catch(() => {
        if (!disposed) setUsage(null);
      });
    return () => {
      disposed = true;
    };
  }, [agentId, updatedAt]);
  return usage;
}

export function AgentWelcome({
  agent,
  threads,
  onNewConversation,
  onEdit,
  onOpenThread,
  onOpenMain,
}: {
  agent: Agent;
  threads: Conversation[];
  onNewConversation: () => void;
  onEdit: () => void;
  onOpenThread: (id: string) => void;
  onOpenMain?: () => void;
}) {
  const { t } = useTranslation('agents');
  const reduceMotion = useReduceMotion();
  const providers = useAppStore((state) => state.providers);
  const usage = useAgentUsage(agent.id, agent.updatedAt);
  const openAvatarEditor = useUiStore((state) => state.openAgentAvatarEditor);
  const startersId = useId();
  const recentId = useId();
  const department = agent.department ? localizedDepartment(agent.department) : '';
  const roleLine = [agent.role.trim(), department].filter(Boolean).join(' · ');
  return (
    <div className="relative isolate flex min-h-full w-full flex-col items-center justify-center self-stretch overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="agent-grid absolute inset-0" />
      </div>

      <div className="relative z-10 mx-auto flex w-full max-w-2xl flex-col items-center px-5 pb-10 pt-6 text-center sm:px-6 sm:pt-10">
        <div className="agent-reveal flex w-full flex-col items-center">
          <button
            type="button"
            aria-label={t('home.customizeAvatarAria', { name: agent.name })}
            onClick={() => openAvatarEditor(agent.id)}
            className="group relative rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <AgentAvatar
              avatar={agent.avatar}
              size="lg"
              className="relative z-10 size-16 text-[34px]"
            />
            <span
              aria-hidden="true"
              className="absolute -bottom-1.5 -right-1.5 z-20 flex size-7 items-center justify-center rounded-xl bg-surface-raised text-foreground-muted opacity-0 shadow-sm ring-1 ring-inset ring-border transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
            >
              <Pencil className="size-3.5" strokeWidth={1.75} />
            </span>
          </button>
          <h1 className="mt-5 max-w-full break-words text-[32px] font-semibold leading-tight tracking-tight text-foreground">
            {agent.name}
          </h1>
          {roleLine ? (
            <p className="mt-1.5 max-w-full break-words text-[13px] text-foreground-muted">
              {roleLine}
            </p>
          ) : null}
          {agent.description ? (
            <p className="mt-3 max-w-xl break-words text-[15px] leading-relaxed text-foreground-muted">
              {agent.description}
            </p>
          ) : null}

          <div className="mt-5 flex max-w-full flex-wrap items-center justify-center gap-2">
            <span className="agent-frame flex max-w-full items-center gap-1.5 rounded-full bg-surface-raised/70 px-3 py-1.5 text-[11px] font-medium text-foreground-muted backdrop-blur-sm">
              <Cpu aria-hidden="true" className="size-3.5 shrink-0 text-accent" strokeWidth={1.75} />
              <span className="min-w-0 truncate">
                {modelLabel(providers, agent.providerId, agent.modelId)}
              </span>
            </span>
            {agent.workspaceId ? (
              <span className="agent-frame-strong flex max-w-full items-center gap-1.5 rounded-full bg-accent-soft/70 px-3 py-1.5 text-[11px] font-medium text-accent backdrop-blur-sm">
                <Pin aria-hidden="true" className="size-3 shrink-0" strokeWidth={1.75} />
                <span className="min-w-0 truncate">
                  {t('home.workspacePermission', {
                    permission: permissionLabel(agent.permissionMode, t),
                  })}
                </span>
              </span>
            ) : null}
            {usage && usage.turns > 0 ? (
              <span className="agent-frame flex max-w-full min-w-0 items-center gap-1.5 rounded-full bg-surface-raised/70 px-3 py-1.5 text-[11px] tabular-nums text-foreground-muted backdrop-blur-sm">
                <Gauge aria-hidden="true" className="size-3.5 shrink-0 text-accent" strokeWidth={1.75} />
                <span className="min-w-0 truncate">
                  {t('home.tokensCost', {
                    tokens: formatUsageTokens(usage.totalTokens),
                    cost: formatUsageCost(usage.cost),
                  })}
                </span>
              </span>
            ) : null}
          </div>

          <div className="mt-6 flex w-full flex-wrap items-center justify-center gap-2">
            <Button
              variant="primary"
              size="md"
              leftIcon={<MessageSquarePlus aria-hidden="true" className="size-4" strokeWidth={1.75} />}
              onClick={onNewConversation}
            >
              {t('home.newConversation')}
            </Button>
            {onOpenMain ? (
              <Button
                size="md"
                variant="secondary"
                aria-label={t('home.openMainAria')}
                leftIcon={<Pin aria-hidden="true" className="size-3.5" strokeWidth={1.75} />}
                onClick={onOpenMain}
              >
                {t('threads.main')}
              </Button>
            ) : null}
            <Button
              size="md"
              variant="ghost"
              leftIcon={<Pencil aria-hidden="true" className="size-3.5" strokeWidth={1.75} />}
              onClick={onEdit}
            >
              {t('home.editAgent')}
            </Button>
          </div>
        </div>

        {agent.starters.length > 0 ? (
          <section aria-labelledby={startersId} className="mt-8 w-full">
            <div
              className="agent-reveal mb-3 flex items-center justify-center gap-2"
              style={reduceMotion ? undefined : { animationDelay: '70ms' }}
            >
              <AgentIconTile icon={Sparkles} size="sm" />
              <h2
                id={startersId}
                className="text-[11px] font-semibold uppercase tracking-wider text-foreground-subtle"
              >
                {t('home.starters')}
              </h2>
            </div>
            <div className="grid w-full grid-cols-1 gap-3 text-left sm:grid-cols-2">
              {agent.starters.map((starter, index) => (
                <button
                  key={starter}
                  type="button"
                  onClick={() => fillComposer(starter)}
                  style={
                    reduceMotion ? undefined : { animationDelay: `${110 + index * 45}ms` }
                  }
                  className={cn(
                    'ui-card agent-reveal group flex items-start gap-3 overflow-hidden rounded-2xl bg-surface px-4 py-3.5 text-left',
                    'transition-colors duration-150 hover:bg-surface-hover',
                    !reduceMotion && 'agent-lift',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                  )}
                >
                  <AgentIconTile
                    icon={Sparkles}
                    tone="accent"
                    className={cn(
                      'transition-transform duration-150 ease-out-soft',
                      !reduceMotion && 'group-hover:scale-105',
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <span className="line-clamp-2 text-[13.5px] font-medium leading-relaxed text-foreground">
                        {starter}
                      </span>
                      <ArrowUpRight
                        aria-hidden="true"
                        className={cn(
                          'mt-0.5 size-3.5 shrink-0 text-foreground-subtle transition-colors duration-150 group-hover:text-accent',
                          !reduceMotion &&
                            'transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5',
                        )}
                      />
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {threads.length > 0 ? (
          <section aria-labelledby={recentId} className="relative mt-8 w-full text-left">
            <div
              className="agent-reveal mb-3 flex items-center gap-2 px-1"
              style={reduceMotion ? undefined : { animationDelay: '140ms' }}
            >
              <AgentIconTile icon={MessageSquare} size="sm" tone="neutral" />
              <h2
                id={recentId}
                className="text-[11px] font-semibold uppercase tracking-wider text-foreground-subtle"
              >
                {t('home.recentThreads')}
              </h2>
              <span className="ml-auto rounded-full bg-surface-hover/70 px-1.5 text-[10px] font-medium leading-4 tabular-nums text-foreground-subtle">
                {Math.min(threads.length, 4)}
              </span>
            </div>
            <AgentSurface className="overflow-hidden rounded-2xl">
              <ul>
                {threads.slice(0, 4).map((thread) => (
                  <li key={thread.id} className="border-b border-border/60 last:border-b-0">
                    <button
                      type="button"
                      onClick={() => onOpenThread(thread.id)}
                      className="group flex min-h-14 w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-surface-hover/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40 sm:px-4"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-foreground">
                          {thread.title}
                        </span>
                        {thread.preview ? (
                          <span className="mt-0.5 block truncate text-[11px] text-foreground-muted">
                            {thread.preview}
                          </span>
                        ) : null}
                      </span>
                      <span className="hidden shrink-0 text-[11px] text-foreground-subtle sm:block">
                        {relativeTime(thread.updatedAt)}
                      </span>
                      <ArrowUpRight
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-foreground-subtle transition-transform duration-200 ease-out-soft group-hover:-translate-y-0.5 group-hover:text-accent"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            </AgentSurface>
          </section>
        ) : null}
      </div>
    </div>
  );
}

/** Home surface: the same ChatView/composer, with the agent hero as welcome. */
export function AgentHome({ agent }: { agent: Agent }) {
  const conversations = useChatStore((state) => state.conversations);
  const startNewConversation = useChatStore((state) => state.startNewConversation);
  const openConversation = useChatStore((state) => state.openConversation);
  const openEditor = useUiStore((state) => state.openAgentEditor);
  const threads = conversations
    .filter(
      (conversation) =>
        conversation.mode === 'agent' &&
        conversation.agentId === agent.id &&
        !conversation.channelId,
    )
    .sort(compareConversationOrder);
  const main = threads.find((thread) => thread.isMain) ?? null;
  const recentThreads = threads.filter((thread) => !thread.isMain);

  return (
    <Slot
      name="agent.thread.view.frame"
      owner={{ agentId: agent.id, conversationId: main?.id ?? null }}
    >
      <ComponentSlot
        name="agent.thread.view"
        fallback={ChatView as unknown as PluginComponent}
        props={{
          welcome: (
            <AgentWelcome
              agent={agent}
              threads={recentThreads}
              onNewConversation={() => void startNewConversation('agent', { agentId: agent.id })}
              onEdit={() => openEditor({ mode: 'edit', agentId: agent.id })}
              onOpenThread={(id) => void openConversation(id)}
              onOpenMain={main ? () => void openConversation(main.id) : undefined}
            />
          ),
          key: `agent-home-${agent.id}`,
        }}
      />
    </Slot>
  );
}
