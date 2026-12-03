// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useUiStore } from '@/lib/store';
import type { ToolPresentation } from '@/lib/types';
import { ToolPresentationCard } from './ToolPresentationCard';

const presentation: ToolPresentation = {
  kind: 'connect_link',
  toolkit: 'gmail',
  url: 'https://connect.composio.dev/link/ln_1',
  status: 'initiated',
};

describe('ToolPresentationCard — connect_link integration', () => {
  afterEach(() => cleanup());

  beforeEach(() => {
    useUiStore.setState({ settingsOpen: false, settingsTab: 'general' });
  });

  it('opens the Apps settings tab from the connection card', () => {
    render(<ToolPresentationCard presentation={presentation} />);
    fireEvent.click(screen.getByRole('button', { name: /Gerenciar a conexão com gmail/ }));
    expect(useUiStore.getState().settingsOpen).toBe(true);
    expect(useUiStore.getState().settingsTab).toBe('apps');
  });
});
