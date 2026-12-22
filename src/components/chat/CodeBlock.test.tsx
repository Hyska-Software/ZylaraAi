// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { CodeBlock } from './CodeBlock';

const clipboardWrite = vi.fn(async () => undefined);

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: clipboardWrite },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('CodeBlock — surfaces Clesson', () => {
  it('uses a borderless code card, numbered lines and copies only the code', async () => {
    const code = 'const a = 1;\nconst b = 2;';
    const { container } = render(<CodeBlock code={code} language="ts" />);

    const card = container.firstElementChild as HTMLElement;
    expect(card.className).toContain('rounded-2xl');
    expect(card.className).not.toMatch(/(^|\s)border(-\w+)?(\s|$)/);
    expect(card.textContent).toContain('ts');
    expect(card.querySelector('.border-b')).toBeNull();

    const lineNumbers = card.querySelectorAll('pre [aria-hidden="true"]');
    expect(lineNumbers).toHaveLength(2);
    expect(lineNumbers[0]?.textContent).toBe('1');
    expect(lineNumbers[1]?.textContent).toBe('2');

    const copy = screen.getByRole('button', { name: 'Copiar código' });
    fireEvent.click(copy);
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledWith(code));
  });

  it('keeps the language fallback and copy feedback label', async () => {
    render(<CodeBlock code={'echo ok'} label="shell" />);
    expect(screen.getByText('shell')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Copiar código' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Código copiado' })).toBeTruthy(),
    );
    expect(screen.getByText('Copiado')).toBeTruthy();
  });
});
