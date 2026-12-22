import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SETTINGS_TAB,
  isSettingsTabId,
  SETTINGS_TABS,
  SETTINGS_TAB_GROUPS,
} from './settingsTabs';

describe('settings tab contract', () => {
  it('places every built-in tab in exactly one rail group', () => {
    const grouped = SETTINGS_TAB_GROUPS.flatMap((group) =>
      group.tabs.map((tab) => tab.id),
    );
    const expected = SETTINGS_TABS.map((tab) => tab.id);

    expect([...grouped].sort()).toEqual([...expected].sort());
    expect(new Set(grouped).size).toBe(grouped.length);
  });

  it('accepts the updates tab, the voice tab and plugin-owned tabs', () => {
    expect(isSettingsTabId('updates')).toBe(true);
    expect(isSettingsTabId('voice')).toBe(true);
    expect(isSettingsTabId('plugin:acme:panel')).toBe(true);
    expect(isSettingsTabId('plugin:acme')).toBe(false);
    expect(isSettingsTabId('unknown')).toBe(false);
  });

  it('keeps General as the default tab', () => {
    expect(DEFAULT_SETTINGS_TAB).toBe('general');
  });
});
