// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useAppStore, useUiStore } from '@/lib/store';
import { ComposerAppsChip } from './ComposerAppsChip';

describe('ComposerAppsChip', () => {
  afterEach(() => cleanup());

  beforeEach(() => {
    useUiStore.setState({ settingsOpen: false, settingsTab: 'general' });
    useAppStore.setState({
      composioConnections: [
        {
          toolkit: 'gmail',
          status: 'ACTIVE',
          connectedAccountId: 'ca_1',
          alias: null,
          wordId: null,
        },
        {
          toolkit: 'github',
          status: 'INITIATED',
          connectedAccountId: 'ca_2',
          alias: null,
          wordId: null,
        },
      ],
    });
  });

  it('shows the active connection count in the accessible label', () => {
    render(<ComposerAppsChip />);
    expect(screen.getByRole('button', { name: 'Gerenciar apps conectados; 1 ativos' })).toBeTruthy();
  });

  it('opens the Apps settings tab without calling IPC on mount', () => {
    render(<ComposerAppsChip />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Gerenciar apps conectados; 1 ativos' }),
    );
    expect(useUiStore.getState().settingsOpen).toBe(true);
    expect(useUiStore.getState().settingsTab).toBe('apps');
  });
});
