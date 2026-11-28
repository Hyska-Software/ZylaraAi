import { subagentDescription } from '@/components/agents/agentUtils';
import type {
  ChatMessage,
  Conversation,
  SubagentLiveState,
  ToolCallRecord,
  ToolCallStatus,
} from '@/lib/types';

export type ConversationSubagentStatus =
  | 'starting'
  | 'running'
  | 'done'
  | 'error'
  | 'cancelled';

/** Flat row used by the expandable sub-list in a conversation sidebar row. */
export interface ConversationSubagentRow {
  taskCallId: string;
  conversationId: string | null;
  description: string;
  subagentType: string;
  providerId: string | null;
  modelId: string | null;
  effort: string | null;
  prompt: string | null;
  status: ConversationSubagentStatus;
  steps: number;
  tokens: number | null;
  live: boolean;
}

export interface ConversationSubagentInput {
  children: readonly Conversation[];
  live: Record<string, SubagentLiveState> | null | undefined;
  messages: readonly ChatMessage[] | undefined;
}

interface ToolSubagentInfo {
  taskCallId: string;
  conversationId: string | null;
  description: string;
  subagentType: string;
  providerId: string | null;
  modelId: string | null;
  effort: string | null;
  status: ToolCallStatus;
  steps: number;
  tokens: number | null;
}

function statusOfConversation(child: Conversation): ConversationSubagentStatus {
  switch (child.lastStatus) {
    case 'streaming':
      return 'running';
    case 'error':
    case 'incomplete':
      return 'error';
    case 'cancelled':
      return 'cancelled';
    case 'complete':
      return 'done';
    default:
      return child.messageCount > 0 ? 'done' : 'starting';
  }
}

function statusOfTool(status: ToolCallStatus): ConversationSubagentStatus {
  if (status === 'running') return 'running';
  if (status === 'error') return 'error';
  return 'done';
}

/**
 * Live children still executing. Finished/done/error/cancelled entries remain in
 * the turn map for transcripts, so the sidebar badge must not count them.
 */
export function runningSubagentCount(
  subagents: Record<string, SubagentLiveState> | null | undefined,
): number {
  let count = 0;
  for (const state of Object.values(subagents ?? {})) {
    if (state.status === 'running') count += 1;
  }
  return count;
}

function toolInfo(tool: ToolCallRecord): ToolSubagentInfo | null {
  const presentation = tool.presentation?.kind === 'subagent' ? tool.presentation : null;
  if (!presentation) return null;
  return {
    taskCallId: tool.id,
    conversationId: presentation.conversationId ?? null,
    description: presentation.description,
    subagentType: presentation.subagentType,
    providerId: presentation.providerId ?? null,
    modelId: presentation.modelId ?? null,
    effort: presentation.effort ?? null,
    status: tool.status,
    steps: presentation.steps ?? 0,
    tokens: presentation.usage?.totalTokens ?? null,
  };
}

/**
 * Merges retained child sessions, live turn state and persisted `task` tool
 * presentations into one list ordered by launch (oldest first).
 *
 * The parent transcript is authoritative when loaded: tool calls appear in the
 * order the model issued them. Otherwise the child's `createdAt` is used, which
 * is assigned when the runner creates the child before starting it.
 */
export function conversationSubagentRows({
  children,
  live,
  messages,
}: ConversationSubagentInput): ConversationSubagentRow[] {
  const liveMap = live ?? {};
  const childrenById = new Map<string, Conversation>();
  const taskToConversation = new Map<string, string>();
  for (const child of children) {
    childrenById.set(child.id, child);
    if (child.subagentTaskCallId) {
      taskToConversation.set(child.subagentTaskCallId, child.id);
    }
  }

  const keyOf = (conversationId: string | null | undefined, taskCallId: string | null | undefined) => {
    const linked = taskCallId ? taskToConversation.get(taskCallId) : undefined;
    return linked || conversationId?.trim() || taskCallId?.trim() || '';
  };

  const order = new Map<string, number>();
  const tools = new Map<string, ToolSubagentInfo>();
  let nextOrder = 0;
  for (const message of messages ?? []) {
    for (const tool of message.toolCalls ?? []) {
      const info = toolInfo(tool);
      if (!info) continue;
      const key = keyOf(info.conversationId, info.taskCallId);
      if (!key) continue;
      if (!order.has(key)) order.set(key, nextOrder++);
      tools.set(key, info);
    }
  }

  const rows = new Map<string, ConversationSubagentRow>();
  const insertedAt = new Map<string, number>();
  let insertion = 0;

  for (const child of children) {
    const key = keyOf(child.id, child.subagentTaskCallId ?? null);
    if (!key) continue;
    const tool = tools.get(key);
    const childStatus = statusOfConversation(child);
    const terminal = childStatus === 'error' || childStatus === 'cancelled';
    rows.set(key, {
      taskCallId: child.subagentTaskCallId ?? tool?.taskCallId ?? '',
      conversationId: child.id,
      description: subagentDescription(child.title),
      subagentType: child.subagentType ?? tool?.subagentType ?? 'general',
      providerId: child.providerId || tool?.providerId || null,
      modelId: child.modelId || tool?.modelId || null,
      effort: tool?.effort ?? null,
      prompt: null,
      status: terminal || !tool ? childStatus : statusOfTool(tool.status),
      steps: tool?.steps ?? 0,
      tokens: tool?.tokens ?? null,
      live: false,
    });
    insertedAt.set(key, insertion++);
  }

  for (const [taskCallId, state] of Object.entries(liveMap)) {
    const key = keyOf(state.conversationId, taskCallId);
    if (!key) continue;
    const previous = rows.get(key);
    const tool = tools.get(key);
    rows.set(key, {
      taskCallId,
      conversationId: state.conversationId || previous?.conversationId || tool?.conversationId || null,
      description: state.description || previous?.description || tool?.description || '',
      subagentType: state.subagentType || previous?.subagentType || 'general',
      providerId: state.providerId || previous?.providerId || null,
      modelId: state.modelId || previous?.modelId || null,
      effort: state.effort ?? previous?.effort ?? tool?.effort ?? null,
      prompt: state.prompt || previous?.prompt || null,
      status: state.status,
      steps: state.steps,
      tokens: state.usage?.totalTokens ?? null,
      live: true,
    });
    if (!insertedAt.has(key)) insertedAt.set(key, insertion++);
  }

  for (const [key, tool] of tools) {
    if (rows.has(key)) continue;
    rows.set(key, {
      taskCallId: tool.taskCallId,
      conversationId: tool.conversationId,
      description: tool.description,
      subagentType: tool.subagentType,
      providerId: tool.providerId,
      modelId: tool.modelId,
      effort: tool.effort,
      prompt: null,
      status: statusOfTool(tool.status),
      steps: tool.steps,
      tokens: tool.tokens,
      live: false,
    });
    insertedAt.set(key, insertion++);
  }

  const sortRank = (key: string, row: ConversationSubagentRow): [number, number] => {
    const toolIndex = order.get(key);
    if (toolIndex !== undefined) return [0, toolIndex];
    const created = row.conversationId ? childrenById.get(row.conversationId)?.createdAt : undefined;
    if (typeof created === 'number' && Number.isFinite(created)) return [1, created];
    return [2, Number.MAX_SAFE_INTEGER];
  };

  return [...rows.entries()]
    .sort(([keyA, rowA], [keyB, rowB]) => {
      const [groupA, valueA] = sortRank(keyA, rowA);
      const [groupB, valueB] = sortRank(keyB, rowB);
      return (
        groupA - groupB ||
        valueA - valueB ||
        (insertedAt.get(keyA) ?? 0) - (insertedAt.get(keyB) ?? 0)
      );
    })
    .map(([, row]) => row);
}
