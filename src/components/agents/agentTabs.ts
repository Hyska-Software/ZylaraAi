/**
 * Pure helpers for the Agentes conversation tabs. The tab set is scoped per
 * agent and always keeps the pinned main conversation first.
 */

/** DOM id of the center surface controlled by the active agent tab. */
export const AGENT_CONVERSATION_PANEL_ID = 'agent-conversation-panel';

export interface SyncAgentConversationTabsInput {
  /** Stored open conversation ids for the active agent, in tab order. */
  openTabs: readonly string[];
  /** Conversations that still exist for this agent (channel threads excluded). */
  validIds: ReadonlySet<string>;
  /** Main conversation id of the agent, when present. */
  mainId?: string | null;
  /** Currently open conversation id of this agent, when present. */
  activeId?: string | null;
}

/**
 * Reconciles the stored tabs with the current conversations: drops deleted or
 * hidden ones, removes duplicates, pins the main conversation first and adds
 * the active conversation at the end when it is not open yet.
 */
export function syncAgentConversationTabs({
  openTabs,
  validIds,
  mainId,
  activeId,
}: SyncAgentConversationTabsInput): string[] {
  const next: string[] = [];
  const seen = new Set<string>();
  const add = (id: string | null | undefined) => {
    if (!id || !validIds.has(id) || seen.has(id)) return;
    seen.add(id);
    next.push(id);
  };

  add(mainId);
  for (const id of openTabs) {
    if (id === mainId) continue;
    add(id);
  }
  add(activeId);
  return next;
}

/** True when both ordered lists contain exactly the same ids. */
export function sameAgentConversationTabs(
  left: readonly string[],
  right: readonly string[],
): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

/**
 * Removes a tab and suggests the neighbor to activate when the closed tab was
 * active (next tab first, then previous). The main tab is never closable by the
 * caller, so a remaining neighbor always exists in practice.
 */
export function removeAgentConversationTab(
  orderedIds: readonly string[],
  closingId: string,
): { tabs: string[]; neighborId: string | null } {
  const index = orderedIds.indexOf(closingId);
  if (index < 0) return { tabs: [...orderedIds], neighborId: null };
  const neighborId = orderedIds[index + 1] ?? orderedIds[index - 1] ?? null;
  return {
    tabs: orderedIds.filter((id) => id !== closingId),
    neighborId,
  };
}
