// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({
  api: {
    pluginRpc: vi.fn(async () => ({})),
    setPluginEnabled: vi.fn(async () => ({})),
    getArtifactPreview: vi.fn(async () => null),
  },
}));

import { ArtifactPreview } from '@/components/artifacts/ArtifactPreview';
import { EMPTY_PREFS, usePluginUiPrefs } from '@/lib/plugins/ui/prefs';
import { setPluginUiState } from '@/lib/plugins/ui/registry';
import type { PluginRecord } from '@/lib/plugins/types';
import type { ArtifactContent } from '@/lib/types';

const VIEWER_KEY = 'com.acme.acme:artifact:bin';

const plugin = {
  id: 'com.acme.acme',
  name: 'Acme',
  version: '1.0.0',
  updatedAt: 1,
  permissions: [{ id: 'ui.artifact', granted: true }],
  manifest: { contributes: { ui: {} } },
} as unknown as PluginRecord;

const content: ArtifactContent = {
  artifact: {
    id: 'artifact-1',
    conversationId: 'conv-1',
    name: 'dados.bin',
    mimeType: 'application/x-acme',
    kind: 'binary',
    size: 12,
    createdAt: 1,
  },
  content: null,
  dataBase64: null,
};

function mountUi() {
  setPluginUiState({
    slots: [],
    replacements: [],
    wraps: [],
    pages: [],
    panelTabs: [],
    nav: [],
    settingsTabs: [],
    artifactViewers: [
      {
        key: VIEWER_KEY,
        plugin,
        pluginId: plugin.id,
        id: 'bin',
        title: 'Acme Viewer',
        titleKey: null,
        mimeTypes: ['application/x-acme'],
        entry: null,
        component: () => <div>plugin-viewer</div>,
        priority: 1,
      },
    ],
    variants: [],
    presets: [],
    css: [],
    genui: [],
  });
}

beforeEach(() => {
  usePluginUiPrefs.setState({ ...EMPTY_PREFS });
  mountUi();
});

afterEach(() => cleanup());

describe('ArtifactPreview plugin viewers', () => {
  it('uses a plugin viewer when enabled and filters it out when disabled', () => {
    const { unmount } = render(<ArtifactPreview content={content} />);
    expect(screen.getByText('plugin-viewer')).toBeTruthy();
    unmount();

    usePluginUiPrefs.setState({ ...EMPTY_PREFS, disabled: [VIEWER_KEY] });
    render(<ArtifactPreview content={content} />);
    expect(screen.queryByText('plugin-viewer')).toBeNull();
  });
});
