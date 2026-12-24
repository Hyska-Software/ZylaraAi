import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowDown } from 'lucide-react';
import { MessageQueueBar } from './MessageQueueBar';
import { CodeSessionCards } from '@/components/code/CodeAgentWidgets';
import { Composer } from '@/components/composer/Composer';
import { useReduceMotion } from '@/components/layout/hooks';
import { providerSupportsPlan } from '@/lib/catalog';
import { isConversationVisibleIn } from '@/lib/conversations';
import { selectActiveMessages, useAppStore, useChatStore, useCodeStore, useUiStore, useZylaraAiStore } from '@/lib/store';
import { sessionPendingCount } from '@/lib/store/codeStore';
import type { ChatMessage, CompactionMark } from '@/lib/types';
import { cn } from '@/lib/utils';
import { LoadingSkeleton } from './LoadingSkeleton';
import { MessageList } from './MessageList';
import { TurnErrorBanner } from './TurnErrorBanner';
import { planUsageUrl } from './turnError';
import { WelcomeScreen } from './WelcomeScreen';
import { ComponentSlot, Slot } from '@/components/plugins/ui/Slot';
import { LayoutTopRow } from '@/components/layout/LayoutTopRow';
import { useStyleRecipe } from '@/lib/plugins/ui/recipe';
import { usePluginRegistry } from '@/lib/plugins/registry';
import type { PluginComponent } from '@/lib/plugins/ui/types';
import { useAutoFollowScroll } from './useAutoFollowScroll';

/** Stable empty list for the hidden/stale-session guard (avoids new arrays). */
const NO_MESSAGES: ChatMessage[] = [];
/** Stable empty list for conversations without compaction marks. */
const NO_COMPACTIONS: CompactionMark[] = [];

/** True when the turn that produced the last assistant message ended in error. */
function lastAssistantFailed(messages: ChatMessage[]): boolean {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role !== 'assistant') continue;
    // Partial text + failure keeps `status = complete`; the persisted error is
    // the authoritative signal.
    return message.status === 'error' || message.error != null;
  }
  return false;
}

/** Default classes of the floating chat header (code/agent layouts). */
const FLOATING_HEADER =
  'pointer-events-none absolute inset-x-0 top-1 z-10 flex items-center gap-2 px-3';

/**
 * Chat header host. In the Chat layout it is the layout's 40px chrome row
 * (conversation title + `chat.header.*` slots + the app chrome on the right);
 * in Code/Agents it stays the floating overlay above the transcript, because
 * those layouts bring their own header rows.
 */
function ChatHeaderHost({ conversationId }: Record<string, unknown>) {
  const layoutMode = useUiStore((state) => state.layoutMode);
  const id = (conversationId as string | null | undefined) ?? null;
  const title = useChatStore((state) =>
    id ? (state.conversations.find((conversation) => conversation.id === id)?.title ?? null) : null,
  );
  const owner = { conversationId: id };
  const header = useStyleRecipe('chat.header', FLOATING_HEADER);

  if (layoutMode === 'chat') {
    return (
      <LayoutTopRow
        leading={
          <div
            className="flex min-w-0 items-center gap-2"
            data-variant={header.variantId ?? undefined}
          >
            <Slot name="chat.header.leading" owner={owner} />
            {title ? (
              <span
                title={title}
                className="min-w-0 truncate text-[13px] font-medium tracking-tight text-foreground"
              >
                {title}
              </span>
            ) : null}
          </div>
        }
      >
        <Slot name="chat.header.actions" owner={owner} compact className="pointer-events-auto" />
        <Slot name="chat.header.trailing" owner={owner} />
      </LayoutTopRow>
    );
  }

  return (
    <div className={header.className} data-variant={header.variantId ?? undefined}>
      <Slot name="chat.header.leading" owner={owner} />
      <div className="flex-1" />
      <Slot name="chat.header.actions" owner={owner} compact className="pointer-events-auto" />
      <Slot name="chat.header.trailing" owner={owner} />
    </div>
  );
}

/**
 * Chat column: scrollable conversation with smart auto-scroll, the welcome
 * screen for empty conversations and the composer pinned to the bottom.
 *
 * The Code layout renders this same instance in its center column and only
 * swaps the empty state (`welcome`), so the composer draft and the scroll
 * position survive switching layouts (PLAN §3.3).
 */
export function ChatView({ welcome }: { welcome?: ReactNode } = {}) {
  const { t } = useTranslation('chat');
  const pluginRegistry = usePluginRegistry();
  const activeMessages = useChatStore(selectActiveMessages);
  const activeId = useChatStore((state) => state.activeId);
  const conversations = useChatStore((state) => state.conversations);
  const layoutMode = useUiStore((state) => state.layoutMode);
  const streaming = useChatStore((state) => state.streaming);
  const loadingConversationId = useChatStore((state) => state.loadingConversationId);
  // T4.4a: classified turn errors drive the banner above the composer.
  const errorCode = useChatStore((state) => state.errorCode);
  const errorHint = useChatStore((state) => state.errorHint);
  // Defense in depth: the store keeps one active session per layout and
  // `enterLayout` switches it before paint. If a stale `activeId` still points
  // to a session of the other layout (devtools, future action, race), the chat
  // must show the welcome state instead of leaking the other layout's transcript.
  const activeConversation = activeId
    ? conversations.find((conversation) => conversation.id === activeId)
    : undefined;
  const activeVisible =
    activeId === null ||
    activeConversation === undefined ||
    isConversationVisibleIn(activeConversation, layoutMode);
  const messages = activeVisible ? activeMessages : NO_MESSAGES;
  const compactions = useCodeStore((state) =>
    activeId
      ? (state.byConversation[activeId]?.compactions ?? NO_COMPACTIONS)
      : NO_COMPACTIONS,
  );
  const compacting = useCodeStore((state) =>
    activeId ? (state.byConversation[activeId]?.compacting ?? false) : false,
  );
  const compactionWarning = useCodeStore((state) =>
    activeId ? (state.byConversation[activeId]?.compactionWarning ?? null) : null,
  );
  const selectedProvider = useAppStore((state) =>
    state.providers.find((provider) => provider.id === state.selection.providerId),
  );
  const selectedAuth = useAppStore((state) => state.authStatus(state.selection.providerId));
  const openSettings = useUiStore((state) => state.openSettings);
  const zylaraBillingUrl = useZylaraAiStore((state) => state.status?.billingUrl ?? null);
  const reduceMotion = useReduceMotion();
  // Agents threads and channels use the available horizontal space with a
  // responsive wide measure; Chat and Code keep the 768px reading column.
  const wideLayout = layoutMode === 'agent';

  const scrollRef = useRef<HTMLDivElement>(null);
  // Size-driven follow: the transcript keeps growing between message commits
  // (rows mounting, Markdown highlight, live "Working for …"), so the pin is
  // triggered by the content size, not by the `messages` identity alone.
  // Scrolling away from the end pauses it; reaching the end resumes it.
  const { following, scrollToEnd, notifyContentChanged } = useAutoFollowScroll({
    containerRef: scrollRef,
  });
  const showJump = !following;

  // Aprovações/perguntas e plano são estado da sessão (codeStore), não
  // mensagens: o transcript tem de rolar até o gate quando ele aparece
  // (WORKBENCH §9 — antes o card ficava fora da viewport e a revisão expirava).
  // O gate não depende do layout: um pedido pendente precisa continuar
  // operável mesmo se a UI trocar de layout no meio do turno.
  const pendingGateCount = useCodeStore((state) =>
    activeId ? sessionPendingCount(state.byConversation[activeId]) : 0,
  );
  const planUpdatedAt = useCodeStore((state) =>
    activeId ? (state.byConversation[activeId]?.plan?.updatedAt ?? 0) : 0,
  );
  const lastGateRef = useRef(0);
  const lastPlanRef = useRef(0);
  /** Sessão dos contadores acima (troca de sessão reinicia a comparação). */
  const gateSessionRef = useRef<string | null>(null);

  const loading = loadingConversationId !== null && loadingConversationId === activeId;
  const planProvider = Boolean(
    providerSupportsPlan(selectedProvider) &&
      selectedAuth?.state === 'signed-in' &&
      selectedAuth.planUsage,
  );
  // Only the turn that produced the current conversation's last error can show
  // the banner: navigating to another conversation must not inherit it.
  const showTurnError = errorCode !== null && lastAssistantFailed(messages);

  /* Follow content growth while the user is parked at the bottom. */
  useLayoutEffect(() => {
    notifyContentChanged();
  }, [messages, pendingGateCount, compactions, compacting, compactionWarning, notifyContentChanged]);

  /* Always start a conversation at its latest message. */
  useEffect(() => {
    scrollToEnd('auto');
  }, [activeId, scrollToEnd]);

  /* Scroll to the approval/plan gate as soon as it appears. */
  useEffect(() => {
    if (gateSessionRef.current !== activeId) {
      gateSessionRef.current = activeId;
      lastGateRef.current = 0;
      lastPlanRef.current = 0;
    }
    const gateIncreased = pendingGateCount > lastGateRef.current;
    const planChanged = planUpdatedAt !== 0 && planUpdatedAt !== lastPlanRef.current;
    lastGateRef.current = pendingGateCount;
    lastPlanRef.current = planUpdatedAt;
    if (!gateIncreased && !planChanged) return;
    scrollToEnd(reduceMotion ? 'auto' : 'smooth');
  }, [activeId, pendingGateCount, planUpdatedAt, reduceMotion, scrollToEnd]);

  /* Sending a message (or regenerating) pulls the view back to the bottom. */
  useEffect(() => {
    const onScrollBottom = () => {
      scrollToEnd(reduceMotion ? 'auto' : 'smooth');
    };
    window.addEventListener('zylara:scroll-bottom', onScrollBottom);
    return () => window.removeEventListener('zylara:scroll-bottom', onScrollBottom);
  }, [reduceMotion, scrollToEnd]);

  const owner = { conversationId: activeId ?? null };
  return (
    <Slot name="chat.view.frame" owner={owner}>
    <div className="relative flex h-full min-h-0 flex-col">
      <ComponentSlot
        name="chat.header"
        fallback={ChatHeaderHost}
        props={{ conversationId: activeId ?? null }}
      />
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        {loading ? (
          <LoadingSkeleton wide={wideLayout} />
        ) : messages.length === 0 && pendingGateCount === 0 ? (
          <div className="flex min-h-full items-center justify-center">
            {welcome ?? (
              <ComponentSlot
                name="chat.welcome"
                fallback={WelcomeScreen as unknown as PluginComponent}
                props={{ pluginRegistryRevision: pluginRegistry.revision }}
              />
            )}
          </div>
        ) : (
          <div
            className={cn(
              'mx-auto w-full pb-10 pt-6',
              wideLayout ? 'max-w-7xl px-3 sm:px-6' : 'max-w-3xl px-6',
            )}
          >
            <Slot name="chat.messages.before" owner={owner} />
            {messages.length > 0 ? (
              <MessageList
                messages={messages}
                streaming={streaming}
                compactions={compactions}
                compacting={compacting}
                compactionWarning={compactionWarning}
              />
            ) : null}
            <Slot name="chat.messages.after" owner={owner} />
            {activeId && (layoutMode === 'code' || pendingGateCount > 0) ? (
              // Aprovação/pergunta pendente deve continuar visível e operável
              // mesmo se o usuário trocar para o layout Chat no meio do turno
              // (senão o gate fica escondido e o turno bloqueia até o timeout).
              <CodeSessionCards conversationId={activeId} />
            ) : null}
          </div>
        )}
      </div>

      <div
        className={cn(
          'relative z-10 shrink-0 pb-3',
          wideLayout ? 'px-3 sm:px-6' : 'px-4',
        )}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 -top-10 bottom-0 bg-linear-to-t from-background via-background/90 to-transparent"
        />
        <div
          className={cn(
            'relative mx-auto w-full',
            wideLayout ? 'max-w-7xl' : 'max-w-3xl',
          )}
        >
          {/* Jobs em background vivem no popover do composer (CodeSessionControls),
              junto de plano/tarefas; não há mais faixa acima do composer. */}
          {activeId ? (
            <Slot name="chat.queue.frame" owner={owner}>
              <ComponentSlot
                name="chat.queue.bar"
                fallback={MessageQueueBar as unknown as PluginComponent}
                props={{ conversationId: activeId }}
              />
            </Slot>
          ) : null}
          {showTurnError ? (
            <Slot name="chat.turn.error.frame" owner={owner}>
              <ComponentSlot
                name="chat.turn.error"
                fallback={TurnErrorBanner as unknown as PluginComponent}
                props={{
                  code: errorCode,
                  hint: errorHint,
                  planProvider,
                  usageUrl: planUsageUrl(selectedProvider),
                  billingUrl: zylaraBillingUrl,
                  onOpenProviders: () => openSettings('providers'),
                  onOpenZylara: () => openSettings('zylara-ai'),
                }}
              />
            </Slot>
          ) : null}
          <Composer />
        </div>
      </div>

      {showJump ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-32 z-20 flex justify-center">
          <Slot
            name="chat.scroll.jump"
            fallback={
              <button
                type="button"
                onClick={() => scrollToEnd(reduceMotion ? 'auto' : 'smooth')}
                aria-label={t('chatView.jumpToLatest')}
                className={cn(
                  'ui-chat-jump pointer-events-auto flex size-9 items-center justify-center rounded-full',
                  'text-foreground-muted',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                  !reduceMotion && 'animate-fade-in-up',
                )}
              >
                <ArrowDown className="size-4" />
              </button>
            }
          />
        </div>
      ) : null}
    </div>
    </Slot>
  );
}
