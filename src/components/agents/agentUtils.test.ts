import { describe, expect, it } from 'vitest';

import { channelReplyTargets, isDefaultMainConversationTitle } from './agentUtils';

describe('isDefaultMainConversationTitle', () => {
  it('accepts the label in the active locale', () => {
    expect(isDefaultMainConversationTitle('Conversa principal', 'Conversa principal')).toBe(true);
  });

  it('accepts legacy labels saved in other locales', () => {
    expect(isDefaultMainConversationTitle('Main conversation', 'Conversa principal')).toBe(true);
    expect(isDefaultMainConversationTitle('Conversación principal', 'Conversa principal')).toBe(true);
  });

  it('keeps a custom main-thread title', () => {
    expect(isDefaultMainConversationTitle('Planejamento', 'Conversa principal')).toBe(false);
  });
});

describe('channelReplyTargets', () => {
  const members = [
    { id: 'agent-1', name: 'Ana' },
    { id: 'agent-2', name: 'Bia' },
  ];

  it('wakes every member when the post has no mention', () => {
    expect(channelReplyTargets('oi equipe', members)).toEqual(['agent-1', 'agent-2']);
  });

  it('wakes the member named in the post', () => {
    expect(channelReplyTargets('oi @Bia', members)).toEqual(['agent-2']);
    expect(channelReplyTargets('oi @agent-1', members)).toEqual(['agent-1']);
  });

  it('deduplicates repeated mentions and honours @everyone', () => {
    expect(channelReplyTargets('@Ana @ana @Bia', members)).toEqual(['agent-1', 'agent-2']);
    expect(channelReplyTargets('@everyone olhem', members)).toEqual(['agent-1', 'agent-2']);
  });

  it('wakes nobody when only unknown names were mentioned', () => {
    expect(channelReplyTargets('oi @Ninguém', members)).toEqual([]);
  });

  it('ignores mentions inside words', () => {
    expect(channelReplyTargets('email@Bia.com', members)).toEqual(['agent-1', 'agent-2']);
  });
});
