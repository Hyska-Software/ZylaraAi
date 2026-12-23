// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({
  api: {
    pluginRpc: vi.fn(async () => ({})),
    setPluginEnabled: vi.fn(async () => ({})),
  },
}));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), info: vi.fn(), success: vi.fn() }),
}));

import { PluginContributionBoundary } from '@/components/plugins/PluginHosts';
import { PluginBoundary } from '@/components/plugins/ui/PluginBoundary';
import type { PluginRecord } from '@/lib/plugins/types';

function plugin(version = '1.0.0', updatedAt = 1): PluginRecord {
  return {
    id: 'com.acme.boundary',
    name: 'Boundary',
    version,
    updatedAt,
    manifest: { contributes: { ui: {} } },
    permissions: [],
  } as unknown as PluginRecord;
}

function Boom(): never {
  throw new Error('boom');
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('plugin error boundaries', () => {
  it('resets the contribution boundary when the plugin updates', async () => {
    const { rerender } = render(
      <PluginContributionBoundary plugin={plugin()}>
        <Boom />
      </PluginContributionBoundary>,
    );
    expect(screen.getByRole('alert')).toBeTruthy();

    rerender(
      <PluginContributionBoundary plugin={plugin('1.0.1', 2)}>
        <div>contribution-fixed</div>
      </PluginContributionBoundary>,
    );
    expect(await screen.findByText('contribution-fixed')).toBeTruthy();
  });

  it('resets the slot boundary when the plugin updates', async () => {
    const { rerender } = render(
      <PluginBoundary plugin={plugin()}>
        <Boom />
      </PluginBoundary>,
    );
    expect(screen.getByRole('alert')).toBeTruthy();

    rerender(
      <PluginBoundary plugin={plugin('1.0.0', 2)}>
        <div>slot-fixed</div>
      </PluginBoundary>,
    );
    expect(await screen.findByText('slot-fixed')).toBeTruthy();
  });
});
