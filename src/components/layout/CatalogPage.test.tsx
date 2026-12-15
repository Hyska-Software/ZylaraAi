// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/lib/api', () => ({ api: {} }));

// Imported after the api mock, as in the other chrome-row tests.
import { useUiStore } from '@/lib/store';
import {
  CatalogBody,
  CatalogEmptyState,
  CatalogGrid,
  CatalogNotice,
  CatalogPage,
  CatalogSearchRow,
  CatalogSection,
  CatalogTile,
} from './CatalogPage';

function stubMatchMedia(): void {
  window.matchMedia = vi.fn((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(() => false),
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  stubMatchMedia();
  useUiStore.setState({ sidebarOpen: true });
  cleanup();
});

describe('CatalogPage — shared catalog shell', () => {
  it('paints one chrome row with back, icon, title, count and actions', () => {
    const onBack = vi.fn();
    const { container } = render(
      <CatalogPage
        label="Apps"
        icon={<span data-testid="glyph" />}
        title="Apps"
        count="12 apps"
        backLabel="Voltar"
        onBack={onBack}
        actions={<span data-testid="actions" />}
      >
        <CatalogBody>content</CatalogBody>
      </CatalogPage>,
    );

    const region = screen.getByRole('region', { name: 'Apps' });
    expect(document.activeElement).toBe(region);
    expect(container.querySelectorAll('[data-tauri-drag-region].h-10')).toHaveLength(1);
    expect(screen.getByTestId('glyph')).toBeTruthy();
    expect(screen.getByTestId('actions')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /voltar/i }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('uses the Apps body width and the standard search/section/grid tokens', () => {
    const onChange = vi.fn();
    const { container } = render(
      <CatalogBody>
        <CatalogSearchRow value="" onChange={onChange} label="Buscar apps" />
        <CatalogSection title="Conectados" count="2">
          <CatalogGrid>
            <CatalogTile
              glyph={<span data-testid="tile-glyph" />}
              title="GitHub"
              description="Issues and pull requests"
            />
          </CatalogGrid>
        </CatalogSection>
      </CatalogBody>,
    );

    const scroller = container.firstElementChild;
    expect(scroller?.className).toContain('px-6');
    expect(scroller?.className).toContain('py-5');
    const content = scroller?.firstElementChild;
    expect(content?.getAttribute('data-page-content')).toBe('');
    expect(content?.className).toContain('w-full');
    expect(content?.className).toContain('min-w-0');
    expect(content?.className).not.toContain('max-w-');
    expect(content?.className).not.toContain('mx-auto');

    const search = screen.getByRole('searchbox', { name: 'Buscar apps' });
    expect(search.className).toContain('pl-9');
    fireEvent.change(search, { target: { value: 'git' } });
    expect(onChange).toHaveBeenCalledWith('git');

    const section = screen.getByRole('region', { name: 'Conectados' });
    expect(section.querySelector('h2')?.id).toBeTruthy();
    const list = screen.getByRole('list');
    expect(list.className).toContain('md:grid-cols-2');
    const tile = screen.getByRole('listitem');
    expect(tile.className).toContain('bg-surface');
    expect(tile.className).toContain('hover:bg-surface-hover/60');
    expect(screen.getByTestId('tile-glyph')).toBeTruthy();
  });

  it('renders notice and empty states with shared tokens', () => {
    render(
      <>
        <CatalogNotice tone="danger">Falha</CatalogNotice>
        <CatalogEmptyState icon={<span data-testid="empty-icon" />} title="Nada por aqui" />
      </>,
    );
    expect(screen.getByRole('alert').className).toContain('bg-danger-soft');
    expect(screen.getByTestId('empty-icon')).toBeTruthy();
    expect(screen.getByText('Nada por aqui').className).toContain('text-[13px]');
  });
});
