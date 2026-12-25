import { describe, expect, it } from 'vitest';

import { agentBubbleStyle, agentBubbleTint } from './agentBubble';
import { DEFAULT_AGENT_AVATAR } from './agentAvatar';
import type { AgentAvatar } from './types';

type Mascot = Extract<AgentAvatar, { kind: 'mascot' }>;

function mascot(overrides: Partial<Mascot> = {}): AgentAvatar {
  return { ...DEFAULT_AGENT_AVATAR, ...overrides };
}

describe('agentBubbleTint', () => {
  it('uses the mascot preset color and picks contrasting ink', () => {
    expect(agentBubbleTint(mascot({ color: 'blue' }))).toEqual({
      background: '#5865F2',
      ink: '#FFFFFF',
    });
    expect(agentBubbleTint(mascot({ color: 'pink' }))).toEqual({
      background: '#EB459E',
      ink: '#FFFFFF',
    });
    expect(agentBubbleTint(mascot({ color: 'yellow' }))).toEqual({
      background: '#FEE75C',
      ink: '#111114',
    });
  });

  it('prefers a valid custom color over the preset', () => {
    const custom = mascot({ color: 'pink', colorCustom: ' #12AB34 ' });
    expect(agentBubbleTint(custom)).toEqual({
      background: '#12ab34',
      ink: '#111114',
    });
  });

  it('falls back to the preset when the custom color is invalid', () => {
    expect(agentBubbleTint(mascot({ color: 'pink', colorCustom: 'nope' }))).toEqual({
      background: '#EB459E',
      ink: '#FFFFFF',
    });
  });

  it('returns null for image, emoji, and missing avatars', () => {
    expect(
      agentBubbleTint({
        kind: 'image',
        dataUrl: 'data:image/png;base64,AAAA',
        shape: 'circle',
      }),
    ).toBeNull();
    expect(agentBubbleTint({ kind: 'emoji', value: '🤖', shape: 'rounded' })).toBeNull();
    expect(agentBubbleTint(null)).toBeNull();
    expect(agentBubbleTint(undefined)).toBeNull();
  });
});

describe('agentBubbleStyle', () => {
  it('returns inline colors only when a tint exists', () => {
    expect(agentBubbleStyle(null)).toBeUndefined();
    expect(agentBubbleStyle({ background: '#5865F2', ink: '#FFFFFF' })).toEqual({
      backgroundColor: '#5865F2',
      color: '#FFFFFF',
    });
    expect(agentBubbleStyle({ background: '#EB459E', ink: '#FFFFFF' })).toEqual({
      backgroundColor: '#EB459E',
      color: '#FFFFFF',
    });
  });
});
