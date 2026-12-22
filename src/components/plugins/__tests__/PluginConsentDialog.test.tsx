// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PluginConsentDialog } from '@/components/plugins/PluginConsentDialog';

const data = {
  id: 'com.acme.notes',
  name: 'Acme Notes',
  version: '1.2.0',
  publisher: 'Acme Labs',
  signatureStatus: 'verified',
  permissions: ['storage.read', 'ui.sidebar'],
  newPermissions: ['ui.sidebar'],
  trusted: false,
  engineOk: true,
};

afterEach(cleanup);

describe('PluginConsentDialog', () => {
  it('shows permissions on Clesson surfaces with semantic badges and a primary confirm', async () => {
    const onConfirm = vi.fn();
    render(
      <PluginConsentDialog
        open
        onOpenChange={() => {}}
        data={data}
        busy={false}
        mode="install"
        devMode={false}
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Instalar Acme Notes?' })).toBeTruthy();
    expect(screen.getByText('Assinado')).toBeTruthy();
    expect(screen.getByText('nova')).toBeTruthy();
    expect(document.querySelector('.ui-info-card')).toBeTruthy();

    const confirm = screen.getByRole('button', { name: 'Instalar' });
    expect(confirm.className).toContain('ui-btn-primary');
    await userEvent.setup().click(confirm);
    expect(onConfirm).toHaveBeenCalledWith(['storage.read', 'ui.sidebar'], false, false);
  });

  it('requires typing the plugin id before trusting a full-access plugin', async () => {
    const onConfirm = vi.fn();
    render(
      <PluginConsentDialog
        open
        onOpenChange={() => {}}
        data={{ ...data, trusted: true }}
        busy={false}
        mode="install"
        devMode={false}
        onConfirm={onConfirm}
      />,
    );

    const confirm = screen.getByRole('button', { name: 'Instalar' });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    const input = screen.getByPlaceholderText('com.acme.notes');
    await userEvent.setup().type(input, 'com.acme.notes');
    expect((confirm as HTMLButtonElement).disabled).toBe(false);
  });
});
