import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import userEvent from '@testing-library/user-event';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from './select';
import { chooseSelectOption, selectCombobox } from './select.testing';

interface FixtureProps {
  value?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
}

function Fixture({ value = '1h', onValueChange = () => {}, disabled }: FixtureProps) {
  return (
    <Select value={value} onValueChange={onValueChange} disabled={disabled}>
      <SelectTrigger aria-label="TTL do cache" size="sm">
        <SelectValue placeholder="Escolha uma opção" />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectLabel>Cache</SelectLabel>
          <SelectItem value="1h">1 hour (default)</SelectItem>
          <SelectItem value="5m">5 minutes</SelectItem>
        </SelectGroup>
        <SelectSeparator />
        <SelectItem value="off" disabled>
          Desligado
        </SelectItem>
      </SelectContent>
    </Select>
  );
}

describe('Select (shared primitive)', () => {
  afterEach(cleanup);

  it('renders a capsule combobox trigger with the shared surface classes', () => {
    render(<Fixture />);

    const trigger = selectCombobox('TTL do cache');
    expect(trigger.className).toContain('ui-btn-capsule');
    expect(trigger.className).toContain('rounded-2xl');
    expect(trigger.className).toContain('h-8');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.textContent).toContain('1 hour (default)');
  });

  it('opens the raised panel, marks the selected option and reports the choice', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Fixture onValueChange={onValueChange} />);

    await user.click(selectCombobox('TTL do cache'));

    const listbox = await screen.findByRole('listbox');
    expect(listbox.className).toContain('rounded-2xl');
    expect(listbox.className).toContain('bg-surface-raised');
    expect(listbox.className).toContain('shadow-popover');
    expect(listbox.className).toContain('ring-border');

    const selected = screen.getByRole('option', { name: '1 hour (default)' });
    expect(selected.className).toContain('ui-menu-item');
    expect(selected.getAttribute('aria-selected')).toBe('true');
    expect(selected.getAttribute('data-state')).toBe('checked');

    await user.click(screen.getByRole('option', { name: '5 minutes' }));
    expect(onValueChange).toHaveBeenCalledWith('5m');
  });

  it('keeps the empty-string convention through the internal sentinel', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    function StatefulFixture() {
      const [value, setValue] = useState('');
      return (
        <Select
          value={value}
          onValueChange={(next) => {
            setValue(next);
            onValueChange(next);
          }}
        >
          <SelectTrigger aria-label="Provedor">
            <SelectValue placeholder="Escolha" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="">Todos os provedores</SelectItem>
            <SelectItem value="go">Go</SelectItem>
          </SelectContent>
        </Select>
      );
    }
    render(<StatefulFixture />);

    const trigger = selectCombobox('Provedor');
    expect(trigger.textContent).toContain('Todos os provedores');

    await user.click(trigger);
    await user.click(await screen.findByRole('option', { name: 'Go' }));
    expect(onValueChange).toHaveBeenCalledWith('go');
    expect(trigger.textContent).toContain('Go');

    await user.click(trigger);
    await user.click(await screen.findByRole('option', { name: 'Todos os provedores' }));
    expect(onValueChange).toHaveBeenLastCalledWith('');
    expect(trigger.textContent).toContain('Todos os provedores');
  });

  it('does not select a disabled option', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Fixture onValueChange={onValueChange} />);

    await user.click(selectCombobox('TTL do cache'));
    const disabled = await screen.findByRole('option', { name: 'Desligado' });
    expect(disabled.getAttribute('data-disabled')).not.toBeNull();
    await user.click(disabled);
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('respects the disabled state and invalid styling', () => {
    const { rerender } = render(<Fixture disabled />);
    expect((selectCombobox('TTL do cache') as HTMLButtonElement).disabled).toBe(true);

    rerender(
      <Select value="1h" onValueChange={() => {}}>
        <SelectTrigger aria-label="TTL do cache" invalid>
          <SelectValue placeholder="Escolha" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="1h">1 hour (default)</SelectItem>
        </SelectContent>
      </Select>,
    );
    const trigger = selectCombobox('TTL do cache');
    expect(trigger.getAttribute('aria-invalid')).toBe('true');
    expect(trigger.className).toContain('aria-invalid:bg-danger-soft');
  });

  it('uses the md size by default and shows the placeholder while uncontrolled', () => {
    render(
      <Select>
        <SelectTrigger aria-label="Vazio">
          <SelectValue placeholder="Escolha uma opção" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="a">A</SelectItem>
        </SelectContent>
      </Select>,
    );

    const trigger = selectCombobox('Vazio');
    expect(trigger.className).toContain('h-10');
    expect(trigger.textContent).toContain('Escolha uma opção');
    const placeholder = screen.getByText('Escolha uma opção');
    expect(placeholder.className).toContain('text-foreground-subtle');
  });

  it('opens from the keyboard and closes with Escape', async () => {
    const user = userEvent.setup();
    render(<Fixture />);

    const trigger = selectCombobox('TTL do cache');
    trigger.focus();
    await user.keyboard('{ArrowDown}');
    expect(await screen.findByRole('option', { name: '1 hour (default)' })).toBeTruthy();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });
});
