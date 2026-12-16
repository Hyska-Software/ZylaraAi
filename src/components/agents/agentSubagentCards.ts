import {
  conversationSubagentRows,
  type ConversationSubagentInput,
  type ConversationSubagentRow,
} from '@/components/layout/conversationSubagentRows';
import type { ToolCallRecord, UsageInfo } from '@/lib/types';

/** Rich subagent row rendered by the Agents layout subagents dialog. */
export interface AgentSubagentCard extends ConversationSubagentRow {
  durationMs: number | null;
  usage: UsageInfo | null;
  error: string | null;
  /** Latest visible response text (live turn state when available). */
  text: string | null;
  startedAt: number | null;
  updatedAt: number | null;
}

interface ToolSubagentData {
  taskCallId: string;
  conversationId: string | null;
  description: string;
  durationMs: number | null;
  usage: UsageInfo | null;
  prompt: string | null;
  error: string | null;
  startedAt: number | null;
  finishedAt: number | null;
}

function cleanText(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function finiteNumber(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function totalTokensOf(usage: UsageInfo | null): number | null {
  if (!usage) return null;
  const total = finiteNumber(usage.totalTokens);
  if (total !== null) return total;
  const input = finiteNumber(usage.inputTokens) ?? 0;
  const output = finiteNumber(usage.outputTokens) ?? 0;
  const sum = input + output;
  return sum > 0 ? sum : null;
}

function taskPrompt(tool: ToolCallRecord): string | null {
  try {
    const parsed: unknown = JSON.parse(tool.arguments);
    if (!parsed || typeof parsed !== 'object') return null;
    const prompt = (parsed as { prompt?: unknown }).prompt;
    return typeof prompt === 'string' ? cleanText(prompt) : null;
  } catch {
    // Legacy or malformed arguments must not break the list.
    return null;
  }
}

function toolSubagentData(tool: ToolCallRecord): ToolSubagentData | null {
  const presentation = tool.presentation?.kind === 'subagent' ? tool.presentation : null;
  if (!presentation) return null;
  const usage = presentation.usage ?? null;
  const startedAt = finiteNumber(tool.startedAt);
  const finishedAt = finiteNumber(tool.finishedAt);
  const elapsed =
    startedAt !== null && finishedAt !== null ? Math.max(0, finishedAt - startedAt) : null;
  const durationMs =
    finiteNumber(presentation.durationMs) ?? finiteNumber(usage?.durationMs) ?? elapsed;
  return {
    taskCallId: tool.id,
    conversationId: presentation.conversationId ?? null,
    description: presentation.description,
    durationMs,
    usage,
    prompt: taskPrompt(tool),
    error: tool.status === 'error' ? cleanText(tool.result) : null,
    startedAt,
    finishedAt,
  };
}

/**
 * Enriches the shared subagent rows with the exact metrics shown by the Code
 * layout subagent card (duration, usage, route, model effort), plus the error
 * or latest response text and launch timestamps. Ordering and de-duplication
 * stay owned by `conversationSubagentRows`.
 */
export function agentSubagentCards(input: ConversationSubagentInput): AgentSubagentCard[] {
  const rows = conversationSubagentRows(input);
  const tools: ToolSubagentData[] = [];
  for (const message of input.messages ?? []) {
    for (const tool of message.toolCalls ?? []) {
      const data = toolSubagentData(tool);
      if (data) tools.push(data);
    }
  }
  const liveEntries = Object.entries(input.live ?? {});

  const findTool = (row: ConversationSubagentRow): ToolSubagentData | null =>
    tools.find((tool) => tool.taskCallId === row.taskCallId) ??
    (row.conversationId
      ? tools.find((tool) => tool.conversationId === row.conversationId)
      : undefined) ??
    null;

  const findLive = (row: ConversationSubagentRow) => {
    for (const [key, state] of liveEntries) {
      if (
        key === row.taskCallId ||
        state.taskCallId === row.taskCallId ||
        (row.conversationId !== null && state.conversationId === row.conversationId)
      ) {
        return state;
      }
    }
    return null;
  };

  const findChild = (row: ConversationSubagentRow) =>
    input.children.find(
      (child) =>
        child.id === row.conversationId ||
        (row.taskCallId.length > 0 && child.subagentTaskCallId === row.taskCallId),
    ) ?? null;

  return rows.map((row) => {
    const tool = findTool(row);
    const liveState = findLive(row);
    const child = findChild(row);
    const usage = liveState?.usage ?? tool?.usage ?? null;
    const liveStartedAt = finiteNumber(liveState?.startedAt);
    const liveDuration =
      finiteNumber(liveState?.durationMs) ?? finiteNumber(liveState?.usage?.durationMs);
    const durationMs = liveDuration ?? tool?.durationMs ?? null;
    const liveFinishedAt =
      liveState &&
      liveState.status !== 'running' &&
      liveStartedAt !== null &&
      liveDuration !== null
        ? liveStartedAt + liveDuration
        : null;
    const startedAt = liveStartedAt ?? tool?.startedAt ?? finiteNumber(child?.createdAt) ?? null;
    const updatedAt =
      liveFinishedAt ??
      tool?.finishedAt ??
      finiteNumber(child?.updatedAt) ??
      null;
    const description =
      cleanText(row.description) ||
      cleanText(tool?.description) ||
      cleanText(liveState?.description) ||
      '';
    const prompt =
      cleanText(liveState?.prompt) ??
      tool?.prompt ??
      cleanText(child?.preview) ??
      cleanText(row.prompt);

    return {
      ...row,
      description,
      prompt,
      tokens: totalTokensOf(usage) ?? row.tokens,
      durationMs,
      usage,
      error: cleanText(liveState?.error) ?? tool?.error ?? null,
      text: cleanText(liveState?.text),
      startedAt,
      updatedAt,
    };
  });
}
