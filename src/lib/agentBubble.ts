import type { CSSProperties } from 'react';

import { mascotColorHex } from './agentAvatar';
import { contrastTextColor } from './contrast';
import type { AgentAvatar } from './types';

export interface AgentBubbleTint {
  background: string;
  ink: string;
}

/**
 * Bubble color of an agent conversation: the mascot's base color and a
 * readable text ink from the shared contrast rule (`contrastTextColor`: white
 * unless dark ink reaches the minimum contrast). Image/emoji avatars carry no
 * color and keep the default user bubble; the same applies when the avatar is
 * missing.
 */
export function agentBubbleTint(avatar: AgentAvatar | null | undefined): AgentBubbleTint | null {
  if (!avatar || avatar.kind !== 'mascot') return null;
  const background = mascotColorHex(avatar);
  return { background, ink: contrastTextColor(background) };
}

/** Inline content colors for a tinted user bubble (avatar palette exception). */
export function agentBubbleStyle(tint: AgentBubbleTint | null): CSSProperties | undefined {
  if (!tint) return undefined;
  return { backgroundColor: tint.background, color: tint.ink };
}
