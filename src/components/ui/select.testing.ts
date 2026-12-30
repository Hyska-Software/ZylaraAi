import { screen } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';

/**
 * Test-only interaction helpers for the shared `Select` primitive.
 *
 * Radix Select opens on `pointerdown` and commits on `pointerup`, so tests must
 * drive it through `userEvent` instead of `fireEvent.click` / `selectOptions`.
 */
export async function chooseSelectOption(
  user: UserEvent,
  combobox: HTMLElement,
  option: string | RegExp,
): Promise<void> {
  await user.click(combobox);
  await user.click(await screen.findByRole('option', { name: option }));
}

/** Returns the combobox trigger addressed by its accessible name. */
export function selectCombobox(name: string | RegExp): HTMLElement {
  return screen.getByRole('combobox', { name });
}
