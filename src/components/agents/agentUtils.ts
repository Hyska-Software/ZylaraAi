import { t } from '@/lib/i18n';
import { formatDate, formatNumber } from '@/lib/i18n/format';
import { resources } from '@/lib/i18n/resources';
import type { ProviderInfo } from '@/lib/types';

export { inputFromAgent } from '@/lib/agentInput';

/** Main-thread titles persisted by older versions in every supported locale. */
const LEGACY_MAIN_TITLES = new Set(
  Object.values(resources).map((catalog) => catalog.agents.threads.main),
);

/**
 * Recognizes both the current localized label and legacy stored titles without
 * duplicating UI copy in code.
 */
export function isDefaultMainConversationTitle(
  title: string,
  localizedTitle: string,
): boolean {
  return title === localizedTitle || LEGACY_MAIN_TITLES.has(title);
}

export function relativeTime(timestamp: number | null | undefined): string {
  if (!timestamp) return '';
  const delta = Date.now() - timestamp;
  if (delta < 60_000) return t('agents:time.now');
  const minutes = Math.floor(delta / 60_000);
  if (minutes < 60) return t('agents:time.minutes', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('agents:time.hours', { count: hours });
  const days = Math.floor(hours / 24);
  if (days < 7) return t('agents:time.days', { count: days });
  return formatDate(new Date(timestamp), { day: '2-digit', month: 'short' });
}

export function modelLabel(
  providers: ProviderInfo[],
  providerId: string,
  modelId: string,
): string {
  const provider = providers.find((entry) => entry.id === providerId);
  const model = provider?.models.find((entry) => entry.id === modelId);
  return model?.name ?? modelId;
}

/** Compact token count for the team cards (`12,4 mil`, `1,2 mi`). */
export function formatUsageTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0';
  return formatNumber(tokens, {
    notation: 'compact',
    maximumFractionDigits: 1,
  });
}

/** USD cost with the locale formatting used by the rest of the app. */
export function formatUsageCost(cost: number): string {
  const value = Number.isFinite(cost) && cost > 0 ? cost : 0;
  return formatNumber(value, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: value < 1 ? 4 : 2,
  });
}

const DEFAULT_DEPARTMENTS: Record<string, true> = { geral: true, general: true };

/** Stable key for grouping: legacy/default departments collapse together. */
export function departmentKey(value: string | null | undefined): string {
  const trimmed = value?.trim() ?? '';
  if (!trimmed) return 'general';
  return DEFAULT_DEPARTMENTS[trimmed.toLowerCase()] === true ? 'general' : trimmed;
}

/**
 * Display label for a department. The known defaults (`Geral`/`General`) are
 * shown in the active language; custom departments stay verbatim.
 */
export function localizedDepartment(value: string | null | undefined): string {
  const trimmed = value?.trim() ?? '';
  if (!trimmed || DEFAULT_DEPARTMENTS[trimmed.toLowerCase()] === true) {
    return t('agents:departments.general');
  }
  return trimmed;
}

/** Strips the localized `Subagent:`/`Subagente:` prefix from a child title. */
export function subagentDescription(title: string): string {
  return title.replace(/^(?:subagent|subagente):\s*/i, '');
}

/** Localized label for a subagent kind, with the raw value as fallback. */
export function subagentTypeLabel(type: string): string {
  switch (type) {
    case 'explore':
      return t('agents:subagent.type.explore');
    case 'review':
      return t('agents:subagent.type.review');
    case 'general':
      return t('agents:subagent.type.general');
    case 'worker':
      return t('agents:subagent.type.worker');
    default:
      return type;
  }
}

export interface ChannelMentionMember {
  id: string;
  name: string;
}

/** Same word boundary rule as `is_boundary` in `channels.rs`. */
function isMentionBoundary(char: string | undefined): boolean {
  return char === undefined || !/[\p{L}\p{N}_-]/u.test(char);
}

/**
 * Mirrors `channel_targets` in `src-tauri/src/commands/channels.rs`: without a
 * leader the backend wakes mentioned members, broadcasts on `@everyone`, or
 * falls back to every member. An unknown-only mention wakes nobody.
 */
export function channelReplyTargets(
  content: string,
  members: readonly ChannelMentionMember[],
): string[] {
  const chars = Array.from(content.toLowerCase());
  const candidates = members
    .flatMap((member) => [
      { key: member.id.toLowerCase(), id: member.id },
      { key: member.name.toLowerCase(), id: member.id },
    ])
    .sort((left, right) => Array.from(right.key).length - Array.from(left.key).length);
  const targets: string[] = [];
  let sawMention = false;
  let foundKnown = false;

  for (let index = 0; index < chars.length; index += 1) {
    if (chars[index] !== '@' || (index > 0 && !isMentionBoundary(chars[index - 1]))) continue;
    sawMention = true;
    const rest = chars.slice(index + 1).join('');
    if (
      rest.startsWith('everyone') &&
      isMentionBoundary(Array.from(rest)[Array.from('everyone').length])
    ) {
      return members.map((member) => member.id);
    }
    const matched = candidates.find((candidate) => {
      if (!rest.startsWith(candidate.key)) return false;
      return isMentionBoundary(Array.from(rest)[Array.from(candidate.key).length]);
    });
    if (matched) {
      foundKnown = true;
      if (!targets.includes(matched.id)) targets.push(matched.id);
      index += Array.from(matched.key).length;
    }
  }

  if (sawMention && !foundKnown) return [];
  return foundKnown ? targets : members.map((member) => member.id);
}
