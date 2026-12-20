// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AlertTriangle, FolderOpen } from 'lucide-react';
import type { SortableListApi } from '@/components/ui';
import { SidebarEmptyState, SidebarFooter, SidebarSectionHeader } from './SidebarPrimitives';
import { SidebarSessionRow } from './SidebarSessionRow';
import { SIDEBAR_MENU_TRIGGER_CLASS } from './sidebarStyles';
import { useUiStore } from '@/lib/store';
import type { ConversationRowStatus } from './conversationRowMeta';

const status: ConversationRowStatus = {
  label: 'Concluída',
  tone: 'success',
  spinner: false,
};

function sortableStub(): SortableListApi {
  return {
    containerRef: { current: null },
    disabled: false,
    dropProps: (id: string) => ({ 'data-drop-id': id }),
    itemProps: (id: string) => ({ 'data-item-id': id }),
  } as unknown as SortableListApi;
}

beforeEach(() => {
  useUiStore.setState({ enabledLayouts: { chat: true, code: true, agent: true } });
});

afterEach(() => {
  cleanup();
});

describe('SidebarSessionRow', () => {
  it('renders the Clesson row shell with sibling toggle/menu and active rail state', () => {
    render(
      <SidebarSessionRow
        conversationId="c-1"
        title="Sessão ativa"
        active
        pinned
        time="agora"
        activity="Lendo arquivos"
        model={{ family: 'deepseek', name: 'DeepSeek V4.1 Flash' }}
        status={status}
        sortable={sortableStub()}
        onSelect={vi.fn()}
        toggle={<button type="button">Mostrar subagentes</button>}
        menu={
          <button type="button" className={SIDEBAR_MENU_TRIGGER_CLASS}>
            Opções da conversa
          </button>
        }
        sharedLabel="Do Chat"
        sharedTitle="Sessão compartilhada com o Chat"
      />,
    );

    const row = screen.getByRole('button', { name: 'Sessão ativa' });
    const shell = row.parentElement as HTMLElement;
    const dropContainer = shell.parentElement as HTMLElement;
    expect(row.getAttribute('aria-current')).toBe('true');
    expect(row.getAttribute('data-item-id')).toBe('c-1');
    expect(shell.className).toContain('ui-sidebar-row');
    expect(shell.className).toContain('px-1.5');
    expect(dropContainer.getAttribute('data-drop-id')).toBe('c-1');
    expect(shell.getAttribute('data-active')).toBe('true');
    expect(shell.firstElementChild?.textContent).toBe('Mostrar subagentes');

    const trigger = screen.getByRole('button', { name: 'Opções da conversa' });
    expect(shell.contains(trigger)).toBe(true);
    expect(trigger.parentElement?.className).toContain('absolute');
    expect(trigger.className).toContain('lg:opacity-0');
    expect(trigger.className).toContain('lg:group-hover:opacity-100');
    const scrim = shell.querySelector('.bg-linear-to-l');
    expect(scrim).not.toBeNull();
    expect(scrim?.getAttribute('aria-hidden')).toBe('true');
    expect(scrim?.className).toContain('pointer-events-none');
    expect(scrim?.className).toContain('absolute');
    expect(scrim?.className).toContain('opacity-100');
    expect(scrim?.className).toContain('lg:opacity-0');
    expect(scrim?.className).toContain('lg:group-hover:opacity-100');
    expect(scrim?.className).toContain('from-surface');
    expect(screen.getByTitle('Sessão compartilhada com o Chat').textContent).toContain('Do Chat');
    expect(row.textContent).toContain('Lendo arquivos');
    expect(row.textContent).toContain('Concluída');
  });

  it('keeps inactive rows without the active marker and invokes select', () => {
    const onSelect = vi.fn();
    render(
      <SidebarSessionRow
        conversationId="c-2"
        title="Sessão inativa"
        ariaLabel="Sessão inativa acessível"
        active={false}
        time="1 d"
        activity="Sem mensagens ainda"
        model={{ family: null, name: 'Modelo' }}
        status={status}
        sortable={sortableStub()}
        onSelect={onSelect}
      />,
    );

    const row = screen.getByRole('button', { name: 'Sessão inativa acessível' });
    expect(row.parentElement?.getAttribute('data-active')).toBeNull();
    fireEvent.click(row);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});

describe('SidebarSectionHeader', () => {
  it('connects the heading id and groups trailing actions', () => {
    render(
      <SidebarSectionHeader
        id="workspaces-heading"
        label="Workspaces"
        actions={<button type="button">Nova sessão</button>}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Workspaces' }).id).toBe('workspaces-heading');
    const action = screen.getByRole('button', { name: 'Nova sessão' });
    expect(action.parentElement?.className).toContain('bg-surface-hover/55');
  });
});

describe('SidebarEmptyState', () => {
  it('renders framed empty state with icon tile, description and action', () => {
    const onRetry = vi.fn();
    render(
      <SidebarEmptyState
        icon={FolderOpen}
        title="Nenhum workspace aberto"
        description="Abra uma pasta."
        action={<button type="button" onClick={onRetry}>Abrir pasta</button>}
      />,
    );

    const title = screen.getByText('Nenhum workspace aberto');
    const card = title.closest('.ui-info-card');
    expect(card).not.toBeNull();
    expect(card?.className).toContain('rounded-2xl');
    expect(screen.getByText('Abra uma pasta.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir pasta' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('supports alert role and danger tone for errors', () => {
    render(
      <SidebarEmptyState
        icon={AlertTriangle}
        tone="danger"
        role="alert"
        title="Não foi possível carregar"
        description="backend offline"
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert.className).toContain('ui-info-card');
    expect(alert.textContent).toContain('backend offline');
  });
});

describe('SidebarFooter', () => {
  it('renders the settings row and layout switch, passing the selected callback', () => {
    const onOpenSettings = vi.fn();
    const onSelectLayout = vi.fn();
    render(
      <SidebarFooter
        settingsLabel="Configurações"
        onOpenSettings={onOpenSettings}
        onSelectLayout={onSelectLayout}
      />,
    );

    const footer = screen.getByRole('button', { name: 'Configurações' }).closest('.ui-sidebar-footer');
    expect(footer).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Configurações' }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Modo do aplicativo' })).toBeTruthy();
  });

  it('hides the settings row when the compact rail owns it and keeps plugin children', () => {
    render(
      <SidebarFooter
        settingsLabel="Configurações"
        onOpenSettings={vi.fn()}
        showSettings={false}
      >
        <button type="button">Plugin footer</button>
      </SidebarFooter>,
    );

    expect(screen.queryByRole('button', { name: 'Configurações' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Plugin footer' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Modo do aplicativo' })).toBeNull();
  });
});
