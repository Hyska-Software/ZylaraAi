import { useEffect, useState } from 'react';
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
import { AgentAmbientBackdrop, AgentIconTile, AgentSurface } from './AgentSurfaces';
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
import { compareConversationOrder } from '@/lib/utils';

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
  const providers = useAppStore((state) => state.providers);
  const usage = useAgentUsage(agent.id, agent.updatedAt);
  const openAvatarEditor = useUiStore((state) => state.openAgentAvatarEditor);
  return (
    <div className="relative mx-auto flex w-full flex-col items-center pb-10 pt-6 sm:pt-10">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 -top-16 bottom-0 overflow-hidden"
      >
        <AgentAmbientBackdrop className="opacity-80" />
      </div>

      <div className="relative mx-auto flex w-full max-w-3xl flex-col items-center px-5 sm:px-6">
        <div className="relative flex w-full flex-col items-center py-7 text-center sm:py-9">
          <button
            type="button"
            aria-label={t('home.customizeAvatarAria', { name: agent.name })}
            onClick={() => openAvatarEditor(agent.id)}
            className="group relative rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <span
              aria-hidden="true"
              className="agent-halo pointer-events-none absolute -inset-3 rounded-full bg-accent/25 blur-xl"
            />
            <AgentAvatar avatar={agent.avatar} size="lg" className="relative z-10" />
            <span
              aria-hidden="true"
              className="absolute -bottom-1.5 -right-1.5 z-20 flex size-6 items-center justify-center rounded-full bg-surface-active text-foreground-muted opacity-0 shadow-sm transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
            >
              <Pencil className="size-3" />
            </span>
          </button>
          <h1 className="mt-4 max-w-full break-words text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            {agent.name}
          </h1>
          <p className="mt-1 max-w-full break-words text-[13px] text-foreground-muted">
            {agent.role}
            {agent.department ? ` · ${localizedDepartment(agent.department)}` : ''}
          </p>
          {agent.description ? (
            <p className="mt-3 max-w-xl break-words text-[14px] leading-relaxed text-foreground-muted">
              {agent.description}
            </p>
          ) : null}

          <div className="mt-5 flex max-w-full flex-wrap items-center justify-center gap-2">
            <span className="agent-frame flex max-w-full items-center gap-1.5 rounded-full bg-surface-raised/70 px-3 py-1.5 text-[11px] text-foreground-muted">
              <Cpu aria-hidden="true" className="size-3.5 shrink-0 text-accent" />
              <span className="min-w-0 truncate">
                {modelLabel(providers, agent.providerId, agent.modelId)}
              </span>
            </span>
            {agent.workspaceId ? (
              <span className="agent-frame-strong flex max-w-full items-center gap-1.5 rounded-full bg-accent-soft/70 px-3 py-1.5 text-[11px] text-accent">
                <Pin aria-hidden="true" className="size-3 shrink-0" />
                <span className="min-w-0 truncate">
                  {t('home.workspacePermission', {
                    permission: permissionLabel(agent.permissionMode, t),
                  })}
                </span>
              </span>
            ) : null}
            {usage && usage.turns > 0 ? (
              <span className="agent-frame flex max-w-full min-w-0 items-center gap-1.5 rounded-full bg-surface-raised/70 px-3 py-1.5 text-[11px] tabular-nums text-foreground-muted">
                <Gauge aria-hidden="true" className="size-3.5 shrink-0 text-accent" />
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
            <Button size="sm" onClick={onNewConversation}>
              <MessageSquarePlus aria-hidden="true" className="mr-1.5 size-4" />
              {t('home.newConversation')}
            </Button>
            {onOpenMain ? (
              <Button
                size="sm"
                variant="secondary"
                aria-label={t('home.openMainAria')}
                onClick={onOpenMain}
              >
                <Pin aria-hidden="true" className="mr-1.5 size-3.5" />
                {t('threads.main')}
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" onClick={onEdit}>
              <Pencil aria-hidden="true" className="mr-1.5 size-3.5" />
              {t('home.editAgent')}
            </Button>
          </div>
        </div>

        {agent.starters.length > 0 ? (
          <section aria-label={t('home.starters')} className="relative mt-5 w-full">
            <div className="mb-2.5 flex items-center justify-center gap-2">
              <AgentIconTile icon={Sparkles} size="sm" />
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-foreground-subtle">
                {t('home.starters')}
              </h2>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {agent.starters.map((starter, index) => (
                <button
                  key={starter}
                  type="button"
                  onClick={() => fillComposer(starter)}
                  style={{ animationDelay: `${Math.min(index * 35, 210)}ms` }}
                  className="agent-frame agent-lift agent-reveal max-w-full rounded-xl bg-surface-raised/70 px-3.5 py-2.5 text-left text-[12px] text-foreground-muted transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <span className="flex items-center gap-1.5">
                    <Sparkles aria-hidden="true" className="size-3 shrink-0 text-accent" />
                    <span className="line-clamp-1">{starter}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {threads.length > 0 ? (
          <section aria-label={t('home.recentThreads')} className="relative mt-6 w-full text-left">
            <div className="mb-2.5 flex items-center gap-2 px-1">
              <AgentIconTile icon={MessageSquare} size="sm" tone="neutral" />
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-foreground-subtle">
                {t('home.recentThreads')}
              </h2>
              <span className="ml-auto text-[10px] tabular-nums text-foreground-subtle">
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
