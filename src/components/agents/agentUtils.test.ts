import { describe, expect, it } from 'vitest';

import { isDefaultMainConversationTitle } from './agentUtils';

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
