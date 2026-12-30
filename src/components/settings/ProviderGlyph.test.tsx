// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

vi.mock('@/lib/api', () => ({ api: {} }));

import { BUILTIN_THEME_ID, useThemeStore } from '@/lib/store/themeStore';
import { ProviderGlyph } from './ProviderGlyph';

afterEach(() => cleanup());
beforeEach(() => useThemeStore.setState({ activeId: BUILTIN_THEME_ID }));

describe('ProviderGlyph', () => {
  it('usa a logo do app no provedor ZylaraAI', () => {
    const { container } = render(
      <ProviderGlyph providerId="zylara-ai" name="ZylaraAI" size={18} />,
    );

    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toBe('/brand/zylara-mark.svg');
    expect(img?.getAttribute('alt')).toBe('');
    expect(img?.getAttribute('aria-hidden')).toBe('true');
    expect(img?.style.height).toBe('18px');
    expect(container.querySelector('[title="Zylara"]')).not.toBeNull();
    // The mono provider mark is not rendered for Zylara.
    expect(container.querySelector('svg')).toBeNull();
  });

  it('mantém a marca monoespectral empacotada dos demais provedores', () => {
    const { container } = render(<ProviderGlyph providerId="openai" name="OpenAI" size={18} />);

    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg')).not.toBeNull();
    expect(container.querySelector('[title="OpenAI"]')).not.toBeNull();
  });
});
