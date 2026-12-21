import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent as ReactClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowUp, FilePlus, Globe, Paperclip, Square, Target, TriangleAlert, Zap } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { toast } from 'sonner';
import { credentialGateMessage } from '@/components/chat/turnError';
import { useReduceMotion } from '@/components/layout/hooks';
import { PluginSlot } from '@/components/plugins/PluginHosts';
import { ComponentSlot, Slot } from '@/components/plugins/ui/Slot';
import { useStyleRecipe } from '@/lib/plugins/ui/recipe';
import { usePluginRegistry } from '@/lib/plugins/registry';
import { ModelPill } from '@/components/models/ModelPill';
import {
  Button,
  IconButton,
  Popover,
  PopoverAnchor,
  PopoverContent,
  Spinner,
  Tooltip,
} from '@/components/ui';
import { api } from '@/lib/api';
import { inputFromAgent } from '@/lib/agentInput';
import {
  agentDraftSessionKey,
  agentSelectionForLayout,
  selectActiveMessages,
  selectAgent,
  useAgentStore,
  useAppStore,
  useChatStore,
  useCodeStore,
  useUiStore,
  effectivePlanMode,
} from '@/lib/store';
import { cn } from '@/lib/utils';
import type { PermissionMode } from '@/lib/types';
import { AttachmentChips } from './AttachmentChips';
import {
  clipboardHasFiles,
  clipboardText,
  pickAttachmentPaths,
} from './attachmentFiles';
import { AudioDictationButton } from './AudioDictationButton';
import { ChatContextMeterChip } from './ChatContextMeterChip';
import { applyDictation, insertionAt, type DictationInsertion } from './dictationDraft';
import { useAudioDictation } from './useAudioDictation';
import { CodeSessionControls } from './CodeSessionControls';
import { CreatorModeChip } from './CreatorModeChip';
import { filterSlashCommands, type SlashCommand, type SlashCommandView } from './commands';
import { ComposerActivity } from './ComposerActivity';
import {
  COMPOSER_CHIP_ACTIVE_CLASS,
  COMPOSER_CHIP_CLASS,
  COMPOSER_SEND_CLASS,
  COMPOSER_TOOL_CLASS,
  COMPOSER_TOOL_ICON_CLASS,
} from './composerStyles';
import { MentionChips } from './MentionChips';
import {
  MENTION_LISTBOX_ID,
  MentionMenu,
  mentionOptionId,
} from './MentionMenu';
import { addMention, composeMessage, withoutMention, type MentionedFile } from './mentions';
import { PlanModeChip } from './PlanModeChip';
import { PluginModeChips } from './PluginModeChips';
import { SLASH_LISTBOX_ID, SlashMenu, slashOptionId } from './SlashMenu';
import { ToolsToggle } from './ToolsToggle';

/** The composer card itself; variants dress this wrapper, replacements replace it. */
function ComposerCardHost({ children }: Record<string, unknown>) {
  const recipe = useStyleRecipe(
    'chat.composer',
    'ui-composer-card relative rounded-3xl bg-surface-raised transition-[box-shadow] duration-150 ease-out-soft motion-reduce:transition-none',
  );
  return (
    <div className={recipe.className} data-variant={recipe.variantId ?? undefined}>
      {children as ReactNode}
    </div>
  );
}

const MAX_LINES = 10;

/** Debounce da busca de arquivos do `@` (WORKBENCH §6). */
const MENTION_DEBOUNCE_MS = 120;

/** Menu aberto do composer (menção `@` ou comando `/`). */
type ComposerMenu =
  | { kind: 'mention'; query: string; start: number; end: number; active: number }
  | { kind: 'slash'; query: string; start: number; end: number; active: number };

/** Snapshot taken before browsing sent messages so the unsent draft can return. */
interface SentHistoryCursor {
  conversationId: string;
  /** Index into the chronological list of sent messages. */
  index: number;
  draft: string;
  mentions: MentionedFile[];
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/** Message composer pinned to the bottom of the chat column. */
export function Composer() {
  const { t, i18n } = useTranslation('composer');
  const [value, setValue] = useState('');
  /** `null` means the textarea holds the user's own draft, not a sent message. */
  const [sentHistory, setSentHistory] = useState<SentHistoryCursor | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [mentioned, setMentioned] = useState<MentionedFile[]>([]);
  const [menu, setMenu] = useState<ComposerMenu | null>(null);
  /** `/goal` como chip de intenção: a mensagem é enviada sem prompt automático. */
  const [goalIntent, setGoalIntent] = useState(false);
  const [mentionResults, setMentionResults] = useState<string[]>([]);
  const [mentionLoading, setMentionLoading] = useState(false);
  const [mentionError, setMentionError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const reduceMotion = useReduceMotion();

  /* ---- Ditado por voz local (docs/AUDIO.md) ---- */
  const audioDictationModel = useAppStore(
    (state) => state.settings.audioDictationModel ?? 'base-q5_1',
  );
  const audioDictationLanguage = useAppStore(
    (state) => state.settings.audioDictationLanguage ?? 'auto',
  );
  /** Antes/depois do ponto de inserção capturado ao iniciar o ditado. */
  const dictationAnchorRef = useRef<DictationInsertion | null>(null);
  const dictation = useAudioDictation({
    onTranscript: (text) => {
      const anchor = dictationAnchorRef.current;
      if (!anchor) return;
      setValue(applyDictation(anchor, text));
    },
    onDone: ({ text }) => {
      const anchor = dictationAnchorRef.current;
      dictationAnchorRef.current = null;
      if (anchor && text) setValue(applyDictation(anchor, text));
      requestAnimationFrame(() => textareaRef.current?.focus());
    },
    onError: (message) => {
      dictationAnchorRef.current = null;
      toast.error(t('audio.toasts.errorTitle'), { description: message });
    },
  });
  const dictationModelLabel = t(
    audioDictationModel === 'small-q5_1' ? 'audio.models.small' : 'audio.models.base',
  );

  const streaming = useChatStore((state) => state.streaming);
  const pendingAttachments = useChatStore((state) => state.pendingAttachments);
  const activeConversationId = useChatStore((state) => state.activeId);
  const conversations = useChatStore((state) => state.conversations);
  const activeMessages = useChatStore(selectActiveMessages);
  /** Chronological prompts the user can recall with the arrow keys. */
  const sentMessages = useMemo(
    () =>
      activeMessages.filter(
        (message) =>
          message.role === 'user' &&
          message.content.trim().length > 0 &&
          message.origin !== 'goal_round',
      ),
    [activeMessages],
  );
  const sendKey = useAppStore((state) => state.settings.sendKey);
  const webSearchEnabled = useAppStore((state) => state.settings.webSearchEnabled);
  const fileCreationEnabled = useAppStore((state) => state.settings.fileCreationEnabled);
  // D9 gate: the active provider needs a usable credential (API key or a
  // signed-in ChatGPT plan) before a turn can start. Only enforced when the
  // provider exists in the merged list, so an empty catalog (boot/unit tests)
  // keeps the composer usable — `chatStore.send` still guards the real send.
  const setModelPickerOpen = useUiStore((state) => state.setModelPickerOpen);
  const openSettings = useUiStore((state) => state.openSettings);
  // Only the copy changes in the Code layout; sending/attachments/streaming are shared.
  const layoutMode = useUiStore((state) => state.layoutMode);
  const activeWorkspaceId = useUiStore((state) => state.activeWorkspaceId);
  const activeAgentId = useUiStore((state) => state.activeAgentId);
  const activeAgent = useAgentStore((state) => selectAgent(state, activeAgentId));
  const isCodeLayout = layoutMode === 'code';
  const isAgentLayout = layoutMode === 'agent';
  // Agent turns resolve the route from the persona/thread, not from the global
  // chat selection, so the pill needs the explicit pair in that layout.
  const agentSelection = useChatStore(
    useShallow((state) => agentSelectionForLayout(state, layoutMode)),
  );
  // D9 gate follows the active Agent conversation route, which may differ from
  // the persona default after a session-level model change.
  const globalProviderId = useAppStore((state) => state.selection.providerId);
  const effectiveProviderId =
    isAgentLayout && agentSelection ? agentSelection.providerId : globalProviderId;
  const selectedProvider = useAppStore((state) =>
    state.providers.find((provider) => provider.id === effectiveProviderId),
  );
  const providerReady = useAppStore((state) => state.providerReady(effectiveProviderId));

  const activeConversation = activeConversationId
    ? conversations.find((conversation) => conversation.id === activeConversationId)
    : undefined;
  /** Sessão do Code (nativa, compartilhada ou agente com workspace). */
  const codeSessionConversation =
    activeConversation &&
    ((isCodeLayout &&
      (activeConversation.mode === 'code' || activeConversation.codeLinked)) ||
      (isAgentLayout &&
        activeConversation.mode === 'agent' &&
        Boolean(activeConversation.workspaceId)))
      ? activeConversation
      : undefined;
  /**
   * Agentes home: the composer prepares the first message of a thread that does
   * not exist yet. The session controls stay in the toolbar — Plan mode is
   * staged in the draft (adopted by the first send) and the permission chip
   * edits the persona default, inherited by the new thread.
   */
  const agentDraft =
    isAgentLayout && !codeSessionConversation && activeAgent?.workspaceId
      ? {
          key: agentDraftSessionKey(activeAgent.id),
          permissionMode: activeAgent.permissionMode,
        }
      : null;
  /** Alvo dos controles de sessão: a thread aberta ou o rascunho da home. */
  const sessionControlsId = codeSessionConversation?.id ?? agentDraft?.key ?? null;
  /**
   * Modo Plano da sessão do Code: controla o badge (pill) dentro do campo.
   * Sem sessão de código (nem rascunho) não há badge.
   */
  const planModeActive = useCodeStore((state) =>
    sessionControlsId ? effectivePlanMode(state.byConversation[sessionControlsId]) : false,
  );
  const creatorModeActive = useCodeStore((state) =>
    activeConversationId && !isAgentLayout
      ? (state.byConversation[activeConversationId]?.creatorMode ?? false)
      : false,
  );
  /** A linha de chips acima do textarea existe quando há `/goal`, Plano ou Creator. */
  const showComposerChips = goalIntent || planModeActive || creatorModeActive;
  const workspaceId = activeConversation?.workspaceId || activeWorkspaceId || null;
  /** `@` menções e `/` comandos existem no Code e em agentes com workspace. */
  const codeMenusEnabled = (isCodeLayout || isAgentLayout) && Boolean(workspaceId);

  const isStreaming = streaming !== null;
  const providerBlocked = selectedProvider !== undefined && !providerReady;
  const pluginRegistry = usePluginRegistry();
  const pluginRevision = pluginRegistry.revision;
  const pluginCommandCount = pluginRegistry.commands.length;
  const slashMenusEnabled =
    codeMenusEnabled || pluginCommandCount > 0 || Boolean(activeConversationId);
  const hasDraft =
    value.trim().length > 0 || mentioned.length > 0 || pendingAttachments.length > 0;
  const canQueue = isStreaming && !providerBlocked && hasDraft;
  const canSend = !isStreaming && !providerBlocked && hasDraft;

  const slashQuery = menu?.kind === 'slash' ? menu.query : '';
  // The catalog resolves its copy, so the language is a dependency.
  const slashCommands = useMemo(() => {
    const all = filterSlashCommands(slashQuery);
    // Chat only exposes plugin commands + /creator. Agent has no creator mode;
    // Code with a workspace keeps the full catalog.
    if (codeMenusEnabled) {
      return isAgentLayout ? all.filter((command) => command.group !== 'creator') : all;
    }
    return all.filter(
      (command) =>
        command.group === 'plugins' || (!isAgentLayout && command.group === 'creator'),
    );
  }, [slashQuery, i18n.language, pluginRevision, codeMenusEnabled, isAgentLayout]);
  const mentionQuery = menu?.kind === 'mention' ? menu.query : null;
  const optionCount =
    menu?.kind === 'mention' ? mentionResults.length : menu?.kind === 'slash' ? slashCommands.length : 0;
  const activeIndex = menu ? Math.min(menu.active, Math.max(0, optionCount - 1)) : 0;

  const resizeTextarea = useCallback(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = '0px';
    const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight) || 22;
    const maxHeight = Math.min(lineHeight * MAX_LINES, 200);
    const nextHeight = Math.min(element.scrollHeight, maxHeight);
    element.style.height = `${nextHeight}px`;
    element.style.overflowY = element.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }, []);

  useEffect(() => {
    resizeTextarea();
  }, [value, resizeTextarea]);

  /* Welcome-screen suggestions and global "focus composer" shortcut. */
  useEffect(() => {
    const onSuggest = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (typeof detail !== 'string') return;
      setValue(detail);
      setMenu(null);
      requestAnimationFrame(() => {
        const element = textareaRef.current;
        if (!element) return;
        element.focus();
        const end = element.value.length;
        element.setSelectionRange(end, end);
        resizeTextarea();
      });
    };
    const onGoalIntent = () => {
      // Chip do `/goal`: não mexe no texto digitado; só ativa a intenção e foca.
      setGoalIntent(true);
      setMenu(null);
      textareaRef.current?.focus();
    };
    const onFocusComposer = () => {
      textareaRef.current?.focus();
    };
    window.addEventListener('zylara:suggest', onSuggest);
    window.addEventListener('zylara:goal-intent', onGoalIntent);
    window.addEventListener('zylara:focus-composer', onFocusComposer);
    return () => {
      window.removeEventListener('zylara:suggest', onSuggest);
      window.removeEventListener('zylara:goal-intent', onGoalIntent);
      window.removeEventListener('zylara:focus-composer', onFocusComposer);
    };
  }, [resizeTextarea]);

  /* Plugin declarative actions can insert text into the draft. The backend
     permission is enforced by the host/action layer; this listener only owns
     the composer mutation. */
  useEffect(() => {
    const onInsertDraft = (event: Event) => {
      const detail = (event as CustomEvent).detail as
        | { text?: string; mode?: 'append' | 'replace' }
        | undefined;
      const text = detail?.text ?? '';
      if (!text) return;
      setValue((current) =>
        detail?.mode === 'replace' ? text : current ? `${current}\n${text}` : text,
      );
      window.setTimeout(() => {
        resizeTextarea();
        textareaRef.current?.focus();
      }, 0);
    };
    window.addEventListener('zylara:insert-draft', onInsertDraft);
    return () => window.removeEventListener('zylara:insert-draft', onInsertDraft);
  }, [resizeTextarea]);

  /* A intenção de objetivo não vaza entre sessões. */
  useEffect(() => {
    setGoalIntent(false);
  }, [activeConversationId]);

  /* Chat conversations do not pass through `chatStore.syncCodeSession`, so load
     the per-conversation session snapshot once to restore /creator after reload. */
  useEffect(() => {
    if (layoutMode !== 'chat' || !activeConversationId) return;
    if (useCodeStore.getState().byConversation[activeConversationId]) return;
    void useCodeStore.getState().load(activeConversationId);
  }, [activeConversationId, layoutMode]);

  /* Ctrl/Cmd+L foca o composer (padrão Paseo) — só no modo Code. Local ao
     componente: nenhum atalho global novo, o Chat mantém o comportamento. */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== 'l') return;
      if (useUiStore.getState().layoutMode !== 'code') return;
      event.preventDefault();
      textareaRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  /* Fecha os menus quando o contexto deixa de existir (troca para Chat ou
     sessão sem workspace). */
  useEffect(() => {
    if (!slashMenusEnabled && menu) setMenu(null);
  }, [slashMenusEnabled, menu]);

  /* Busca de arquivos do `@`: debounce 120 ms, resultado sempre do workspace
     resolvido no momento (guard contra resposta atrasada). */
  useEffect(() => {
    if (mentionQuery === null || !workspaceId) return;
    let cancelled = false;
    setMentionLoading(true);
    setMentionError(null);
    const timer = window.setTimeout(() => {
      if (typeof api.searchWorkspaceFiles !== 'function') {
        if (cancelled) return;
        setMentionLoading(false);
        setMentionError(t('mention.searchUnavailable'));
        return;
      }
      void api
        .searchWorkspaceFiles(workspaceId, mentionQuery, 20)
        .then((paths) => {
          if (cancelled) return;
          setMentionResults(paths);
          setMentionLoading(false);
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          setMentionLoading(false);
          setMentionError(describeError(error));
        });
    }, MENTION_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mentionQuery, workspaceId, t]);

  const focusTextareaAt = useCallback(
    (caret: number) => {
      requestAnimationFrame(() => {
        const element = textareaRef.current;
        if (!element) return;
        element.focus();
        const position = Math.max(0, Math.min(caret, element.value.length));
        element.setSelectionRange(position, position);
        resizeTextarea();
      });
    },
    [resizeTextarea, t],
  );

  /* ---- Ditado: início, cancelamento e desligamento sem restaurar ---- */
  const startDictation = useCallback(() => {
    const element = textareaRef.current;
    const currentValue = element ? element.value : value;
    const caret = element ? (element.selectionEnd ?? currentValue.length) : currentValue.length;
    dictationAnchorRef.current = insertionAt(currentValue, caret);
    setSentHistory(null);
    setMenu(null);
    requestAnimationFrame(() => textareaRef.current?.focus());
    void dictation.start({ modelId: audioDictationModel, language: audioDictationLanguage });
  }, [audioDictationLanguage, audioDictationModel, dictation.start, value]);

  const cancelDictation = useCallback(() => {
    const anchor = dictationAnchorRef.current;
    dictationAnchorRef.current = null;
    dictation.cancel();
    if (anchor) {
      setValue(anchor.before + anchor.after);
      focusTextareaAt(anchor.before.length);
    } else {
      textareaRef.current?.focus();
    }
  }, [dictation.cancel, focusTextareaAt]);

  const detachDictation = useCallback(() => {
    if (!dictation.active) return;
    dictationAnchorRef.current = null;
    dictation.detach();
  }, [dictation.active, dictation.detach]);

  /** Leaves history mode and puts the unsent draft back in the textarea. */
  const exitSentHistory = useCallback(() => {
    if (!sentHistory) return;
    setValue(sentHistory.draft);
    setMentioned(sentHistory.mentions);
    setSentHistory(null);
    focusTextareaAt(sentHistory.draft.length);
  }, [focusTextareaAt, sentHistory]);

  /** Recalls the next/previous sent message, snapshotting the draft on entry. */
  const navigateSentHistory = useCallback(
    (delta: 1 | -1) => {
      if (sentMessages.length === 0) return;
      if (!sentHistory) {
        if (delta !== -1 || !activeConversationId) return;
        const index = sentMessages.length - 1;
        const content = sentMessages[index]?.content ?? '';
        setSentHistory({
          conversationId: activeConversationId,
          index,
          draft: value,
          mentions: mentioned,
        });
        setValue(content);
        setMentioned([]);
        setMenu(null);
        focusTextareaAt(content.length);
        return;
      }
      const index = sentHistory.index + delta;
      if (index < 0) {
        focusTextareaAt(value.length);
        return;
      }
      if (index >= sentMessages.length) {
        exitSentHistory();
        return;
      }
      const content = sentMessages[index]?.content ?? '';
      setSentHistory({ ...sentHistory, index });
      setValue(content);
      setMentioned([]);
      setMenu(null);
      focusTextareaAt(content.length);
    },
    [
      activeConversationId,
      exitSentHistory,
      focusTextareaAt,
      mentioned,
      sentHistory,
      sentMessages,
      value,
    ],
  );

  /** A draft snapshot belongs to one conversation; never reuse it in another. */
  const previousConversationRef = useRef(activeConversationId);
  useEffect(() => {
    if (previousConversationRef.current === activeConversationId) return;
    previousConversationRef.current = activeConversationId;
    // Trocar de conversa nunca deixa o microfone aberto para a conversa antiga.
    if (dictation.active) {
      dictationAnchorRef.current = null;
      dictation.cancel();
    }
    if (sentHistory) exitSentHistory();
  }, [activeConversationId, dictation.active, dictation.cancel, exitSentHistory, sentHistory]);

  /** Detecta `@arquivo` ou `/comando` na posição do cursor. */
  const analyzeTrigger = useCallback(
    (next: string, caret: number) => {
      const before = next.slice(0, caret);
      if (!codeMenusEnabled) {
        // Chat still exposes plugin slash commands and /creator; mentions need
        // a workspace.
        const slashMatch = activeConversationId ? /(^|\s)\/([^\s]*)$/.exec(before) : null;
        if (slashMatch) {
          const query = slashMatch[2] ?? '';
          setMenu({
            kind: 'slash',
            query,
            start: caret - query.length - 1,
            end: caret,
            active: 0,
          });
        } else {
          setMenu(null);
        }
        return;
      }
      const mentionMatch = /(^|\s)@([^\s@]*)$/.exec(before);
      if (mentionMatch) {
        const query = mentionMatch[2] ?? '';
        setMenu({
          kind: 'mention',
          query,
          start: caret - query.length - 1,
          end: caret,
          active: 0,
        });
        return;
      }
      const slashMatch = /(^|\s)\/([^\s]*)$/.exec(before);
      if (slashMatch) {
        const query = slashMatch[2] ?? '';
        setMenu({
          kind: 'slash',
          query,
          start: caret - query.length - 1,
          end: caret,
          active: 0,
        });
        return;
      }
      setMenu(null);
    },
    [codeMenusEnabled, activeConversationId],
  );

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const next = event.target.value;
    // Digitar/colar durante o ditado torna o valor digitado autoritativo:
    // para de aplicar eventos e cancela a sessão em segundo plano.
    detachDictation();
    setValue(next);
    analyzeTrigger(next, event.target.selectionStart ?? next.length);
  };

  const selectMention = useCallback(
    (path: string) => {
      if (!menu || menu.kind !== 'mention') return;
      const next = value.slice(0, menu.start) + value.slice(menu.end);
      setValue(next);
      setMentioned((previous) => addMention(previous, path));
      setMenu(null);
      focusTextareaAt(menu.start);
    },
    [focusTextareaAt, menu, value],
  );

  const runInvoke = useCallback(
    (command: SlashCommand) => {
      const conversationId = useChatStore.getState().activeId;
      switch (command.invoke) {
        case 'compact': {
          if (!conversationId) {
            toast.info(t('toasts.compactNoSession'), {
              description: t('toasts.compactNoSessionHint'),
            });
            return;
          }
          void useCodeStore
            .getState()
            .compact(conversationId)
            .then((ok) => {
              if (ok) toast.success(t('toasts.compacted'));
            })
            .catch((error: unknown) => {
              toast.error(t('toasts.compactUnavailable'), {
                description: describeError(error),
              });
            });
          return;
        }
        case 'commit': {
          const ui = useUiStore.getState();
          ui.setCodePanelTab('changes');
          ui.setCodePanelOpen(true);
          return;
        }
        case 'permissoes': {
          toast.info(t('toasts.permissionsInComposer'), {
            description: t('toasts.permissionsInComposerHint'),
          });
          return;
        }
        case 'novo': {
          void useChatStore.getState().startNewConversation('code');
          return;
        }
        case 'limpar': {
          setValue('');
          setMentioned([]);
          setSentHistory(null);
          requestAnimationFrame(resizeTextarea);
          textareaRef.current?.focus();
          return;
        }
        case 'plan-on': {
          if (!conversationId) {
            toast.info(t('toasts.noActiveSession'), {
              description: t('toasts.noActiveSessionPlanOnHint'),
            });
            return;
          }
          const store = useCodeStore.getState();
          if (effectivePlanMode(store.byConversation[conversationId])) {
            toast.info(t('toasts.planAlreadyActive'));
            return;
          }
          // Staged only: the chip turns on now, but the backend (and therefore
          // the running agent) sees the mode when the message is actually sent.
          store.stagePlanMode(conversationId, true);
          toast.success(t('toasts.planEnabled'));
          return;
        }
        case 'plan-off': {
          if (!conversationId) {
            toast.info(t('toasts.noActiveSession'), {
              description: t('toasts.noActiveSessionPlanOffHint'),
            });
            return;
          }
          const store = useCodeStore.getState();
          // Cancelling a staged intent is renderer-only; releasing a committed
          // mode stays immediate so the running turn can continue in this turn.
          if (store.byConversation[conversationId]?.pendingPlanMode != null) {
            store.stagePlanMode(conversationId, null);
            toast.success(t('toasts.planDisabled'));
            return;
          }
          void store.setPlanMode(conversationId, false).then((ok) => {
            if (ok) toast.success(t('toasts.planDisabled'));
          });
          return;
        }
        case 'creator-on': {
          if (!conversationId) {
            toast.info(t('toasts.noActiveSession'), {
              description: t('toasts.noActiveSessionCreatorOnHint'),
            });
            return;
          }
          const current = useCodeStore.getState().byConversation[conversationId];
          if (current?.creatorMode) {
            toast.info(t('toasts.creatorAlreadyActive'));
            return;
          }
          void useCodeStore
            .getState()
            .setCreatorMode(conversationId, true)
            .then((ok) => {
              if (ok) toast.success(t('toasts.creatorEnabled'));
            });
          return;
        }
        case 'creator-off': {
          if (!conversationId) {
            toast.info(t('toasts.noActiveSession'), {
              description: t('toasts.noActiveSessionCreatorOffHint'),
            });
            return;
          }
          void useCodeStore
            .getState()
            .setCreatorMode(conversationId, false)
            .then((ok) => {
              if (ok) toast.success(t('toasts.creatorDisabled'));
            });
          return;
        }
        default:
          return;
      }
    },
    [resizeTextarea],
  );

  const selectSlash = useCallback(
    (command: SlashCommandView) => {
      if (!menu || menu.kind !== 'slash') return;
      const start = menu.start;
      const end = menu.end;
      setMenu(null);
      const rest = value.slice(end);
      if (command.action === 'intent') {
        // `/goal` vira chip; o texto do usuário fica intocado.
        setGoalIntent(true);
        setValue(value.slice(0, start) + rest);
        focusTextareaAt(start);
        return;
      }
      if (command.action === 'fill' && command.fill) {
        setValue(value.slice(0, start) + command.fill + rest);
        focusTextareaAt(start + command.fill.length);
        // Comandos de intenção que também têm efeito (ex.: `/plan` ativa o
        // modo Plano antes de preencher a instrução).
        if (command.invoke) runInvoke(command);
        return;
      }
      setValue(value.slice(0, start) + rest);
      focusTextareaAt(start);
      if (command.run) {
        void command.run();
        return;
      }
      runInvoke(command);
    },
    [focusTextareaAt, menu, runInvoke, value],
  );

  const selectActiveOption = useCallback(() => {
    if (!menu) return;
    if (menu.kind === 'mention') {
      const path = mentionResults[activeIndex];
      if (path) selectMention(path);
      return;
    }
    const command = slashCommands[activeIndex];
    if (command) selectSlash(command);
  }, [activeIndex, menu, mentionResults, selectMention, selectSlash, slashCommands]);

  const moveActiveOption = useCallback(
    (delta: 1 | -1) => {
      if (!menu || optionCount === 0) return;
      const next = (activeIndex + delta + optionCount) % optionCount;
      setMenu({ ...menu, active: next });
    },
    [activeIndex, menu, optionCount],
  );

  const submit = useCallback(
    async (mode: 'queue' | 'now' = 'queue') => {
      if (!canSend && !canQueue) return;
      // Enviar durante o ditado manda exatamente o texto visível e encerra a
      // sessão sem esperar o decode final.
      detachDictation();
      const text = composeMessage(value, mentioned);
      if (!text && pendingAttachments.length === 0) return;
      const options: {
        goalRequest?: boolean;
        sendNow?: boolean;
      } = {};
      if (goalIntent) options.goalRequest = true;
      if (mode === 'now') options.sendNow = true;
      const accepted = await useChatStore
        .getState()
        .send(text, Object.keys(options).length > 0 ? options : undefined);
      if (!accepted) return;
      setValue('');
      setMentioned([]);
      setSentHistory(null);
      setMenu(null);
      setGoalIntent(false);
      requestAnimationFrame(resizeTextarea);
      window.dispatchEvent(new CustomEvent('zylara:scroll-bottom'));
    },
    [canQueue, canSend, detachDictation, goalIntent, mentioned, pendingAttachments.length, resizeTextarea, value],
  );

  /**
   * Permission chip on the Agentes home: there is no thread to edit, so the
   * change applies to the persona default — new threads inherit the mode (and
   * the backend syncs the main conversation while it is still empty).
   */
  const changeAgentPermissionMode = useCallback(
    async (mode: PermissionMode): Promise<boolean> => {
      const agent = activeAgent;
      if (!agent || agent.permissionMode === mode) return false;
      try {
        await useAgentStore.getState().update(agent.id, {
          ...inputFromAgent(agent),
          permissionMode: mode,
        });
        return true;
      } catch (error) {
        toast.error(t('session.permissionSaveError'), { description: describeError(error) });
        return false;
      }
    },
    [activeAgent, t],
  );

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;

    /* Menus de `@`/`/`: o textarea mantém o foco e a opção ativa é exposta por
       `aria-activedescendant`. Tab/Enter confirmam, Esc fecha. */
    if (menu) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenu(null);
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        moveActiveOption(1);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        moveActiveOption(-1);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        selectActiveOption();
        return;
      }
    }

    /* Sent-message history: arrows navigate only when no `@`/`/` menu is open
       and no modifier is held. Outside history mode, `Up` recalls only from the
       first line of the draft so multiline caret movement keeps working. */
    if (event.key === 'Escape' && sentHistory) {
      event.preventDefault();
      exitSentHistory();
      return;
    }
    /* Esc durante o ditado cancela a sessão e restaura o rascunho anterior. */
    if (event.key === 'Escape' && dictation.active) {
      event.preventDefault();
      cancelDictation();
      return;
    }
    if (
      (event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
      !dictation.active &&
      !event.shiftKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      const delta = event.key === 'ArrowUp' ? -1 : 1;
      const start = event.currentTarget.selectionStart ?? 0;
      const end = event.currentTarget.selectionEnd ?? 0;
      // Only recall from the first line; lower lines keep native caret movement.
      const onFirstLine = !event.currentTarget.value.slice(0, start).includes('\n');
      const canRecall = delta === -1 && start === end && onFirstLine;
      if (sentHistory || canRecall) {
        event.preventDefault();
        navigateSentHistory(delta);
        return;
      }
    }

    /* Backspace com o textarea vazio remove o último chip de menção. */
    if (
      event.key === 'Backspace' &&
      value.length === 0 &&
      (event.currentTarget.selectionStart ?? 0) === 0 &&
      mentioned.length > 0
    ) {
      event.preventDefault();
      setMentioned((previous) => previous.slice(0, -1));
      return;
    }

    if (event.key !== 'Enter') return;
    // Enter durante o ditado só encerra e confirma a fala; não envia a mensagem.
    if (dictation.active) {
      event.preventDefault();
      if (dictation.phase === 'listening') dictation.stop();
      return;
    }
    const withModifier = event.metaKey || event.ctrlKey;
    const shouldSend = sendKey === 'ctrl+enter' ? withModifier : withModifier || !event.shiftKey;
    if (!shouldSend) return;
    event.preventDefault();
    submit();
  };

  const handleAttach = async () => {
    if (attaching) return;
    setAttaching(true);
    try {
      const paths = await pickAttachmentPaths();
      if (paths.length) await useChatStore.getState().addAttachments(paths);
    } catch (error) {
      toast.error(t('toasts.attachFailed'), { description: String(error) });
    } finally {
      setAttaching(false);
    }
  };

  /**
   * Paste-to-attach: intercepts only when the clipboard carries files or when
   * it has no text (some WebView builds do not expose files in `types`).
   * Plain-text paste keeps the native textarea behavior.
   */
  const handlePaste = (event: ReactClipboardEvent<HTMLTextAreaElement>) => {
    const data = event.clipboardData;
    if (!clipboardHasFiles(data) && clipboardText(data).trim().length > 0) return;
    event.preventDefault();
    void useChatStore.getState().importClipboardAttachments();
  };

  const toggleWebSearch = () => {
    void useAppStore.getState().saveSettings({ webSearchEnabled: !webSearchEnabled });
  };

  const toggleFileCreation = () => {
    void useAppStore.getState().saveSettings({ fileCreationEnabled: !fileCreationEnabled });
  };

  const agentName = activeAgent?.name ?? t('agentFallback');
  const placeholder = goalIntent
    ? t('placeholder.goal')
    : isAgentLayout
      ? t('placeholder.agent', { name: agentName })
      : !isCodeLayout
        ? t('placeholder.chat')
        : codeMenusEnabled
          ? t('placeholder.code')
          : t('placeholder.codePlain');

  const menuControls = menu
    ? menu.kind === 'mention'
      ? MENTION_LISTBOX_ID
      : SLASH_LISTBOX_ID
    : undefined;
  const activeDescendant =
    menu && optionCount > 0
      ? menu.kind === 'mention'
        ? mentionOptionId(activeIndex)
        : slashOptionId(activeIndex)
      : undefined;

  return (
    <div>
      {providerBlocked ? (
        <div
          id="composer-credential-notice"
          role="status"
          className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl bg-warning-soft px-3 py-2 ring-1 ring-inset ring-warning/25"
        >
          <TriangleAlert aria-hidden className="size-4 shrink-0 text-warning" strokeWidth={2} />
          <span className="min-w-0 flex-1 text-[12px] leading-relaxed text-foreground-muted">
            {credentialGateMessage(selectedProvider)}
          </span>
          <Button variant="secondary" size="sm" onClick={() => openSettings('providers')}>
            {t('actions.openProviders')}
          </Button>
        </div>
      ) : null}

      <ComponentSlot
        name="chat.composer"
        fallback={ComposerCardHost}
        props={{
          conversationId: activeConversationId,
          draft: value,
          streaming: isStreaming,
          canSend,
          children: (
            <>
              <Slot
                name="chat.composer.frame"
                owner={{
                  conversationId: activeConversationId,
                  draft: value,
                  streaming: isStreaming,
                  canSend,
                }}
              >
        <ComposerActivity active={isStreaming} reduceMotion={reduceMotion} />

        <Popover
          open={menu !== null}
          onOpenChange={(open) => {
            if (!open) setMenu(null);
          }}
        >
          <PopoverAnchor asChild>
            <div className="px-4 pb-1 pt-4">
              {sentHistory && sentHistory.conversationId === activeConversationId ? (
                <p aria-live="polite" className="mb-2 text-[11px] text-foreground-muted">
                  {t('history.status', {
                    index: sentMessages.length - sentHistory.index,
                    total: sentMessages.length,
                  })}
                </p>
              ) : null}
              {dictation.active ? (
                <p
                  aria-live="polite"
                  className="mb-2 flex items-center gap-1.5 text-[11px] text-foreground-muted"
                >
                  <span
                    aria-hidden
                    className={cn(
                      'size-1.5 shrink-0 rounded-full bg-accent',
                      dictation.phase === 'listening' && 'animate-pulse motion-reduce:animate-none',
                    )}
                  />
                  <span>
                    {dictation.phase === 'starting'
                      ? t('audio.status.starting')
                      : dictation.phase === 'stopping'
                        ? t('audio.status.stopping')
                        : t('audio.status.listening')}
                  </span>
                  {dictation.phase === 'listening' ? (
                    <span className="text-foreground-subtle">
                      · {t('audio.status.cancelHint')}
                    </span>
                  ) : null}
                </p>
              ) : null}
              {showComposerChips ? (
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                  {goalIntent ? (
                    // Mesmo padrão do badge de Plano: um único botão-pill accent;
                    // clicar em qualquer parte remove a intenção.
                    <Tooltip side="top" content={t('goalChip.tooltipActive')}>
                      <button
                        type="button"
                        aria-label={t('goalChip.disable')}
                        aria-pressed={true}
                        onClick={() => {
                          setGoalIntent(false);
                          textareaRef.current?.focus();
                        }}
                        className={cn(COMPOSER_CHIP_CLASS, COMPOSER_CHIP_ACTIVE_CLASS)}
                      >
                        <Target
                          aria-hidden
                          className="size-3.5 shrink-0"
                          strokeWidth={1.75}
                        />
                        /goal
                      </button>
                    </Tooltip>
                  ) : null}
                  {sessionControlsId ? (
                    <PlanModeChip conversationId={sessionControlsId} />
                  ) : null}
                  {activeConversationId && !isAgentLayout ? (
                    <CreatorModeChip conversationId={activeConversationId} />
                  ) : null}
                  {activeConversationId && !isAgentLayout ? (
                    <PluginModeChips
                      conversationId={activeConversationId}
                      profile={codeSessionConversation ? 'code' : 'chat'}
                    />
                  ) : null}
                </div>
              ) : null}

              {mentioned.length > 0 ? (
                <MentionChips
                  mentions={mentioned}
                  onRemove={(path) => {
                    setMentioned((previous) => withoutMention(previous, path));
                    textareaRef.current?.focus();
                  }}
                  className="mb-2"
                />
              ) : null}

              {pendingAttachments.length > 0 ? (
                <AttachmentChips
                  attachments={pendingAttachments}
                  onRemove={(id) => void useChatStore.getState().removeAttachment(id)}
                  className="mb-2"
                />
              ) : null}

              <Slot
                name="chat.composer.attachments"
                owner={{
                  conversationId: activeConversationId,
                  draft: value,
                  streaming: isStreaming,
                  canSend,
                }}
              />
              <Slot
                name="chat.composer.notice"
                owner={{
                  conversationId: activeConversationId,
                  draft: value,
                  streaming: isStreaming,
                  canSend,
                }}
              />

              <Slot
                name="chat.composer.input.frame"
                owner={{
                  conversationId: activeConversationId,
                  draft: value,
                  streaming: isStreaming,
                  canSend,
                }}
              >
                <textarea
                  ref={textareaRef}
                  value={value}
                  onChange={handleChange}
                  onKeyDown={handleKeyDown}
                  onPaste={handlePaste}
                  rows={1}
                  placeholder={placeholder}
                  aria-label={
                    isAgentLayout
                      ? t('aria.agent', { name: agentName })
                      : isCodeLayout
                        ? t('aria.code')
                        : t('aria.chat')
                  }
                  aria-describedby={providerBlocked ? 'composer-credential-notice' : undefined}
                  aria-expanded={menu ? true : undefined}
                  aria-controls={menuControls}
                  aria-activedescendant={activeDescendant}
                  aria-autocomplete={slashMenusEnabled ? 'list' : undefined}
                  className={cn(
                    'block min-h-12 max-h-[200px] w-full resize-none bg-transparent px-0.5 py-0',
                    'text-[15px] leading-[1.5] text-foreground placeholder:text-foreground-muted',
                    'focus:outline-none',
                  )}
                />
              </Slot>
            </div>
          </PopoverAnchor>

          <PopoverContent
            side="top"
            align="start"
            sideOffset={8}
            collisionPadding={12}
            className="w-[min(30rem,calc(100vw-2rem))] p-1"
            onOpenAutoFocus={(event) => {
              // O foco continua no textarea: os menus são navegados por
              // aria-activedescendant, como um combobox.
              event.preventDefault();
            }}
            onEscapeKeyDown={(event) => {
              event.preventDefault();
              setMenu(null);
              textareaRef.current?.focus();
            }}
          >
            {menu?.kind === 'mention' ? (
              <MentionMenu
                query={menu.query}
                results={mentionResults}
                loading={mentionLoading}
                error={mentionError}
                activeIndex={activeIndex}
                onSelect={selectMention}
                onHoverIndex={(index) => setMenu({ ...menu, active: index })}
              />
            ) : menu?.kind === 'slash' ? (
              <>
                <SlashMenu
                  commands={slashCommands}
                  activeIndex={activeIndex}
                  headerKey={codeMenusEnabled ? 'slash.header' : 'slash.headerChat'}
                  onSelect={selectSlash}
                  onHoverIndex={(index) => setMenu({ ...menu, active: index })}
                />
                <Slot
                  name="chat.composer.slash"
                  owner={{ query: menu.query, conversationId: activeConversationId }}
                />
              </>
            ) : null}
          </PopoverContent>
        </Popover>

        {/* Container query: the queue/send-now actions add ~5rem to the right
            group while a turn streams with a draft; flag that state so the
            controls collapse their labels before the row wraps. */}
        <div
          data-composer-queue={canQueue ? 'true' : undefined}
          className="@container flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 px-3.5 pb-3 pt-2.5"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-0.5">
            <button
              type="button"
              aria-label={t('actions.attach')}
              disabled={attaching}
              aria-busy={attaching || undefined}
              onClick={() => void handleAttach()}
              className={cn(COMPOSER_TOOL_CLASS, COMPOSER_TOOL_ICON_CLASS)}
            >
              {attaching ? (
                <Spinner size="sm" />
              ) : (
                <Paperclip aria-hidden className="size-4" strokeWidth={1.75} />
              )}
            </button>

            {sessionControlsId ? (
              <CodeSessionControls
                conversationId={sessionControlsId}
                goalIntent={goalIntent}
                onToggleGoalIntent={() => setGoalIntent((current) => !current)}
                draft={
                  agentDraft
                    ? {
                        permissionMode: agentDraft.permissionMode,
                        onChangePermissionMode: changeAgentPermissionMode,
                      }
                    : undefined
                }
              />
            ) : isCodeLayout || isAgentLayout ? null : (
              <>
                <ToolsToggle
                  icon={Globe}
                  label={t('tools.webSearch')}
                  active={webSearchEnabled}
                  onToggle={toggleWebSearch}
                />
                <ToolsToggle
                  icon={FilePlus}
                  label={t('tools.fileCreation')}
                  active={fileCreationEnabled}
                  onToggle={toggleFileCreation}
                />
              </>
            )}

            <PluginSlot
              slot="chat.composer.toolbar"
              context={{
                conversationId: activeConversationId,
                profile: layoutMode,
                draft: value,
              }}
              compact
            />
          </div>

          <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
            <Slot
              name="chat.composer.actions"
              owner={{
                conversationId: activeConversationId,
                draft: value,
                streaming: isStreaming,
                canSend,
              }}
            />
            {layoutMode === 'chat' && activeConversationId ? (
              <ChatContextMeterChip conversationId={activeConversationId} />
            ) : null}
            {isAgentLayout ? (
              agentSelection ? (
                <ModelPill
                  providerId={agentSelection.providerId}
                  modelId={agentSelection.modelId}
                  reasoning={agentSelection.reasoning}
                  onClick={() => setModelPickerOpen(true)}
                />
              ) : null
            ) : (
              <ModelPill onClick={() => setModelPickerOpen(true)} />
            )}

            <AudioDictationButton
              phase={dictation.phase}
              modelId={audioDictationModel}
              modelLabel={dictationModelLabel}
              disabled={isStreaming}
              onStart={startDictation}
              onStop={dictation.stop}
              onOpenSettings={() => openSettings('voice')}
            />

            {isStreaming ? (
              <div className="flex shrink-0 items-center gap-1.5">
                {canQueue ? (
                  <IconButton
                    label={t('actions.sendNow')}
                    title={t('actions.sendNowTitle')}
                    size="sm"
                    variant="subtle"
                    onClick={() => void submit('now')}
                    className="size-[34px] rounded-full"
                  >
                    <Zap className="size-4" strokeWidth={2} />
                  </IconButton>
                ) : null}
                {canQueue ? (
                  <IconButton
                    label={t('actions.queue')}
                    title={t('actions.queue')}
                    size="sm"
                    variant="primary"
                    onClick={() => void submit('queue')}
                    className={COMPOSER_SEND_CLASS}
                  >
                    <ArrowUp className="size-[18px]" strokeWidth={2.25} />
                  </IconButton>
                ) : null}
                <IconButton
                  label={t('actions.stop')}
                  size="sm"
                  variant={canQueue ? 'secondary' : 'primary'}
                  onClick={() => void useChatStore.getState().stop()}
                  className={cn(
                    'size-[34px] rounded-full',
                    !canQueue && COMPOSER_SEND_CLASS,
                  )}
                >
                  <Square className="size-4 fill-current" strokeWidth={2} />
                </IconButton>
              </div>
            ) : (
              <IconButton
                label={t('actions.send')}
                size="sm"
                variant="primary"
                onClick={() => void submit()}
                disabled={!canSend}
                className={cn(COMPOSER_SEND_CLASS, !canSend && 'cursor-not-allowed')}
              >
                <ArrowUp className="size-[18px]" strokeWidth={2.25} />
              </IconButton>
            )}
          </div>
        </div>
              </Slot>
            </>
          ),
        }}
      />
    </div>
  );
}
