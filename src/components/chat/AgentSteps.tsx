import {
  Fragment,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type ComponentType,
} from 'react';
import * as Collapsible from '@radix-ui/react-collapsible';
import { useTranslation } from 'react-i18next';
import {
  ArrowUpRight,
  Bot,
  BookOpen,
  Brain,
  ChevronDown,
  ClipboardCheck,
  Clock,
  FilePenLine,
  FilePlus,
  FileSearch,
  FileText,
  FolderOpen,
  GitBranch,
  HelpCircle,
  Library,
  ListChecks,
  ListTodo,
  Play,
  Plug,
  PlugZap,
  Search,
  Send,
  Server,
  ShieldCheck,
  SquareTerminal,
  Target,
  TriangleAlert,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { useReduceMotion } from '@/components/layout/hooks';
import { ComponentSlot, Slot } from '@/components/plugins/ui/Slot';
import { Spinner } from '@/components/ui';
import {
  buildAgentProgressUpdates,
  buildAgentResponseBlocks,
  buildAgentTrace,
  buildCompactTurnRows,
  countTraceTools,
  describeTraceActivity,
  hasTraceReasoning,
  resolveComposioToolkit,
  summarizeCompactTurn,
  type AgentResponseBlock,
  type AgentTraceEntry,
  type CompactTurnRow,
  type PageLink,
  type ToolGroup,
} from '@/lib/agentTrace';
import { AgentActivityDots } from '@/components/agents/AgentActivityDots';
import { isAgentStepViewerEnabled } from '@/lib/agentConversation';
import { isMcpToolName } from '@/lib/mcp';
import { useAppStore, useUiStore } from '@/lib/store';
import type { ChatMessage } from '@/lib/types';
import { cn, formatDuration, formatThinkingDuration, truncate } from '@/lib/utils';
import { AutoFollowScrollArea } from './AutoFollowScrollArea';
import { AgentProgressFeed } from './AgentProgressFeed';
import { ChatIconTile } from './ChatPrimitives';
import { CHAT_CAPSULE_CLASS, CHAT_PANEL_CLASS } from './chatStyles';
import { openExternalUrl } from './external';
import { Markdown } from './Markdown';
import { ToolCallRow } from './ToolCallRow';

export type AgentStepsPhase = 'starting' | 'queued' | 'reasoning' | 'text' | 'tool' | 'retrying';

export interface AgentStepsProps {
  message: ChatMessage;
  /** The assistant is currently streaming this turn. */
  streaming: boolean;
  /** Current streaming phase (used by the live header). */
  phase: AgentStepsPhase | null;
  /** Turn start timestamp, used by the live counter. */
  startedAt?: number | null;
  /**
   * The caller renders narration and progress updates as agent bubbles, so
   * this component only keeps the quiet working indicator (or the detailed
   * timeline when explicitly enabled) and never duplicates the feed.
   */
  bubbleFormat?: boolean;
  className?: string;
}

const TOOL_ICONS: Record<string, LucideIcon> = {
  web_search: Search,
  fetch_url: FileText,
  create_file: FilePlus,
  validate_ui: ShieldCheck,
  run_code: SquareTerminal,
  list_skills: BookOpen,
  read_skill: BookOpen,
  list_artifacts: Library,
  read_artifact: FileSearch,
  /* harness de código */
  read_file: FileText,
  read_tool_output: FileSearch,
  list_dir: FolderOpen,
  search_files: Search,
  search_text: Search,
  write_file: FilePenLine,
  edit_file: FilePenLine,
  run_command: SquareTerminal,
  run_checks: ClipboardCheck,
  todo_write: ListTodo,
  submit_plan: ListChecks,
  ask_user: HelpCircle,
  task: Bot,
  job_list: Play,
  job_output: Play,
  job_kill: Play,
  git_status: GitBranch,
  git_diff: GitBranch,
  git_log: GitBranch,
  /* objetivo persistente (docs/goals/code-goals/PLAN.md §10.5) */
  goal: Target,
  /* Composio tools (Fase 2) */
  composio__search: Search,
  composio__schemas: BookOpen,
  composio__multi_execute: Send,
  composio__connections: PlugZap,
  composio__wait: Clock,
  /* MCP server management */
  mcp_manage: Server,
};

/** MCP tools share the generic Plug glyph; static tools keep their map icon. */
function toolIcon(name: string): LucideIcon {
  if (isMcpToolName(name)) return Plug;
  return TOOL_ICONS[name] ?? Wrench;
}

const MAX_DOMAINS = 5;
const MAX_PAGE_CHIPS = 6;
const MAX_FILE_CHIPS = 4;

/** Tools do harness de código: uma linha por chamada (ver `ToolCallRow`). */
const CODE_TOOL_NAMES = new Set([
  'mcp_manage',
  'read_file',
  'read_tool_output',
  'list_dir',
  'search_files',
  'search_text',
  'write_file',
  'edit_file',
  'run_command',
  'run_checks',
  'todo_write',
  'submit_plan',
  'ask_user',
  'task',
  'job_list',
  'job_output',
  'job_kill',
  'git_status',
  'git_diff',
  'git_log',
  'validate_ui',
]);

/** Live counter while the turn streams (500ms tick). */
function useLiveElapsed(active: boolean, startedAt?: number | null): number | null {
  const [elapsed, setElapsed] = useState<number | null>(null);

  useEffect(() => {
    if (!active) {
      setElapsed(null);
      return undefined;
    }
    const start = startedAt ?? Date.now();
    const update = () => setElapsed(Math.max(0, Date.now() - start));
    update();
    const timer = setInterval(update, 500);
    return () => clearInterval(timer);
  }, [active, startedAt]);

  return elapsed;
}

interface ReasoningRowProps {
  text: string;
  streaming: boolean;
  /** Row label; the per-response transcript uses "Reasoning". */
  label?: string;
  /** Model time of the step, shown next to the label when known. */
  durationMs?: number | null;
}

/**
 * One reasoning block of the agent timeline. Like a tool row, the raw
 * reasoning is a detail: it starts collapsed and expands on demand, so long
 * chain-of-thought blocks never dominate the transcript.
 */
function ReasoningRow({ text, streaming, label, durationMs = null }: ReasoningRowProps) {
  const { t } = useTranslation('chat');
  const [open, setOpen] = useState(false);
  const title = label ?? t('trace.thought');
  const duration =
    durationMs != null && durationMs >= 1000 ? formatThinkingDuration(durationMs) : null;
  return (
    <li className="min-w-0">
      <Collapsible.Root open={open} onOpenChange={setOpen}>
        <Collapsible.Trigger asChild>
          <button
            type="button"
            data-live={streaming ? 'true' : undefined}
            data-no-scale="true"
            className={cn(CHAT_CAPSULE_CLASS, 'px-2 py-1')}
          >
            <ChatIconTile tone={streaming ? 'accent' : 'neutral'} size="xs">
              <Brain aria-hidden className="size-3.5" strokeWidth={1.9} />
            </ChatIconTile>
            <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-foreground">
              {duration
                ? t('trace.labelWithDuration', { label: title, duration })
                : title}
            </span>
            {streaming ? <Spinner size="xs" className="shrink-0 text-accent" /> : null}
            <ChevronDown
              aria-hidden
              className={cn(
                'size-3.5 shrink-0 text-foreground-subtle transition-transform duration-150',
                streaming ? 'ml-0' : 'ml-auto',
                open && 'rotate-180',
              )}
            />
          </button>
        </Collapsible.Trigger>
        <Collapsible.Content>
          <div className={cn(CHAT_PANEL_CLASS, 'ml-1 mt-1.5 p-2.5')}>
            <Slot name="chat.reasoning.body.frame" owner={{ text, streaming }}>
              <Markdown content={text} variant="thinking" streaming={streaming} />
            </Slot>
          </div>
        </Collapsible.Content>
      </Collapsible.Root>
    </li>
  );
}

/**
 * True while the last reasoning block of a streaming turn is still the active
 * step. Mirrors the running indicator used by tool rows: it stays on during
 * reasoning (including transitions where the phase is not yet/any longer
 * `reasoning`) and turns off once text or a tool takes over.
 */
function isLiveReasoningRow(
  streaming: boolean,
  phase: AgentStepsPhase | null,
  index: number,
  lastReasoningIndex: number,
): boolean {
  return (
    streaming &&
    index === lastReasoningIndex &&
    phase !== 'text' &&
    phase !== 'tool'
  );
}

/**
 * Rows of a trace block: reasoning lines (collapsed Markdown) interleaved with
 * one row per harness tool call or an aggregated row for Chat tools.
 */
function TraceEntryRows({
  entries,
  streaming,
  phase,
  parentConversationId,
  showReasoningDuration = false,
}: {
  entries: AgentTraceEntry[];
  streaming: boolean;
  phase: AgentStepsPhase | null;
  parentConversationId: string;
  /** Per-response groups label the step time ("Raciocínio 2s"); Chat doesn't. */
  showReasoningDuration?: boolean;
}) {
  const lastReasoningIndex = useMemo(() => {
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      if (entries[index].kind === 'reasoning') return index;
    }
    return -1;
  }, [entries]);

  const { t } = useTranslation('chat');

  return (
    <ol className="flex flex-col gap-1">
      {entries.map((entry, index) => {
        if (entry.kind === 'reasoning') {
          // Reasoning is Markdown (docs/MARKDOWN.md §4) rendered by the
          // compact/muted `Markdown` variant. The streaming caret belongs
          // only to the last block while the model is thinking; the row
          // itself starts collapsed like a tool row.
          return (
            <ComponentSlot
              key={`reasoning-${index}`}
              name="chat.message.reasoning"
              fallback={ReasoningRow as unknown as ComponentType<Record<string, unknown>>}
              props={{
                text: entry.text,
                label: showReasoningDuration ? t('trace.reasoning') : undefined,
                durationMs: showReasoningDuration ? (entry.durationMs ?? null) : null,
                streaming: isLiveReasoningRow(streaming, phase, index, lastReasoningIndex),
              }}
            />
          );
        }

        // Tools do harness: detalhe por chamada (verbo + alvo + status +
        // diff/saída sob demanda), como o "Think/Edit/Pwsh" do DSH.
        if (CODE_TOOL_NAMES.has(entry.group.name) || isMcpToolName(entry.group.name)) {
          return (
            <Fragment key={`tools-${index}`}>
              {entry.group.tools.map((tool) => (
                <Slot
                  key={tool.id}
                  name="chat.message.tool"
                  entryKey={tool.name}
                  owner={{ tool }}
                  fallback={
                    <ToolCallRow
                      tool={tool}
                      icon={toolIcon(tool.name)}
                      parentConversationId={parentConversationId}
                    />
                  }
                />
              ))}
            </Fragment>
          );
        }

        return (
          <Slot key={`tools-${index}`} name="chat.message.tool.group.frame" owner={{ group: entry.group }}>
            <li className="ui-chat-panel flex min-w-0 items-start gap-2.5 rounded-xl px-2 py-1.5">
              <ChatIconTile
                size="xs"
                decorative={!entry.group.toolkitHints?.length}
                tone={
                  entry.group.status === 'running'
                    ? 'accent'
                    : entry.group.status === 'error'
                      ? 'danger'
                      : 'neutral'
                }
                className="mt-0.5"
              >
                <ToolMarker group={entry.group} />
              </ChatIconTile>
              <ToolActivity group={entry.group} />
            </li>
          </Slot>
        );
      })}
    </ol>
  );
}

/** Compact one-line action row. Full output/diff stays in the detailed view. */
function CompactToolRow({ row }: { row: Extract<CompactTurnRow, { kind: 'tool' }> }) {
  const Icon = toolIcon(row.toolName);
  const running = row.status === 'running';
  const failed = row.status === 'error';
  return (
    <li aria-label={row.label} className="min-w-0">
      <div
        data-live={running ? 'true' : undefined}
        data-tone={failed ? 'danger' : undefined}
        className={cn(CHAT_CAPSULE_CLASS, 'px-2 py-1.5')}
      >
        <ChatIconTile tone={running ? 'accent' : failed ? 'danger' : 'neutral'} size="xs">
          <Icon aria-hidden className="size-3.5" strokeWidth={1.9} />
        </ChatIconTile>
        <span className="shrink-0 text-[12px] font-semibold text-foreground">
          {row.verb}
        </span>
        {row.detail ? (
          <code
            title={row.detail}
            className="min-w-0 truncate font-mono text-[11.5px] text-foreground-muted"
          >
            {row.detail}
          </code>
        ) : null}
        {running ? <Spinner size="xs" className="ml-auto shrink-0 text-accent" /> : null}
        {failed ? (
          <TriangleAlert
            aria-hidden
            className="ml-auto size-3.5 shrink-0 text-danger"
          />
        ) : null}
      </div>
    </li>
  );
}

/** Chronological, height-capped action list used by default in chat. */
function CompactTraceRows({
  rows,
  streaming,
  phase,
}: {
  rows: CompactTurnRow[];
  streaming: boolean;
  phase: AgentStepsPhase | null;
}) {
  let lastReasoningIndex = -1;
  rows.forEach((row, index) => {
    if (row.kind === 'reasoning') lastReasoningIndex = index;
  });

  return (
    <ol className="flex flex-col gap-0.5">
      {rows.map((row, index) =>
        row.kind === 'reasoning' ? (
          <ComponentSlot
            key={row.id}
            name="chat.message.reasoning"
            fallback={ReasoningRow as unknown as ComponentType<Record<string, unknown>>}
            props={{
              text: row.text,
              durationMs: null,
              streaming: isLiveReasoningRow(streaming, phase, index, lastReasoningIndex),
            }}
          />
        ) : (
          <Slot
            key={row.id}
            name="chat.message.tool"
            entryKey={row.toolName}
            owner={{ tool: row.tool }}
            fallback={<CompactToolRow row={row} />}
          />
        ),
      )}
    </ol>
  );
}

/**
 * The "thinking space" of an assistant turn (DESIGN §6.3): a single
 * collapsible timeline that interleaves the model's reasoning with the steps
 * it took (web searches, pages read, files created), replacing the old
 * stand-alone reasoning block and tool cards.
 */
export function AgentSteps({
  message,
  streaming,
  phase,
  startedAt,
  bubbleFormat = false,
  className,
}: AgentStepsProps) {
  const { t, i18n } = useTranslation('chat');
  const reduceMotion = useReduceMotion();
  // `buildAgentTrace` resolves localized labels, so the language is a dependency.
  const entries = useMemo(
    () => buildAgentTrace(message),
    [message.reasoning, message.toolCalls, message.trace, i18n.language],
  );
  const hasReasoning = hasTraceReasoning(entries);
  const toolCount = countTraceTools(entries);
  const running = entries.some(
    (entry) => entry.kind === 'tools' && entry.group.status === 'running',
  );
  const liveElapsed = useLiveElapsed(streaming, startedAt);

  // Decisão de UX (2026-10): os cards de apresentação das tools (`file_change`,
  // `todos`, `plan`, `job`, `answers`) **não** são mais renderizados no
  // transcript. O bloco "Thinking" já mostra o que o agente está fazendo e os
  // estados de plano/tarefas/jobs vivem no popover do composer
  // (`CodeSessionControls`), evitando duplicação e poluição do chat.

  // Auto-open while the agent works and collapse once the answer is ready
  // (same behavior as the previous reasoning block; the user can reopen).
  // Layout Agentes: o bloco de pensamento/trabalho começa fechado por padrão,
  // independentemente da preferência global. O usuário ainda pode expandir.
  // Layout Code: o tempo do turno inclui ferramentas e comandos, então o
  // título agregado fala em "Trabalhou por …". No Chat o bloco resume apenas o
  // raciocínio do modelo → "Pensou por …" (DESIGN §6.3).
  const layoutMode = useUiStore((state) => state.layoutMode);
  const chatDetailedSteps = useAppStore(
    (state) => state.settings.detailedAgentStepsEnabled === true,
  );
  const agentStepViewer = useAppStore((state) => isAgentStepViewerEnabled(state.settings));
  // Only chat switches to the compact, height-capped action list by default;
  // Code keeps its detailed transcript and Agents has its own opt-in viewer.
  const compact = layoutMode === 'chat' && !chatDetailedSteps;
  const compactRows = useMemo(
    () => (compact ? buildCompactTurnRows(entries) : []),
    [compact, entries],
  );
  const compactSummary = useMemo(
    () => (compact ? summarizeCompactTurn(entries) : null),
    [compact, entries],
  );
  const collapsedByDefault =
    useAppStore((state) => state.settings.thinkingCollapsedByDefault) ||
    layoutMode === 'agent';
  const [open, setOpen] = useState(() => (collapsedByDefault ? false : streaming));
  const wasStreaming = useRef(streaming);
  const previousLayout = useRef(layoutMode);
  useEffect(() => {
    if (layoutMode === 'agent' && previousLayout.current !== 'agent') {
      setOpen(false);
    }
    previousLayout.current = layoutMode;
  }, [layoutMode]);
  useEffect(() => {
    const was = wasStreaming.current;
    wasStreaming.current = streaming;
    if (collapsedByDefault) return;
    if (streaming) setOpen(true);
    else if (was) setOpen(false);
  }, [streaming, collapsedByDefault]);

  // Per-response transcript (Code and Agentes): intermediate narration from
  // the trace becomes normal body text and the work after it is collapsed
  // into "Usou N …" groups. Chat keeps the single thinking block above the
  // answer; legacy messages without `trace[].text` fall back to it too.
  const blocks = useMemo(
    () => buildAgentResponseBlocks(message),
    [message.reasoning, message.toolCalls, message.trace, i18n.language],
  );
  const progressUpdates = useMemo(
    () => (layoutMode === 'agent' ? buildAgentProgressUpdates(message) : []),
    [layoutMode, message.toolCalls],
  );
  // Code and Agentes always use the compact per-stretch line, including the
  // first action before the model produced any narration. Chat keeps its
  // single thinking block.
  const segmented = layoutMode !== 'chat';
  if (segmented) {
    // Agentes default: no work block. Narration stays as normal Markdown,
    // progress updates stay as short plain lines and the live state is the
    // working pill with the current tool activity. The detailed step viewer is
    // opt-in through Settings → General → Agent step viewer.
    if (layoutMode === 'agent' && !agentStepViewer) {
      const narration = bubbleFormat
        ? []
        : blocks.filter(
            (block): block is Extract<AgentResponseBlock, { kind: 'text' }> =>
              block.kind === 'text',
          );
      const showProgressFeed = !bubbleFormat && progressUpdates.length > 0;
      const contentEmpty = (message.content ?? '').trim().length === 0;
      const quietWorking =
        streaming && (contentEmpty || (phase !== null && phase !== 'text'));
      if (narration.length === 0 && !showProgressFeed && !quietWorking) return null;
      const activity = quietWorking ? describeTraceActivity(entries) : null;
      const liveTool = activity?.kind === 'tool' && activity.running ? activity : null;
      const liveStatus = liveTool
        ? [liveTool.label, liveTool.preview].filter(Boolean).join(' · ')
        : null;
      return (
        <div className={className}>
          {narration.map((block, index) => (
            <div key={`text-${index}`} className="mb-3">
              <Markdown content={block.text} />
            </div>
          ))}
          {showProgressFeed ? <AgentProgressFeed updates={progressUpdates} /> : null}
          {quietWorking ? (
            <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1">
              <AgentActivityDots
                size="md"
                label={t('trace.working')}
                className="rounded-full bg-surface-hover px-3 py-2"
              />
              {liveStatus ? (
                <span className="min-w-0 truncate text-[12px] text-foreground-muted">
                  {liveStatus}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      );
    }
    const timelineBlocks: AgentResponseBlock[] =
      blocks.length > 0
        ? blocks
        : streaming && phase !== 'text'
          ? [{ kind: 'execution', entries: [], durationMs: 0 }]
          : [];
    const showProgressFeed =
      layoutMode === 'agent' && !bubbleFormat && progressUpdates.length > 0;
    if (!showProgressFeed) {
      if (timelineBlocks.length === 0) return null;
      return (
        <SegmentedTimeline
          blocks={timelineBlocks}
          parentConversationId={message.conversationId}
          streaming={streaming}
          phase={phase}
          turnDurationMs={message.usage?.durationMs ?? null}
          liveElapsed={liveElapsed}
          className={className}
        />
      );
    }
    return (
      <div className={className}>
        <AgentProgressFeed updates={progressUpdates} />
        {timelineBlocks.length > 0 ? (
          <SegmentedTimeline
            blocks={timelineBlocks}
            parentConversationId={message.conversationId}
            streaming={streaming}
            phase={phase}
            turnDurationMs={message.usage?.durationMs ?? null}
            liveElapsed={liveElapsed}
          />
        ) : null}
      </div>
    );
  }

  const visible = entries.length > 0 || (streaming && phase !== 'text');
  if (!visible) return null;

  const working = streaming && phase !== 'text';
  const duration = formatThinkingDuration(
    streaming ? liveElapsed : (message.usage?.durationMs ?? null),
  );
  // The compact header summarizes the actions by family using the same wording
  // as the detailed rows. While the turn runs, the live label stays in charge.
  const summaryParts: string[] = [];
  if (compactSummary) {
    if (compactSummary.commands > 0) {
      summaryParts.push(t('trace.summary.commands', { count: compactSummary.commands }));
    }
    if (compactSummary.reads > 0) {
      summaryParts.push(t('trace.summary.reads', { count: compactSummary.reads }));
    }
    if (compactSummary.searches > 0) {
      summaryParts.push(t('trace.summary.searches', { count: compactSummary.searches }));
    }
    if (compactSummary.other > 0) {
      summaryParts.push(t('trace.summary.other', { count: compactSummary.other }));
    }
  }
  const compactTitle =
    summaryParts.length > 0
      ? new Intl.ListFormat(i18n.language, { style: 'long', type: 'conjunction' })
          .format(summaryParts)
          .replace(/^./, (char) => char.toLocaleUpperCase(i18n.language))
      : null;
  const title = working
    ? running && phase === 'tool'
      ? t('trace.toolsRunning')
      : t('trace.thinking')
    : compact && compactTitle
      ? compactTitle
      : hasReasoning
        ? duration
          ? t('trace.thoughtFor', { duration })
          : t('trace.reasoning')
        : toolCount > 0
          ? t('trace.steps', { count: toolCount })
          : t('trace.reasoning');
  const shimmer = working && !reduceMotion;

  return (
    <div className={className}>
      <Collapsible.Root open={open} onOpenChange={setOpen} className="mb-3">
        <Collapsible.Trigger asChild>
          <button
            type="button"
            data-live={working ? 'true' : undefined}
            data-no-scale="true"
            className={cn(CHAT_CAPSULE_CLASS, 'px-2.5 py-1.5')}
          >
            <ChatIconTile tone={working ? 'accent' : 'neutral'} size="sm">
              <Brain aria-hidden className="size-3.5" strokeWidth={1.9} />
            </ChatIconTile>
            <span
              className={cn(
                'min-w-0 truncate text-[13px] font-semibold text-foreground-muted',
                shimmer && 'animate-chat-live-pulse',
              )}
            >
              {title}
            </span>
            {working && liveElapsed !== null ? (
              <span className="shrink-0 text-[12px] font-normal tabular-nums text-foreground-subtle">
                · {formatDuration(liveElapsed)}
              </span>
            ) : null}
            {working ? <Spinner size="xs" className="ml-auto shrink-0 text-accent" /> : null}
            <ChevronDown
              aria-hidden
              className={cn(
                'size-3.5 shrink-0 text-foreground-subtle transition-transform duration-150',
                working ? 'ml-0' : 'ml-auto',
                open && 'rotate-180',
              )}
            />
          </button>
        </Collapsible.Trigger>

        <Collapsible.Content>
          <AutoFollowScrollArea
            role={compact ? 'region' : undefined}
            ariaLabel={compact ? title : undefined}
            className={cn(
              'ui-chat-panel mt-2.5 rounded-2xl p-1.5',
              compact || !streaming
                ? 'max-h-80 overflow-y-auto overscroll-contain pr-1'
                : 'overflow-hidden',
            )}
          >
            {compact ? (
              <CompactTraceRows rows={compactRows} streaming={streaming} phase={phase} />
            ) : (
              <TraceEntryRows
                entries={entries}
                streaming={streaming}
                phase={phase}
                parentConversationId={message.conversationId}
              />
            )}
          </AutoFollowScrollArea>
        </Collapsible.Content>
      </Collapsible.Root>
    </div>
  );
}

/**
 * Per-response transcript (layouts Code and Agentes): the model's narration as
 * body Markdown, each followed by a collapsed group with the execution that
 * happened until the next narration (DESIGN §6.3).
 */
function SegmentedTimeline({
  blocks,
  parentConversationId,
  streaming,
  phase,
  turnDurationMs,
  liveElapsed,
  className,
}: {
  blocks: AgentResponseBlock[];
  parentConversationId: string;
  streaming: boolean;
  phase: AgentStepsPhase | null;
  /** Total turn time, shown on the last execution line once it ends. */
  turnDurationMs: number | null;
  /** Wall clock since the turn started while it streams (thinking included). */
  liveElapsed: number | null;
  className?: string;
}) {
  let lastExecution = -1;
  blocks.forEach((block, index) => {
    if (block.kind === 'execution') lastExecution = index;
  });

  return (
    <div className={className}>
      {blocks.map((block, index) =>
        block.kind === 'text' ? (
          <div key={`text-${index}`} className="mb-3">
            <Markdown content={block.text} />
          </div>
        ) : (
          <ExecutionGroup
            key={`exec-${index}`}
            entries={block.entries}
            parentConversationId={parentConversationId}
            durationMs={block.durationMs}
            turnDurationMs={turnDurationMs}
            liveElapsed={liveElapsed}
            isLast={index === lastExecution}
            streaming={streaming}
            phase={phase}
            live={streaming && index === lastExecution && phase !== 'text'}
          />
        ),
      )}
    </div>
  );
}

interface ExecutionGroupProps {
  entries: AgentTraceEntry[];
  parentConversationId: string;
  /** Work time of this stretch (model steps + tool calls). */
  durationMs: number;
  /** Total turn time, shown on the last line once the turn ends. */
  turnDurationMs: number | null;
  /** Wall clock since the turn started while it streams (thinking included). */
  liveElapsed: number | null;
  isLast: boolean;
  streaming: boolean;
  phase: AgentStepsPhase | null;
  /** Current (last) execution group of a streaming turn. */
  live: boolean;
}

/**
 * One execution line of the per-response transcript. Compact by default in
 * every layout: while its stretch runs it shows the live elapsed time and
 * activity preview ("Trabalhando por 12s · pnpm test"); once done it
 * summarizes the work as "Trabalhou por …". Its rows stay behind a collapse
 * and are the reasoning/tool entries in chronological order.
 */
function ExecutionGroup({
  entries,
  parentConversationId,
  durationMs,
  turnDurationMs,
  liveElapsed,
  isLast,
  streaming,
  phase,
  live,
}: ExecutionGroupProps) {
  const { t } = useTranslation('chat');
  const reduceMotion = useReduceMotion();
  const activity = live ? describeTraceActivity(entries) : null;
  const hasTools = entries.some(
    (entry) => entry.kind === 'tools' && entry.group.tools.length > 0,
  );
  const running = entries.some(
    (entry) => entry.kind === 'tools' && entry.group.status === 'running',
  );
  const detailsId = useId();
  // Compact by default, live and finished alike. A manual expansion is kept:
  // the group is keyed by its position, so later streamed rows do not remount it.
  const [open, setOpen] = useState(false);

  // The last line closes the turn, so it reports the whole turn time; earlier
  // stretches report their own work time. The model time of every step belongs
  // to its stretch, and the closing total is never smaller than its parts: while
  // the answer streams, the backend usage is not known yet, so the live wall
  // clock (which includes the thinking) is what keeps the total honest.
  const elapsed = isLast
    ? Math.max(turnDurationMs ?? 0, liveElapsed ?? 0, durationMs)
    : durationMs;
  const formattedDuration = elapsed > 0 ? formatThinkingDuration(elapsed) : null;
  const finishedLabel = formattedDuration
    ? t('trace.workedFor', { duration: formattedDuration })
    : hasTools
      ? t('trace.worked')
      : t('trace.reasoned');
  // The compact line carries the clock while the stretch runs too; the activity
  // preview below keeps showing what the agent is doing right now.
  const label = live
    ? formattedDuration
      ? t('trace.workingFor', { duration: formattedDuration })
      : (activity?.label ?? t('trace.working'))
    : finishedLabel;
  const preview = live ? (activity?.preview ?? null) : null;
  const ActiveIcon =
    activity?.kind === 'tool' ? (TOOL_ICONS[activity.toolName ?? ''] ?? Wrench) : null;
  const shimmer = live && !reduceMotion;

  return (
    <div className="mb-3">
      <Collapsible.Root open={open} onOpenChange={setOpen}>
        <Collapsible.Trigger asChild>
          <button
            type="button"
            aria-controls={detailsId}
            data-live={live ? 'true' : undefined}
            data-no-scale="true"
            className={cn(CHAT_CAPSULE_CLASS, 'px-2.5 py-1.5 text-[13px]')}
          >
            <ChatIconTile tone={live || running ? 'accent' : 'neutral'} size="sm">
              {live ? (
                ActiveIcon ? (
                  <ActiveIcon
                    aria-hidden
                    className={cn(
                      'size-3.5',
                      running ? 'text-accent' : 'text-foreground-subtle',
                    )}
                  />
                ) : (
                  <Spinner size="xs" className="text-accent" />
                )
              ) : hasTools ? (
                <Wrench aria-hidden className="size-3.5" strokeWidth={1.9} />
              ) : (
                <Brain aria-hidden className="size-3.5" strokeWidth={1.9} />
              )}
            </ChatIconTile>
            <span
              className={cn(
                'shrink-0 font-semibold text-foreground-muted',
                shimmer && 'animate-chat-live-pulse',
              )}
            >
              {label}
            </span>
            {preview ? (
              <>
                <span aria-hidden className="shrink-0 text-foreground-subtle">
                  ·
                </span>
                <span className="min-w-0 truncate text-[12px] font-normal text-foreground-subtle">
                  {preview}
                </span>
              </>
            ) : null}
            {live ? <Spinner size="xs" className="ml-auto shrink-0 text-accent" /> : null}
            <ChevronDown
              aria-hidden
              className={cn(
                'size-3.5 shrink-0 text-foreground-subtle transition-transform duration-150',
                live ? 'ml-0' : 'ml-auto',
                open && 'rotate-180',
              )}
            />
          </button>
        </Collapsible.Trigger>

        <Collapsible.Content>
          <AutoFollowScrollArea
            id={detailsId}
            className="ui-chat-panel mt-2.5 max-h-80 overflow-y-auto overscroll-contain rounded-2xl p-2"
          >
            <TraceEntryRows
              entries={entries}
              streaming={streaming && live}
              phase={phase}
              parentConversationId={parentConversationId}
              showReasoningDuration
            />
          </AutoFollowScrollArea>
        </Collapsible.Content>
      </Collapsible.Root>
    </div>
  );
}

/** App logo for a Composio step; falls back to the tool's Lucide icon. */
function AppStepGlyph({ group, Fallback }: { group: ToolGroup; Fallback: LucideIcon }) {
  const toolkits = useAppStore((state) => state.composioToolkits);
  const toolkit = resolveComposioToolkit(group.toolkitHints, toolkits);
  const [failed, setFailed] = useState(false);
  const src = toolkit?.logoUrl;
  useEffect(() => setFailed(false), [src]);
  if (src && /^https:\/\//i.test(src) && !failed) {
    return (
      <img
        src={src}
        alt={toolkit?.name || toolkit?.slug || 'app'}
        title={toolkit?.name || toolkit?.slug || undefined}
        onError={() => setFailed(true)}
        className="size-3.5 shrink-0 rounded-sm object-contain"
      />
    );
  }
  return <Fallback className="size-3.5 text-foreground-subtle" />;
}

function ToolMarker({ group }: { group: ToolGroup }): ReactNode {
  if (group.status === 'running') {
    return <Spinner size="xs" className="text-foreground-subtle" />;
  }
  const Icon = toolIcon(group.name);
  if (group.toolkitHints?.length) {
    return <AppStepGlyph group={group} Fallback={Icon} />;
  }
  if (group.status === 'error') {
    return <TriangleAlert className="size-3.5 text-danger" />;
  }
  return <Icon className="size-3.5 text-foreground-subtle" />;
}

function ToolActivity({ group }: { group: ToolGroup }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-[13px] leading-relaxed text-foreground-muted">{group.label}</span>
        {group.domains.length > 0 ? <DomainSources domains={group.domains} /> : null}
      </div>

      {group.errors.length > 0 ? (
        <ul className="mt-1 flex flex-col gap-0.5">
          {group.errors.map((error, index) => (
            <li key={index} className="break-words text-[12px] leading-relaxed text-danger">
              {error}
            </li>
          ))}
        </ul>
      ) : null}

      {group.pages.length > 0 ? <PageLinks pages={group.pages} /> : null}
      {group.files.length > 0 ? <FileChips files={group.files} /> : null}
    </div>
  );
}

/** Source avatars (one letter per domain) — reads like a row of favicons. */
function DomainSources({ domains }: { domains: string[] }) {
  const { t } = useTranslation('chat');
  const visible = domains.slice(0, MAX_DOMAINS);
  const hidden = domains.length - visible.length;
  return (
    <span
      role="img"
      aria-label={t('trace.sourcesAria', { domains: domains.join(', ') })}
      className="flex items-center gap-1"
    >
      <span aria-hidden className="flex items-center -space-x-1.5">
        {visible.map((domain) => (
          <span
            key={domain}
            title={domain}
            className="flex size-[18px] items-center justify-center rounded-full bg-accent-soft text-[8px] font-semibold uppercase leading-none text-accent ring-2 ring-inset ring-accent/20"
          >
            {domain.charAt(0)}
          </span>
        ))}
      </span>
      {hidden > 0 ? (
        <span className="text-[10px] tabular-nums text-foreground-subtle">+{hidden}</span>
      ) : null}
    </span>
  );
}

/** Pages read by `fetch_url`: dashed-underline links that open in the browser. */
function PageLinks({ pages }: { pages: PageLink[] }) {
  const { t } = useTranslation('chat');
  const visible = pages.slice(0, MAX_PAGE_CHIPS);
  const hidden = pages.length - visible.length;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
      {visible.map((page) => (
        <button
          key={page.url}
          type="button"
          onClick={() => void openExternalUrl(page.url)}
          title={page.url}
          aria-label={t('trace.openPageAria', { title: page.title })}
          className={cn(
            'group/page ui-chat-source-chip flex h-7 max-w-full items-center gap-1.5 rounded-full px-2.5 text-left',
            'text-[12px] font-medium text-foreground-muted',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
          )}
        >
          <span className="min-w-0 truncate">{truncate(page.title, 72)}</span>
          <ArrowUpRight
            aria-hidden
            className="size-3 shrink-0 text-foreground-subtle transition-[opacity,transform] duration-150 group-hover/page:-translate-y-px group-hover/page:opacity-100 motion-reduce:transform-none"
          />
        </button>
      ))}
      {hidden > 0 ? (
        <span className="text-[11px] tabular-nums text-foreground-subtle">+{hidden}</span>
      ) : null}
    </div>
  );
}

/** Artifact names created by `create_file` (the artifact card is rendered below). */
function FileChips({ files }: { files: string[] }) {
  const visible = files.slice(0, MAX_FILE_CHIPS);
  const hidden = files.length - visible.length;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      {visible.map((file) => (
        <span
          key={file}
          title={file}
          className="ui-chat-source-chip flex h-7 max-w-60 items-center gap-1.5 rounded-full px-2 text-[11px] text-foreground-muted"
        >
          <FileText aria-hidden className="size-3 shrink-0 text-accent" strokeWidth={1.9} />
          <span className="truncate">{truncate(file, 48)}</span>
        </span>
      ))}
      {hidden > 0 ? (
        <span className="text-[11px] tabular-nums text-foreground-subtle">+{hidden}</span>
      ) : null}
    </div>
  );
}
