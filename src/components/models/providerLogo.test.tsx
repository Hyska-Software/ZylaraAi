// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

vi.mock('@/lib/api', () => ({ api: {} }));

import { BUILTIN_THEME_ID, useThemeStore } from '@/lib/store/themeStore';
import type { ModelListEntry } from '@/lib/modelMenu';
import { ModelDetailPanel } from './ModelDetailPanel';
import { ModelRow } from './ModelRow';

const zylaraEntry: ModelListEntry = {
  providerId: 'zylara-ai',
  providerName: 'ZylaraAI',
  providerShortName: 'ZylaraAI',
  favorite: false,
  model: {
    id: 'zylara-preview',
    name: 'Zylara Preview',
    family: 'default',
    protocols: ['openai-chat'],
    reasoning: false,
    reasoningOptions: [],
    attachment: false,
    modalities: { input: ['text'], output: ['text'] },
    contextWindow: 128_000,
    maxOutput: 8_192,
    cost: { input: 0.1, output: 0.2 },
    openWeights: false,
    tags: [],
    status: 'stable',
  },
};

afterEach(() => cleanup());
beforeEach(() => useThemeStore.setState({ activeId: BUILTIN_THEME_ID }));

function hasZylaraLogo(node: HTMLElement): boolean {
  return Boolean(node.querySelector('img[src="/brand/zylara-mark.svg"]'));
}

describe('Provider logo in the model picker', () => {
  it('shows the app logo next to the provider in a model row', () => {
    const { container } = render(
      <ModelRow
        entry={zylaraEntry}
        id="option-zylara"
        active={false}
        selected={false}
        showProvider
        onActivate={() => {}}
        onPick={() => {}}
      />,
    );

    expect(hasZylaraLogo(container)).toBe(true);
    expect(container.textContent).toContain('ZylaraAI');
  });

  it('shows the app logo next to the provider in the detail panel', () => {
    const { container } = render(
      <ModelDetailPanel entry={zylaraEntry} favorite={false} onFavoriteToggle={() => {}} />,
    );

    expect(hasZylaraLogo(container)).toBe(true);
    expect(container.textContent).toContain('ZylaraAI');
  });
});
