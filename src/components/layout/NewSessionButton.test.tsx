// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { setLanguage } from '@/lib/i18n';
import { useChatStore, useUiStore } from '@/lib/store';
import { NewSessionButton } from './NewSessionButton';

beforeEach(async () => {
  await setLanguage('en', { persist: false });
  useUiStore.setState({ activeAgentId: 'agent-1' });
});

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await setLanguage('pt-BR', { persist: false });
});

describe('NewSessionButton', () => {
  it('dispatches the Code new session event', () => {
    const dispatch = vi.spyOn(window, 'dispatchEvent');
    render(<NewSessionButton layout="code" />);

    fireEvent.click(screen.getByRole('button', { name: 'New session' }));

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'zylara:code-new-session' }),
    );
  });

  it('starts an agent conversation and disables without an agent', async () => {
    const start = vi
      .spyOn(useChatStore.getState(), 'startNewConversation')
      .mockResolvedValue(null);
    const view = render(<NewSessionButton layout="agent" />);

    fireEvent.click(screen.getByRole('button', { name: 'New conversation' }));
    expect(start).toHaveBeenCalledWith('agent', { agentId: 'agent-1' });

    view.unmount();
    useUiStore.setState({ activeAgentId: null });
    render(<NewSessionButton layout="agent" />);

    expect(
      (screen.getByRole('button', { name: 'New conversation' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});
