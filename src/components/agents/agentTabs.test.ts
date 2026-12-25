import { describe, expect, it } from 'vitest';

import {
  removeAgentConversationTab,
  sameAgentConversationTabs,
  syncAgentConversationTabs,
} from './agentTabs';

const validIds = new Set(['main', 'a', 'b', 'c']);

describe('syncAgentConversationTabs', () => {
  it('pins the main conversation first and keeps the stored order', () => {
    expect(
      syncAgentConversationTabs({
        openTabs: ['b', 'main', 'a'],
        validIds,
        mainId: 'main',
        activeId: 'b',
      }),
    ).toEqual(['main', 'b', 'a']);
  });

  it('drops missing conversations, removes duplicates and appends the active one', () => {
    expect(
      syncAgentConversationTabs({
        openTabs: ['b', 'b', 'deleted'],
        validIds,
        mainId: 'main',
        activeId: 'c',
      }),
    ).toEqual(['main', 'b', 'c']);
  });

  it('adds the main tab when the stored list is empty', () => {
    expect(
      syncAgentConversationTabs({
        openTabs: [],
        validIds,
        mainId: 'main',
        activeId: 'main',
      }),
    ).toEqual(['main']);
  });

  it('keeps an active non-main conversation when there is no main tab', () => {
    expect(
      syncAgentConversationTabs({
        openTabs: [],
        validIds,
        mainId: null,
        activeId: 'a',
      }),
    ).toEqual(['a']);
  });

  it('returns the same order when nothing changed', () => {
    const first = syncAgentConversationTabs({
      openTabs: ['main', 'a'],
      validIds,
      mainId: 'main',
      activeId: 'a',
    });
    const second = syncAgentConversationTabs({
      openTabs: first,
      validIds,
      mainId: 'main',
      activeId: 'a',
    });
    expect(sameAgentConversationTabs(first, second)).toBe(true);
  });
});

describe('removeAgentConversationTab', () => {
  it('suggests the next tab, then the previous, when closing', () => {
    expect(removeAgentConversationTab(['main', 'a', 'b'], 'a')).toEqual({
      tabs: ['main', 'b'],
      neighborId: 'b',
    });
    expect(removeAgentConversationTab(['main', 'a', 'b'], 'b')).toEqual({
      tabs: ['main', 'a'],
      neighborId: 'a',
    });
    expect(removeAgentConversationTab(['main'], 'main')).toEqual({
      tabs: [],
      neighborId: null,
    });
  });

  it('is a no-op for an unknown tab', () => {
    expect(removeAgentConversationTab(['main', 'a'], 'missing')).toEqual({
      tabs: ['main', 'a'],
      neighborId: null,
    });
  });
});
